import type { BrowserWindow } from 'electron';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AiToolDefinition } from '../src/types/agent';
import type { McpBridgeResponse, McpServerStatus } from '../src/types/electron';

const DEFAULT_MCP_PORT = 3842;
const MCP_TOOL_TIMEOUT_MS = 15_000;

let server: http.Server | null = null;
let currentPort = DEFAULT_MCP_PORT;
let registeredTools: AiToolDefinition[] = [];
let lastError: string | undefined;
let windowGetter: (() => BrowserWindow | null) | null = null;

const pendingToolCalls = new Map<
  string,
  {
    resolve: (res: McpBridgeResponse) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();

function toJsonSchemaParams(paramsSchema: Record<string, string>) {
  const properties: Record<string, { type: string; description: string }> = {};
  const required: string[] = [];
  for (const [k, rawType] of Object.entries(paramsSchema)) {
    const optional = rawType.endsWith('?');
    const base = rawType.replace(/\?$/, '').trim();
    const jsonType =
      base.startsWith('Array') || base.endsWith('[]')
        ? 'array'
        : base === 'number'
          ? 'number'
          : base === 'boolean'
            ? 'boolean'
            : 'string';
    properties[k] = { type: jsonType, description: base };
    if (!optional) required.push(k);
  }
  return {
    type: 'object',
    properties,
    required,
  };
}

function forwardToolToRenderer(toolName: string, args: Record<string, unknown>): Promise<McpBridgeResponse> {
  const win = windowGetter?.();
  if (!win || win.isDestroyed()) {
    return Promise.resolve({
      callId: 'none',
      ok: false,
      error: 'No active Cadence DAW window',
    });
  }

  const callId = crypto.randomUUID();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingToolCalls.delete(callId);
      resolve({ callId, ok: false, error: `MCP tool "${toolName}" timed out` });
    }, MCP_TOOL_TIMEOUT_MS);

    pendingToolCalls.set(callId, { resolve, timer });
    win.webContents.send('mcp:tool-request', { callId, toolName, args });
  });
}

export function handleMcpToolResponse(res: McpBridgeResponse): void {
  const pending = pendingToolCalls.get(res.callId);
  if (!pending) return;
  clearTimeout(pending.timer);
  pendingToolCalls.delete(res.callId);
  pending.resolve(res);
}

class PayloadTooLargeError extends Error {}

function isLoopbackHostHeader(hostHeader: string | undefined): boolean {
  if (!hostHeader) return true;
  const host = hostHeader.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const hostname = host.includes(']:')
    ? host.split(']:')[0]
    : host.startsWith('::1')
      ? '::1'
      : host.split(':')[0];
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1';
}

function getValidatedCorsOrigin(originHeader: string | undefined): string | null {
  if (!originHeader) return null;
  try {
    const parsed = new URL(originHeader);
    const hostname = parsed.hostname.toLowerCase();
    if (hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1' || hostname === '[::1]') {
      return parsed.origin;
    }
  } catch {
    return null;
  }
  return null;
}

function buildCorsHeaders(originHeader: string | undefined): Record<string, string> {
  const allowedOrigin = getValidatedCorsOrigin(originHeader);
  return {
    ...(allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin } : {}),
    'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  };
}

function writeJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  originHeader?: string,
): void {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...buildCorsHeaders(originHeader),
  });
  res.end(json);
}

async function readRequestBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > 2 * 1024 * 1024) {
        settled = true;
        req.destroy();
        reject(new PayloadTooLargeError('Request payload too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

export function flushPendingMcpCalls(reason = 'MCP window unavailable'): void {
  for (const [id, entry] of pendingToolCalls.entries()) {
    clearTimeout(entry.timer);
    entry.resolve({ callId: id, ok: false, error: reason });
    pendingToolCalls.delete(id);
  }
}

export function getMcpServerStatus(): McpServerStatus {
  return {
    running: Boolean(server && server.listening),
    port: currentPort,
    url: `http://127.0.0.1:${currentPort}/mcp`,
    toolCount: registeredTools.length,
    lastError,
  };
}

export async function stopMcpServer(): Promise<McpServerStatus> {
  for (const [id, entry] of pendingToolCalls.entries()) {
    clearTimeout(entry.timer);
    entry.resolve({ callId: id, ok: false, error: 'MCP server stopped' });
    pendingToolCalls.delete(id);
  }
  if (!server) return getMcpServerStatus();
  const s = server;
  server = null;
  await new Promise<void>((resolve) => {
    s.close(() => resolve());
  });
  return getMcpServerStatus();
}

export async function startMcpServer(
  port: number,
  getWindow: () => BrowserWindow | null,
  tools?: AiToolDefinition[],
): Promise<McpServerStatus> {
  windowGetter = getWindow;
  if (tools && tools.length > 0) {
    registeredTools = tools;
  }

  const safePort = Math.max(1024, Math.min(65535, Math.round(port || DEFAULT_MCP_PORT)));
  if (server && server.listening && currentPort === safePort) {
    return getMcpServerStatus();
  }

  await stopMcpServer();
  currentPort = safePort;
  lastError = undefined;

  server = http.createServer(async (req, res) => {
    const reqOrigin = req.headers.origin;
    if (!isLoopbackHostHeader(req.headers.host) || (reqOrigin !== undefined && !getValidatedCorsOrigin(reqOrigin))) {
      writeJson(res, 403, { ok: false, error: 'Forbidden non-loopback host or origin' });
      return;
    }

    if (req.method === 'OPTIONS') {
      writeJson(res, 204, {}, reqOrigin);
      return;
    }

    const reqUrl = new URL(req.url ?? '/', `http://127.0.0.1:${currentPort}`);
    if (req.method === 'GET' && reqUrl.pathname === '/health') {
      writeJson(
        res,
        200,
        {
          ok: true,
          server: 'cadence-daw-mcp',
          port: currentPort,
          toolCount: registeredTools.length,
        },
        reqOrigin,
      );
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/sse') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        ...buildCorsHeaders(reqOrigin),
      });
      res.write(`event: endpoint\ndata: http://127.0.0.1:${currentPort}/mcp\n\n`);
      const keepAlive = setInterval(() => {
        if (res.writableEnded || res.destroyed) {
          clearInterval(keepAlive);
          return;
        }
        res.write(': ping\n\n');
      }, 15_000);
      req.on('close', () => clearInterval(keepAlive));
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/mcp') {
      writeJson(res, 405, { ok: false, error: 'Method Not Allowed; use POST /mcp' }, reqOrigin);
      return;
    }

    if (req.method === 'DELETE' && reqUrl.pathname === '/mcp') {
      writeJson(res, 200, { ok: true }, reqOrigin);
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/mcp') {
      try {
        const raw = await readRequestBody(req);
        const rpc = JSON.parse(raw || '{}') as {
          jsonrpc?: string;
          id?: string | number | null;
          method?: string;
          params?: Record<string, unknown>;
        };
        const rpcId = rpc.id ?? null;

        const isNotification =
          rpc.id === undefined ||
          (rpc.id === null && typeof rpc.method === 'string' && rpc.method.startsWith('notifications/'));
        if (isNotification) {
          res.writeHead(202, buildCorsHeaders(reqOrigin));
          res.end();
          return;
        }

        if (rpc.method === 'ping') {
          writeJson(res, 200, { jsonrpc: '2.0', id: rpcId, result: {} }, reqOrigin);
          return;
        }

        if (rpc.method === 'initialize') {
          const clientVer =
            typeof rpc.params?.protocolVersion === 'string' && rpc.params.protocolVersion
              ? rpc.params.protocolVersion
              : '2025-03-26';
          writeJson(
            res,
            200,
            {
              jsonrpc: '2.0',
              id: rpcId,
              result: {
                protocolVersion: clientVer,
                capabilities: { tools: {} },
                serverInfo: { name: 'cadence-daw-mcp', version: '3.0.0' },
              },
            },
            reqOrigin,
          );
          return;
        }

        if (rpc.method === 'tools/list') {
          writeJson(
            res,
            200,
            {
              jsonrpc: '2.0',
              id: rpcId,
              result: {
                tools: registeredTools.map((t) => ({
                  name: t.name,
                  description: `[${t.category}] ${t.description}`,
                  inputSchema: toJsonSchemaParams(t.paramsSchema),
                })),
              },
            },
            reqOrigin,
          );
          return;
        }

        if (rpc.method === 'tools/call') {
          const params = rpc.params ?? {};
          const toolName = String(params.name ?? '');
          const args = (params.arguments && typeof params.arguments === 'object'
            ? params.arguments
            : {}) as Record<string, unknown>;
          const outcome = await forwardToolToRenderer(toolName, args);
          if (!outcome.ok) {
            writeJson(
              res,
              200,
              {
                jsonrpc: '2.0',
                id: rpcId,
                result: {
                  isError: true,
                  content: [{ type: 'text', text: outcome.error ?? 'Tool execution failed' }],
                },
              },
              reqOrigin,
            );
            return;
          }
          writeJson(
            res,
            200,
            {
              jsonrpc: '2.0',
              id: rpcId,
              result: {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify(
                      { summary: outcome.summary ?? 'OK', data: outcome.data ?? null },
                      null,
                      2,
                    ),
                  },
                ],
              },
            },
            reqOrigin,
          );
          return;
        }

        writeJson(
          res,
          200,
          {
            jsonrpc: '2.0',
            id: rpcId,
            error: { code: -32601, message: `Method not found: ${String(rpc.method)}` },
          },
          reqOrigin,
        );
      } catch (err) {
        const statusCode = err instanceof PayloadTooLargeError ? 413 : 400;
        writeJson(
          res,
          statusCode,
          {
            jsonrpc: '2.0',
            id: null,
            error: {
              code: statusCode === 413 ? -32000 : -32700,
              message: err instanceof Error ? err.message : String(err),
            },
          },
          reqOrigin,
        );
      }
      return;
    }

    writeJson(res, 404, { ok: false, error: 'Not found' }, reqOrigin);
  });

  await new Promise<void>((resolve) => {
    server!.once('error', (err) => {
      lastError = err instanceof Error ? err.message : String(err);
      server = null;
      resolve();
    });
    server!.listen(currentPort, '127.0.0.1', () => {
      lastError = undefined;
      resolve();
    });
  });

  return getMcpServerStatus();
}
