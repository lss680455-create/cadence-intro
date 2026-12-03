import { app, safeStorage, type WebContents } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ModelProvider } from '../src/types/agent';
import type { ApiKeyStatus, LlmStreamEvent, LlmStreamRequest } from '../src/types/electron';
import {
  abortAgyStream,
  abortAllAgyStreams,
  getAgyStatus,
  listAgyModels,
  streamAgyTurn,
} from './agyRunner';

interface SecretEntry {
  encrypted: boolean;
  value: string;
}

interface StoredSecrets {
  encrypted?: boolean;
  keys: Partial<Record<ModelProvider, string | SecretEntry>>;
}

function scrubSecretsFromError(msg: string): string {
  return msg
    .replace(/([?&]key=)[^&\s"']+/gi, '$1***')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1***');
}

const activeControllers = new Map<string, AbortController>();
let secretsWriteQueue: Promise<void> = Promise.resolve();

function getSecretsPath(): string {
  return path.join(app.getPath('userData'), 'cadence-secrets.json');
}

function maskSecret(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

async function readSecretsFile(): Promise<StoredSecrets> {
  try {
    const raw = await fs.readFile(getSecretsPath(), 'utf8');
    const parsed = JSON.parse(raw) as StoredSecrets;
    if (parsed && typeof parsed === 'object' && parsed.keys) {
      return parsed;
    }
  } catch {
    // Secrets file does not exist yet
  }
  return { keys: {} };
}

async function writeSecretsFile(data: StoredSecrets): Promise<void> {
  const filePath = getSecretsPath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

function withSecretsLock<T>(task: () => Promise<T>): Promise<T> {
  const next = secretsWriteQueue.then(task, task);
  secretsWriteQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export async function saveApiKey(provider: ModelProvider, apiKey: string): Promise<ApiKeyStatus> {
  return withSecretsLock(async () => {
    const trimmed = apiKey.trim();
    const secrets = await readSecretsFile();
    if (!trimmed) {
      delete secrets.keys[provider];
      await writeSecretsFile(secrets);
      return { hasKey: false, maskedKey: '', encrypted: false, provider };
    }

    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('System safeStorage encryption is unavailable; refusing to persist API key in plaintext.');
    }

    const stored = safeStorage.encryptString(trimmed).toString('base64');
    secrets.keys[provider] = { encrypted: true, value: stored };
    await writeSecretsFile(secrets);
    return {
      hasKey: true,
      maskedKey: maskSecret(trimmed),
      encrypted: true,
      provider,
    };
  });
}

export async function resolveApiKey(provider: ModelProvider, inlineKey?: string): Promise<string> {
  if (inlineKey && inlineKey.trim() && !inlineKey.includes('••••')) {
    return inlineKey.trim();
  }
  const secrets = await readSecretsFile();
  const entry = secrets.keys[provider];
  if (!entry) return '';

  const isEncrypted = typeof entry === 'string' ? Boolean(secrets.encrypted) : entry.encrypted;
  const rawVal = typeof entry === 'string' ? entry : entry.value;
  if (!rawVal) return '';

  if (isEncrypted) {
    try {
      if (safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(rawVal, 'base64'));
      }
    } catch {
      return '';
    }
    return '';
  }
  return rawVal;
}

export async function getApiKeyStatus(provider: ModelProvider): Promise<ApiKeyStatus> {
  const secrets = await readSecretsFile();
  const entry = secrets.keys[provider];
  const isEncrypted = entry
    ? typeof entry === 'string'
      ? Boolean(secrets.encrypted)
      : entry.encrypted
    : false;
  const plain = await resolveApiKey(provider);
  return {
    hasKey: Boolean(plain),
    maskedKey: maskSecret(plain),
    encrypted: Boolean(isEncrypted && plain),
    provider,
  };
}

export async function clearApiKey(provider: ModelProvider): Promise<ApiKeyStatus> {
  return withSecretsLock(async () => {
    const secrets = await readSecretsFile();
    delete secrets.keys[provider];
    await writeSecretsFile(secrets);
    return { hasKey: false, maskedKey: '', encrypted: false, provider };
  });
}

function defaultBaseUrl(provider: ModelProvider, baseUrl?: string): string {
  const clean = (baseUrl ?? '').trim().replace(/\/+$/, '');
  if (clean) return clean;
  switch (provider) {
    case 'anthropic':
      return 'https://api.anthropic.com/v1';
    case 'gemini':
      return 'https://generativelanguage.googleapis.com/v1beta';
    case 'deepseek':
      return 'https://api.deepseek.com/v1';
    default:
      return 'https://api.openai.com/v1';
  }
}

function safeJsonParseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function readSseLines(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  onEventLine: (dataLine: string) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIdx = buffer.indexOf('\n');
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx).trim();
        buffer = buffer.slice(newlineIdx + 1);
        if (line.startsWith('data:')) {
          onEventLine(line.slice(5).trim());
        }
        newlineIdx = buffer.indexOf('\n');
      }
    }
    if (buffer.trim().startsWith('data:')) {
      onEventLine(buffer.trim().slice(5).trim());
    }
  } finally {
    reader.releaseLock();
  }
}

function sendEvent(sender: WebContents, event: LlmStreamEvent): void {
  if (!sender.isDestroyed()) {
    sender.send('llm:stream-event', event);
  }
}

async function streamOpenAiCompatible(
  sender: WebContents,
  req: LlmStreamRequest,
  apiKey: string,
  baseUrl: string,
  signal: AbortSignal,
): Promise<void> {
  const messages = req.messages.map((m) => {
    if (m.role === 'tool') {
      return {
        role: 'tool',
        tool_call_id: m.toolCallId,
        content: m.content,
      };
    }
    if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
      return {
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: tc.arguments },
        })),
      };
    }
    return { role: m.role, content: m.content };
  });

  const tools =
    req.tools && req.tools.length > 0
      ? req.tools.map((t) => ({
          type: 'function',
          function: {
            name: t.name,
            description: t.description,
            parameters: t.parameters,
          },
        }))
      : undefined;

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: req.modelId,
      messages,
      ...(tools ? { tools, tool_choice: 'auto' } : {}),
      temperature: req.temperature ?? 0.35,
      stream: true,
    }),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 260)}`);
  }

  const toolCallsAcc = new Map<number, { id: string; name: string; argsText: string }>();
  let finishReason = 'stop';

  await readSseLines(res.body, signal, (data) => {
    if (!data || data === '[DONE]') return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(data) as Record<string, unknown>;
    } catch {
      return;
    }
    const choices = parsed.choices as Array<Record<string, unknown>> | undefined;
    const choice = choices?.[0];
    if (!choice) return;
    if (typeof choice.finish_reason === 'string' && choice.finish_reason) {
      finishReason = choice.finish_reason;
    }
    const delta = choice.delta as Record<string, unknown> | undefined;
    if (!delta) return;

    if (typeof delta.content === 'string' && delta.content.length > 0) {
      sendEvent(sender, { requestId: req.requestId, type: 'text-delta', delta: delta.content });
    }

    const deltaToolCalls = delta.tool_calls as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(deltaToolCalls)) {
      for (const tc of deltaToolCalls) {
        const idx = typeof tc.index === 'number' ? tc.index : 0;
        const cur = toolCallsAcc.get(idx) ?? {
          id: typeof tc.id === 'string' ? tc.id : `call_${idx}_${Date.now()}`,
          name: '',
          argsText: '',
        };
        if (typeof tc.id === 'string' && tc.id) cur.id = tc.id;
        const fn = tc.function as Record<string, unknown> | undefined;
        if (fn && typeof fn.name === 'string' && fn.name) cur.name = fn.name;
        if (fn && typeof fn.arguments === 'string') cur.argsText += fn.arguments;
        toolCallsAcc.set(idx, cur);
      }
    }
  });

  for (const tc of toolCallsAcc.values()) {
    if (tc.name) {
      sendEvent(sender, {
        requestId: req.requestId,
        type: 'tool-call',
        toolCall: { id: tc.id, name: tc.name, args: safeJsonParseArgs(tc.argsText) },
      });
    }
  }
  sendEvent(sender, { requestId: req.requestId, type: 'done', finishReason });
}

async function streamAnthropic(
  sender: WebContents,
  req: LlmStreamRequest,
  apiKey: string,
  baseUrl: string,
  signal: AbortSignal,
): Promise<void> {
  const systemMsg = req.messages.find((m) => m.role === 'system')?.content ?? '';
  const messages = req.messages
    .filter((m) => m.role !== 'system')
    .map((m) => {
      if (m.role === 'tool') {
        return {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: m.toolCallId, content: m.content }],
        };
      }
      if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
        const blocks: Array<Record<string, unknown>> = [];
        if (m.content) blocks.push({ type: 'text', text: m.content });
        for (const tc of m.toolCalls) {
          blocks.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.name,
            input: safeJsonParseArgs(tc.arguments),
          });
        }
        return { role: 'assistant', content: blocks };
      }
      return { role: m.role, content: m.content };
    });

  const tools =
    req.tools && req.tools.length > 0
      ? req.tools.map((t) => ({
          name: t.name,
          description: t.description,
          input_schema: t.parameters,
        }))
      : undefined;

  const res = await fetch(`${baseUrl}/messages`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: req.modelId,
      max_tokens: 4096,
      system: systemMsg,
      messages,
      ...(tools ? { tools } : {}),
      stream: true,
    }),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 260)}`);
  }

  const blockTools = new Map<number, { id: string; name: string; jsonText: string }>();
  let finishReason = 'end_turn';

  await readSseLines(res.body, signal, (data) => {
    if (!data || data === '[DONE]') return;
    let ev: Record<string, unknown>;
    try {
      ev = JSON.parse(data) as Record<string, unknown>;
    } catch {
      return;
    }
    const evType = ev.type;
    if (evType === 'content_block_start') {
      const idx = typeof ev.index === 'number' ? ev.index : 0;
      const cb = ev.content_block as Record<string, unknown> | undefined;
      if (cb?.type === 'tool_use') {
        blockTools.set(idx, {
          id: String(cb.id ?? `tool_${idx}`),
          name: String(cb.name ?? ''),
          jsonText: '',
        });
      }
    } else if (evType === 'content_block_delta') {
      const idx = typeof ev.index === 'number' ? ev.index : 0;
      const delta = ev.delta as Record<string, unknown> | undefined;
      if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
        sendEvent(sender, { requestId: req.requestId, type: 'text-delta', delta: delta.text });
      } else if (delta?.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
        const bt = blockTools.get(idx);
        if (bt) bt.jsonText += delta.partial_json;
      }
    } else if (evType === 'message_delta') {
      const delta = ev.delta as Record<string, unknown> | undefined;
      if (typeof delta?.stop_reason === 'string') finishReason = delta.stop_reason;
    }
  });

  for (const bt of blockTools.values()) {
    if (bt.name) {
      sendEvent(sender, {
        requestId: req.requestId,
        type: 'tool-call',
        toolCall: { id: bt.id, name: bt.name, args: safeJsonParseArgs(bt.jsonText) },
      });
    }
  }
  sendEvent(sender, { requestId: req.requestId, type: 'done', finishReason });
}

async function streamGemini(
  sender: WebContents,
  req: LlmStreamRequest,
  apiKey: string,
  baseUrl: string,
  signal: AbortSignal,
): Promise<void> {
  const systemText = req.messages.find((m) => m.role === 'system')?.content ?? '';
  const contents = req.messages
    .filter((m) => m.role !== 'system')
    .map((m) => {
      if (m.role === 'tool') {
        return {
          role: 'user',
          parts: [
            {
              functionResponse: {
                name: m.name ?? 'tool',
                response: { result: m.content },
              },
            },
          ],
        };
      }
      if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
        const parts: Array<Record<string, unknown>> = [];
        if (m.content) parts.push({ text: m.content });
        for (const tc of m.toolCalls) {
          parts.push({ functionCall: { name: tc.name, args: safeJsonParseArgs(tc.arguments) } });
        }
        return { role: 'model', parts };
      }
      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      };
    });

  const tools =
    req.tools && req.tools.length > 0
      ? [
          {
            functionDeclarations: req.tools.map((t) => ({
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            })),
          },
        ]
      : undefined;

  const url = `${baseUrl}/models/${encodeURIComponent(req.modelId)}:streamGenerateContent?alt=sse`;
  const res = await fetch(url, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
      contents,
      ...(tools ? { tools } : {}),
      generationConfig: { temperature: req.temperature ?? 0.35 },
    }),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 260)}`);
  }

  let finishReason = 'STOP';
  await readSseLines(res.body, signal, (data) => {
    if (!data || data === '[DONE]') return;
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(data) as Record<string, unknown>;
    } catch {
      return;
    }
    const candidates = payload.candidates as Array<Record<string, unknown>> | undefined;
    const cand = candidates?.[0];
    if (!cand) return;
    if (typeof cand.finishReason === 'string') finishReason = cand.finishReason;
    const content = cand.content as Record<string, unknown> | undefined;
    const parts = content?.parts as Array<Record<string, unknown>> | undefined;
    if (!Array.isArray(parts)) return;
    for (const part of parts) {
      if (typeof part.text === 'string' && part.text.length > 0) {
        sendEvent(sender, { requestId: req.requestId, type: 'text-delta', delta: part.text });
      }
      const fc = part.functionCall as Record<string, unknown> | undefined;
      if (fc && typeof fc.name === 'string') {
        sendEvent(sender, {
          requestId: req.requestId,
          type: 'tool-call',
          toolCall: {
            id: `gem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: fc.name,
            args: (fc.args && typeof fc.args === 'object' ? fc.args : {}) as Record<string, unknown>,
          },
        });
      }
    }
  });

  sendEvent(sender, { requestId: req.requestId, type: 'done', finishReason });
}

export async function startLlmStream(
  sender: WebContents,
  req: LlmStreamRequest,
): Promise<{ ok: boolean; error?: string }> {
  if (req.provider === 'agy') {
    void streamAgyTurn(req, (ev) => sendEvent(sender, ev));
    return { ok: true };
  }

  const controller = new AbortController();
  activeControllers.set(req.requestId, controller);
  let apiKey: string;
  try {
    apiKey = await resolveApiKey(req.provider, req.apiKey);
  } catch (error) {
    activeControllers.delete(req.requestId);
    throw error;
  }
  if (controller.signal.aborted) return { ok: false, error: 'LLM stream cancelled' };
  if (!apiKey) {
    activeControllers.delete(req.requestId);
    return { ok: false, error: `No API key configured for provider "${req.provider}".` };
  }

  const baseUrl = defaultBaseUrl(req.provider, req.baseUrl);

  void (async () => {
    try {
      if (req.provider === 'anthropic') {
        await streamAnthropic(sender, req, apiKey, baseUrl, controller.signal);
      } else if (req.provider === 'gemini') {
        await streamGemini(sender, req, apiKey, baseUrl, controller.signal);
      } else {
        await streamOpenAiCompatible(sender, req, apiKey, baseUrl, controller.signal);
      }
    } catch (err) {
      if (controller.signal.aborted) {
        sendEvent(sender, { requestId: req.requestId, type: 'done', finishReason: 'aborted' });
      } else {
        sendEvent(sender, {
          requestId: req.requestId,
          type: 'error',
          error: scrubSecretsFromError(err instanceof Error ? err.message : String(err)),
        });
      }
    } finally {
      activeControllers.delete(req.requestId);
    }
  })();

  return { ok: true };
}

export function abortLlmStream(requestId: string): void {
  abortAgyStream(requestId);
  const ctrl = activeControllers.get(requestId);
  if (ctrl) {
    ctrl.abort();
    activeControllers.delete(requestId);
  }
}

export function abortAllLlmStreams(): void {
  abortAllAgyStreams();
  for (const ctrl of activeControllers.values()) {
    ctrl.abort();
  }
  activeControllers.clear();
}

export async function testLlmConnection(opts: {
  provider: ModelProvider;
  modelId: string;
  baseUrl: string;
  apiKey?: string;
}): Promise<{ ok: boolean; message: string }> {
  if (opts.provider === 'agy') {
    const status = await getAgyStatus(opts.baseUrl);
    if (!status.installed) {
      return { ok: false, message: '未找到本机 agy.exe，请先安装 Antigravity CLI。' };
    }
    if (!status.proxyOk) {
      return {
        ok: false,
        message: `agy.exe (${status.version}) 已就绪，但代理端口不可达 (${status.proxyUrl})，请启动 v2rayN。`,
      };
    }
    const models = await listAgyModels(opts.baseUrl);
    return {
      ok: true,
      message: `已连通 AGY ${status.version} (${Math.max(0, models.length - 1)} 个可用模型 · 代理正常)`,
    };
  }

  const apiKey = await resolveApiKey(opts.provider, opts.apiKey);
  if (!apiKey) {
    return { ok: false, message: `请先填写并保存 ${opts.provider} 的 API Key。` };
  }
  const baseUrl = defaultBaseUrl(opts.provider, opts.baseUrl);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    if (opts.provider === 'anthropic') {
      const res = await fetch(`${baseUrl}/messages`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: opts.modelId,
          max_tokens: 8,
          messages: [{ role: 'user', content: 'ping' }],
        }),
      });
      if (!res.ok) {
        return { ok: false, message: `Anthropic 返回 HTTP ${res.status}` };
      }
      return { ok: true, message: `已连通 ${opts.provider} (${opts.modelId})` };
    }

    if (opts.provider === 'gemini') {
      const res = await fetch(`${baseUrl}/models/${encodeURIComponent(opts.modelId)}`, {
        signal: ctrl.signal,
        headers: { 'x-goog-api-key': apiKey },
      });
      if (!res.ok) {
        return { ok: false, message: `Gemini 返回 HTTP ${res.status}` };
      }
      return { ok: true, message: `已连通 Gemini (${opts.modelId})` };
    }

    const res = await fetch(`${baseUrl}/models`, {
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) {
      return { ok: false, message: `${opts.provider} 返回 HTTP ${res.status}` };
    }
    return { ok: true, message: `已连通 ${opts.provider} (${opts.modelId})` };
  } catch (err) {
    return {
      ok: false,
      message: scrubSecretsFromError(err instanceof Error ? err.message : String(err)),
    };
  } finally {
    clearTimeout(timer);
  }
}
