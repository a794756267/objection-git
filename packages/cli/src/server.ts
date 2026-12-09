import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import {
  callLLMWithTelemetry,
  type CaseInput,
  type ContextFileReadRequest,
  type RoleModelConfig,
} from '@objection-git/core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function resolvePublicDir(): string | null {
  const candidates = [
    path.resolve(__dirname, '../public'),
    path.resolve(__dirname, '../../web/dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

function isAllowedProxyTarget(baseUrl: string): boolean {
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function openInBrowser(url: string): void {
  const platform = process.platform;
  const cmd = platform === 'darwin' ? 'open' : platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.unref();
  } catch {
    // Non-fatal if headless
  }
}

export async function startLocalCourtroomServer(options: {
  caseInput: CaseInput;
  port: number;
  noOpen?: boolean;
}): Promise<{ url: string; close: () => Promise<void> }> {
  const publicDir = resolvePublicDir();
  if (!publicDir) {
    throw new Error('Web courtroom bundle not found. Run `pnpm build` first.');
  }

  // Strip non-serializable contextProvider function when sending CaseInput JSON to browser
  const { contextProvider, ...serializableCaseInput } = options.caseInput;

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (req.method === 'GET' && reqUrl.pathname === '/api/local-case') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          caseInput: serializableCaseInput,
          proxyUrl: '/api/llm-proxy',
          hasContextEndpoint: Boolean(contextProvider),
        }),
      );
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/local-context') {
      if (!contextProvider) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ snippet: null }));
        return;
      }
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as ContextFileReadRequest;
        const snippet = await contextProvider.readFile(body);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ snippet }));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ snippet: null }));
      }
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/llm-proxy') {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          config: RoleModelConfig;
          messages: Array<{ role: 'system' | 'user'; content: string }>;
          temperature?: number;
        };

        if (!body?.config?.baseUrl || !isAllowedProxyTarget(body.config.baseUrl)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Only HTTPS or localhost LLM base URLs are permitted.' }));
          return;
        }

        const { text, metric } = await callLLMWithTelemetry({
          stage: 'cli-proxy',
          cfg: body.config,
          messages: body.messages,
          temperature: body.temperature ?? 0.2,
          timeoutMs: 95_000,
        });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            text,
            usage: {
              promptTokens: metric.promptTokens,
              completionTokens: metric.completionTokens,
              reasoningTokens: metric.reasoningTokens,
              cachedTokens: metric.cachedTokens,
              totalTokens: metric.totalTokens,
            },
          }),
        );
      } catch (err) {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
      return;
    }

    // Static asset serving with path traversal protection
    const cleanPath = reqUrl.pathname === '/' ? '/index.html' : reqUrl.pathname;
    const candidate = path.resolve(publicDir, `.${cleanPath}`);
    const filePath = candidate.startsWith(publicDir) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()
      ? candidate
      : path.join(publicDir, 'index.html');

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });

  const listenOnPort = (port: number): Promise<number> =>
    new Promise((resolve, reject) => {
      server.once('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && port < options.port + 15) {
          resolve(listenOnPort(port + 1));
        } else {
          reject(err);
        }
      });
      server.listen(port, '127.0.0.1', () => {
        const addr = server.address();
        resolve(typeof addr === 'object' && addr ? addr.port : port);
      });
    });

  const actualPort = await listenOnPort(options.port);
  const url = `http://127.0.0.1:${actualPort}`;

  if (!options.noOpen) {
    openInBrowser(url);
  }

  return {
    url,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
