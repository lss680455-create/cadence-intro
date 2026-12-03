import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { LlmStreamRequest } from './src/types/electron';
import {
  abortAgyStream,
  getAgyStatus,
  listAgyModels,
  registerCadenceMcpInAgy,
  streamAgyTurn,
} from './electron/agyRunner';

const MAX_AGY_BODY_BYTES = 2 * 1024 * 1024;

class HttpStatusError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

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

function isLoopbackOriginHeader(originHeader: string | undefined): boolean {
  if (!originHeader) return true;
  try {
    const parsed = new URL(originHeader);
    const hostname = parsed.hostname.toLowerCase();
    return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1' || hostname === '[::1]';
  } catch {
    return false;
  }
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const ctype = String(req.headers['content-type'] ?? '').toLowerCase();
  if (!ctype.includes('application/json')) {
    return Promise.reject(new HttpStatusError(415, 'Content-Type must be application/json'));
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    req.on('data', (c: Buffer) => {
      if (settled) return;
      total += c.length;
      if (total > MAX_AGY_BODY_BYTES) {
        settled = true;
        req.destroy();
        reject(new HttpStatusError(413, 'Request body too large'));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {});
      } catch (err) {
        reject(new HttpStatusError(400, err instanceof Error ? err.message : 'Invalid JSON'));
      }
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function writeJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function cadenceAgyDevBridge(): Plugin {
  return {
    name: 'cadence-agy-dev-bridge',
    configureServer(server) {
      server.middlewares.use('/__cadence_agy', async (req, res, next) => {
        try {
          if (!isLoopbackHostHeader(req.headers.host) || !isLoopbackOriginHeader(req.headers.origin)) {
            writeJson(res, 403, { ok: false, error: 'Forbidden non-loopback origin or host' });
            return;
          }

          const url = new URL(req.url ?? '/', 'http://127.0.0.1');

          if (req.method === 'GET' && url.pathname === '/status') {
            const proxy = url.searchParams.get('proxy') ?? undefined;
            const status = await getAgyStatus(proxy);
            writeJson(res, 200, status);
            return;
          }

          if (req.method === 'GET' && url.pathname === '/models') {
            const proxy = url.searchParams.get('proxy') ?? undefined;
            const models = await listAgyModels(proxy);
            writeJson(res, 200, models);
            return;
          }

          if (req.method === 'POST' && url.pathname === '/register-mcp') {
            const body = await readJsonBody(req);
            const result = await registerCadenceMcpInAgy(Number(body.port ?? 3842));
            writeJson(res, 200, result);
            return;
          }

          if (req.method === 'POST' && url.pathname === '/abort') {
            const body = await readJsonBody(req);
            if (typeof body.requestId === 'string') {
              abortAgyStream(body.requestId);
            }
            writeJson(res, 200, { ok: true });
            return;
          }

          if (req.method === 'POST' && url.pathname === '/stream') {
            const body = (await readJsonBody(req)) as unknown as LlmStreamRequest;
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
            res.setHeader('Connection', 'keep-alive');

            res.on('close', () => {
              if (!res.writableEnded && body?.requestId) {
                abortAgyStream(body.requestId);
              }
            });

            await streamAgyTurn(body, (ev) => {
              if (!res.writableEnded) {
                res.write(`data: ${JSON.stringify(ev)}\n\n`);
              }
            });
            if (!res.writableEnded) {
              res.end();
            }
            return;
          }

          next();
        } catch (err) {
          const status = err instanceof HttpStatusError ? err.statusCode : 500;
          writeJson(res, status, {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), cadenceAgyDevBridge()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
