import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { compactAgyMessages } from '../src/engine/agyContext';
import type {
  AgyModelOption,
  AgyStatus,
  LlmStreamEvent,
  LlmStreamRequest,
} from '../src/types/electron';

const DEFAULT_PROXY_URL = 'http://127.0.0.1:10808';
const PREFERRED_JOBS_DIR = 'D:\\AIformusic\\.cadence-tmp\\jobs';
const AGY_TURN_TIMEOUT_MS = 180_000;

const activeProcesses = new Map<string, ChildProcess>();
const abortedRequests = new Set<string>();

const RESPONSE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    technicalNote: { type: 'string' },
    toolCalls: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          args: { type: 'object' },
        },
        required: ['name', 'args'],
      },
    },
  },
  required: ['reply', 'technicalNote', 'toolCalls'],
};

async function fileExists(target: string): Promise<boolean> {
  try {
    const st = await fs.stat(target);
    return st.isFile();
  } catch {
    return false;
  }
}

export async function resolveAgyExecutable(): Promise<string | null> {
  const candidates = [
    process.env.AGY_BIN,
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe') : '',
    path.join(os.homedir(), 'AppData', 'Local', 'agy', 'bin', 'agy.exe'),
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    if (await fileExists(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function normalizeProxyUrl(proxyUrl?: string): string {
  const raw = (proxyUrl ?? '').trim();
  if (!raw) return DEFAULT_PROXY_URL;
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && isLoopback) {
      return parsed.origin;
    }
  } catch {
    // Fallback to default loopback proxy
  }
  return DEFAULT_PROXY_URL;
}

export function checkProxyReachable(proxyUrl?: string, timeoutMs = 800): Promise<boolean> {
  const resolved = normalizeProxyUrl(proxyUrl);
  let host = '127.0.0.1';
  let port = 10808;
  try {
    const parsed = new URL(resolved);
    if (parsed.hostname) host = parsed.hostname;
    if (parsed.port) port = Number(parsed.port) || 10808;
  } catch {
    // Keep defaults
  }

  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

function buildProxyEnv(proxyUrl?: string): NodeJS.ProcessEnv {
  const resolved = normalizeProxyUrl(proxyUrl);
  return {
    ...process.env,
    HTTP_PROXY: resolved,
    HTTPS_PROXY: resolved,
    ALL_PROXY: resolved,
    NO_PROXY: 'localhost,127.0.0.1,::1',
    PYTHONIOENCODING: 'utf-8',
  };
}

function runAgyUtility(
  exePath: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs = 15_000,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(exePath, args, {
      shell: false,
      windowsHide: true,
      env,
    });
    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      killProcessTree(child);
      if (settled) return;
      settled = true;
      resolve({ code: 1, stdout, stderr: stderr || 'AGY utility timed out' });
    }, timeoutMs);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d: string) => {
      stdout += d;
    });
    child.stderr.on('data', (d: string) => {
      stderr += d;
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code: 1, stdout, stderr: err.message });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

function killProcessTree(child: ChildProcess): void {
  if (process.platform === 'win32' && child.pid) {
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        shell: false,
        windowsHide: true,
      });
      killer.on('error', () => {
        try {
          child.kill();
        } catch {
          // Ignore
        }
      });
      return;
    } catch {
      // Fall through
    }
  }
  try {
    child.kill();
  } catch {
    // Ignore
  }
}

async function createRequestSchema(): Promise<string> {
  let dir = path.join(os.tmpdir(), 'cadence-tmp', 'jobs');
  try {
    const st = await fs.stat('D:\\AIformusic');
    if (st.isDirectory()) {
      dir = PREFERRED_JOBS_DIR;
    }
  } catch {
    // Fallback to OS temp dir
  }
  await fs.mkdir(dir, { recursive: true });
  const schemaPath = path.join(dir, `agy-schema.${process.pid}.${crypto.randomUUID()}.json`);
  try {
    await fs.writeFile(schemaPath, JSON.stringify(RESPONSE_JSON_SCHEMA, null, 2), {
      encoding: 'utf8',
      flag: 'wx',
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') await removeRequestSchema(schemaPath);
    throw error;
  }
  return schemaPath;
}

async function removeRequestSchema(schemaPath: string): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await fs.unlink(schemaPath);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return;
      if (attempt === 2 || (code !== 'EBUSY' && code !== 'EPERM')) {
        console.warn('Unable to remove the AGY request schema', code);
        return;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 50));
    }
  }
}

export async function getAgyStatus(proxyUrl?: string): Promise<AgyStatus> {
  const exePath = await resolveAgyExecutable();
  const resolvedProxy = normalizeProxyUrl(proxyUrl);
  const proxyOk = await checkProxyReachable(resolvedProxy);

  if (!exePath) {
    return {
      installed: false,
      exePath: '',
      version: '',
      proxyUrl: resolvedProxy,
      proxyOk,
      mcpRegistered: false,
    };
  }

  const [verRes, mcpRes] = await Promise.all([
    runAgyUtility(exePath, ['--version'], process.env, 6000),
    runAgyUtility(exePath, ['mcp', 'list'], process.env, 6000),
  ]);

  const version = verRes.stdout.trim().split(/\r?\n/)[0]?.trim() ?? '';
  const mcpRegistered = /cadence-daw/i.test(`${mcpRes.stdout}\n${mcpRes.stderr}`);

  return {
    installed: true,
    exePath,
    version,
    proxyUrl: resolvedProxy,
    proxyOk,
    mcpRegistered,
  };
}

export async function listAgyModels(proxyUrl?: string): Promise<AgyModelOption[]> {
  const fallback: AgyModelOption[] = [{ id: 'auto', label: 'Auto (AGY Default)' }];
  const exePath = await resolveAgyExecutable();
  if (!exePath) return fallback;

  const resolvedProxy = normalizeProxyUrl(proxyUrl);
  if (!(await checkProxyReachable(resolvedProxy))) {
    return fallback;
  }

  const res = await runAgyUtility(exePath, ['models'], buildProxyEnv(resolvedProxy), 12_000);
  const parsed: AgyModelOption[] = [];
  for (const rawLine of res.stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('Fetching')) continue;
    const parts = line.split('\t');
    if (parts.length >= 2) {
      const id = parts[0].trim();
      const label = parts.slice(1).join(' ').trim();
      if (id) parsed.push({ id, label: label || id });
    }
  }
  return parsed.length > 0 ? [...fallback, ...parsed] : fallback;
}

export async function registerCadenceMcpInAgy(port = 3842): Promise<{ ok: boolean; message: string; mcpRegistered: boolean }> {
  const exePath = await resolveAgyExecutable();
  if (!exePath) {
    return { ok: false, message: '未检测到本机 agy.exe。', mcpRegistered: false };
  }
  const safePort = Math.max(1024, Math.min(65535, Math.round(port || 3842)));
  const url = `http://127.0.0.1:${safePort}/mcp`;
  const addRes = await runAgyUtility(
    exePath,
    ['mcp', 'add', '--type', 'http', 'cadence-daw', url],
    process.env,
    10_000,
  );
  const listRes = await runAgyUtility(exePath, ['mcp', 'list'], process.env, 6000);
  const combined = `${listRes.stdout}\n${listRes.stderr}`;
  const registered = /cadence-daw/i.test(combined);
  if (addRes.code !== 0 && !registered) {
    return {
      ok: false,
      message: (addRes.stderr || addRes.stdout || '注册 MCP 失败').trim(),
      mcpRegistered: false,
    };
  }
  return {
    ok: registered,
    message: registered
      ? `已将 Cadence MCP (${url}) 注册到 AGY！`
      : `执行完成，但未在 agy mcp list 中检测到 cadence-daw。`,
    mcpRegistered: registered,
  };
}

function compileAgyPrompt(req: LlmStreamRequest): string {
  const systemMsg = req.messages.find((m) => m.role === 'system')?.content ?? '';
  const historyLines = compactAgyMessages(req.messages)
    .filter((m) => m.role !== 'system')
    .map((m) => {
      if (m.role === 'tool') {
        return `[ToolResult ${m.name ?? ''}]: ${m.content}`;
      }
      if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
        return `[Last assistant step]: ${m.content.trim()}`;
      }
      return `[${m.role.toUpperCase()}]: ${m.content}`;
    })
    .join('\n');

  const toolLines = (req.tools ?? [])
    .map((t) => {
      const props = (t.parameters as { properties?: Record<string, { type?: string }> })?.properties ?? {};
      const required = new Set((t.parameters as { required?: string[] })?.required ?? []);
      const paramStr = Object.entries(props)
        .map(([k, v]) => `${k}${required.has(k) ? '' : '?'}:${v.type ?? 'any'}`)
        .join(', ');
      return `- ${t.name}(${paramStr}): ${t.description}`;
    })
    .join('\n');

  return [
    systemMsg,
    '',
    'AVAILABLE CADENCE DAW TOOLS (do NOT execute local shell/filesystem tools; instead emit tool calls in JSON toolCalls[]):',
    toolLines || '(read-only mode: return toolCalls: [])',
    '',
    'CONVERSATION:',
    historyLines,
    '',
    'OUTPUT CONTRACT (strict JSON matching schema):',
    '- reply: concise Chinese/English summary for the musician (if toolCalls are emitted, briefly summarize what you are proposing/executing).',
    '- technicalNote: 1 concise sentence explaining the musical or acoustic justification.',
    '- toolCalls: array of { "name": "<tool_name>", "args": { ... } } to execute inside Cadence DAW, or [] if only answering/planning or after receiving tool results.',
    '- For long arrangements use short MIDI motifs, then loop or duplicate clips to span the form. Work on 2–3 related tracks per round instead of emitting an entire score at once. Continue remaining work from the current DAW snapshot.',
  ].join('\n');
}

function parseStructuredAgyJson(rawText: string): {
  reply: string;
  technicalNote?: string;
  toolCalls: Array<{ name: string; args: Record<string, unknown> }>;
} | null {
  let cleaned = rawText.trim();
  if (!cleaned) return null;
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(cleaned);
  if (fenceMatch) cleaned = fenceMatch[1].trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  try {
    const obj = JSON.parse(cleaned) as Record<string, unknown>;
    if (!obj || typeof obj !== 'object') return null;
    const reply = typeof obj.reply === 'string' ? obj.reply : '';
    const technicalNote = typeof obj.technicalNote === 'string' ? obj.technicalNote : undefined;
    const rawCalls = Array.isArray(obj.toolCalls) ? obj.toolCalls : [];
    const toolCalls = rawCalls
      .filter((tc): tc is Record<string, unknown> => Boolean(tc && typeof tc === 'object' && typeof (tc as Record<string, unknown>).name === 'string'))
      .map((tc) => ({
        name: String(tc.name),
        args: (tc.args && typeof tc.args === 'object' ? tc.args : {}) as Record<string, unknown>,
      }));
    return { reply, technicalNote, toolCalls };
  } catch {
    return null;
  }
}

function stripTrailingTechNote(text: string): string {
  let out = text.trim();
  const trailingRe = /(?:^|\r?\n)\s*(?:技术依据|Technical Note)\s*[:：]\s*[^\r\n]*$/i;
  for (let i = 0; i < 3; i += 1) {
    const match = trailingRe.exec(out);
    if (!match) break;
    out = out.slice(0, match.index).trim();
  }
  return out || text.trim();
}

export async function streamAgyTurn(
  req: LlmStreamRequest,
  onEvent: (ev: LlmStreamEvent) => void,
): Promise<void> {
  const prevChild = activeProcesses.get(req.requestId);
  if (prevChild) {
    activeProcesses.delete(req.requestId);
    killProcessTree(prevChild);
  }

  const checkAbortedBeforeSpawn = (): boolean => {
    if (!abortedRequests.has(req.requestId)) return false;
    abortedRequests.delete(req.requestId);
    onEvent({ requestId: req.requestId, type: 'done', finishReason: 'aborted' });
    return true;
  };

  if (checkAbortedBeforeSpawn()) return;

  const exePath = await resolveAgyExecutable();
  if (checkAbortedBeforeSpawn()) return;
  if (!exePath) {
    const expectedPath = path.join(
      process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'),
      'agy',
      'bin',
      'agy.exe',
    );
    onEvent({
      requestId: req.requestId,
      type: 'error',
      error: `未找到本机 agy.exe（${expectedPath}）。`,
    });
    return;
  }

  const proxyUrl = normalizeProxyUrl(req.baseUrl);
  const proxyOk = await checkProxyReachable(proxyUrl);
  if (checkAbortedBeforeSpawn()) return;
  if (!proxyOk) {
    onEvent({
      requestId: req.requestId,
      type: 'error',
      error: `AGY 代理端口不可达 (${proxyUrl})，请先启动 v2rayN 或检查代理端口设置。`,
    });
    return;
  }

  let schemaPath: string | undefined;
  try {
    schemaPath = await createRequestSchema();
    if (checkAbortedBeforeSpawn()) return;
    let failure: string | undefined;
    await runAgyProcess(req, exePath, proxyUrl, schemaPath, (event) => {
      if (event.type === 'error') failure = event.error;
      else onEvent(event);
    });
    if (!failure || checkAbortedBeforeSpawn()) return;
    const model = (req.modelId ?? '').trim();
    const unavailable = /invalid model selection|unknown model|model.+not recognized/i.test(failure);
    if (!model || model === 'auto' || !unavailable) {
      onEvent({ requestId: req.requestId, type: 'error', error: failure });
      return;
    }
    console.info('AGY rejected the selected model; retrying with Auto', model);
    await runAgyProcess({ ...req, modelId: 'auto' }, exePath, proxyUrl, schemaPath, (event) => {
      onEvent(event.type === 'done' ? { ...event, effectiveModelId: 'auto' } : event);
    });
  } catch (error) {
    if (!checkAbortedBeforeSpawn()) {
      onEvent({
        requestId: req.requestId,
        type: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  } finally {
    if (schemaPath) await removeRequestSchema(schemaPath);
  }
}

async function runAgyProcess(
  req: LlmStreamRequest,
  exePath: string,
  proxyUrl: string,
  schemaPath: string,
  onEvent: (ev: LlmStreamEvent) => void,
): Promise<void> {
  const prompt = compileAgyPrompt(req);
  const args = [
    '--disable-slash-commands',
    '--mode',
    'plan',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--json-schema',
    schemaPath,
    '--print-timeout',
    '180s',
  ];
  const model = (req.modelId ?? '').trim();
  if (model && model !== 'auto' && !model.includes('gpt-5-codex')) {
    args.push('--model', model);
  }

  await new Promise<void>((resolve) => {
    const child = spawn(exePath, args, {
      shell: false,
      windowsHide: true,
      env: buildProxyEnv(proxyUrl),
    });
    if (abortedRequests.has(req.requestId)) {
      abortedRequests.delete(req.requestId);
      killProcessTree(child);
      onEvent({ requestId: req.requestId, type: 'done', finishReason: 'aborted' });
      resolve();
      return;
    }
    activeProcesses.set(req.requestId, child);

    child.stdin.on('error', () => {
      // Ignore EPIPE if child closes early
    });
    try {
      child.stdin.write(
        `${JSON.stringify({ event: 'user', message: { role: 'user', content: prompt } })}\n`,
        'utf8',
      );
      child.stdin.end();
    } catch {
      // Child close/error handler will settle
    }

    let lineBuffer = '';
    let stderr = '';
    let accumulatedDelta = '';
    let finalResponse = '';
    let resultErrorMsg = '';
    let finished = false;

    const timer = setTimeout(() => {
      killProcessTree(child);
      if (!finished) {
        finished = true;
        activeProcesses.delete(req.requestId);
        abortedRequests.delete(req.requestId);
        onEvent({ requestId: req.requestId, type: 'error', error: 'AGY CLI timed out after 180s' });
        resolve();
      }
    }, AGY_TURN_TIMEOUT_MS);

    const handleNdjsonLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('{')) return;
      try {
        const ev = JSON.parse(trimmed) as Record<string, unknown>;
        if (ev.event === 'step_update') {
          const su = ev.step_update as Record<string, unknown> | undefined;
          if (su?.step_type === 'agent_response' && typeof su.text_delta === 'string') {
            accumulatedDelta += su.text_delta;
          }
        } else if (ev.event === 'result') {
          const res = ev.result as Record<string, unknown> | undefined;
          if (res && typeof res.response === 'string') {
            finalResponse = res.response;
          }
          if (res && (res.status === 'ERROR' || res.is_error === true || (typeof res.error === 'string' && res.error))) {
            resultErrorMsg = typeof res.error === 'string' && res.error ? res.error : 'AGY CLI returned ERROR result';
          }
        }
      } catch {
        // Ignore malformed log lines
      }
    };

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      lineBuffer += chunk;
      let idx = lineBuffer.indexOf('\n');
      while (idx !== -1) {
        handleNdjsonLine(lineBuffer.slice(0, idx));
        lineBuffer = lineBuffer.slice(idx + 1);
        idx = lineBuffer.indexOf('\n');
      }
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });

    child.on('error', (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      activeProcesses.delete(req.requestId);
      abortedRequests.delete(req.requestId);
      onEvent({ requestId: req.requestId, type: 'error', error: err.message });
      resolve();
    });

    child.on('close', (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      const wasAborted = !activeProcesses.has(req.requestId) || abortedRequests.has(req.requestId);
      activeProcesses.delete(req.requestId);
      abortedRequests.delete(req.requestId);

      if (lineBuffer.trim()) handleNdjsonLine(lineBuffer);
      if (wasAborted) {
        onEvent({ requestId: req.requestId, type: 'done', finishReason: 'aborted' });
        resolve();
        return;
      }

      const rawOutput = (finalResponse || accumulatedDelta).trim();
      if (code !== 0 || resultErrorMsg) {
        onEvent({
          requestId: req.requestId,
          type: 'error',
          error: resultErrorMsg || stderr.trim() || `AGY CLI exited with code ${code ?? 'unknown'}`,
        });
        resolve();
        return;
      }

      const parsed = parseStructuredAgyJson(rawOutput);
      if (parsed) {
        const cleanReply = stripTrailingTechNote(parsed.reply);
        const cleanNote = parsed.technicalNote ? stripTrailingTechNote(parsed.technicalNote) : '';
        const composed =
          cleanNote && parsed.technicalNote?.trim()
            ? `${cleanReply}\n技术依据：${parsed.technicalNote.trim()}`
            : cleanReply;
        if (composed.trim()) {
          onEvent({ requestId: req.requestId, type: 'text-delta', delta: composed });
        }
        for (const tc of parsed.toolCalls) {
          onEvent({
            requestId: req.requestId,
            type: 'tool-call',
            toolCall: {
              id: `agy_tc_${crypto.randomUUID().slice(0, 8)}`,
              name: tc.name,
              args: tc.args,
            },
          });
        }
        onEvent({
          requestId: req.requestId,
          type: 'done',
          finishReason: parsed.toolCalls.length > 0 ? 'tool_calls' : 'stop',
        });
      } else if (rawOutput) {
        onEvent({ requestId: req.requestId, type: 'text-delta', delta: rawOutput });
        onEvent({ requestId: req.requestId, type: 'done', finishReason: 'stop' });
      } else {
        onEvent({ requestId: req.requestId, type: 'error', error: 'AGY CLI returned empty response' });
      }
      resolve();
    });
  });
}

export function abortAgyStream(requestId: string): void {
  abortedRequests.add(requestId);
  const child = activeProcesses.get(requestId);
  if (!child) return;
  activeProcesses.delete(requestId);
  killProcessTree(child);
}

export function abortAllAgyStreams(): void {
  for (const [id, child] of activeProcesses.entries()) {
    activeProcesses.delete(id);
    killProcessTree(child);
  }
}
