import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from './app.ts';

const STRIP_PROXY_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'accept-encoding',
]);

const app = createApiApp();

function sendJsonError(res: ServerResponse, status: number, message: string): void {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ error: message }));
}

function readRawBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function proxyToApiOrigin(
  req: IncomingMessage,
  res: ServerResponse,
  rawOrigin: string,
): Promise<boolean> {
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(rawOrigin);
  } catch {
    sendJsonError(
      res,
      502,
      'Invalid API_ORIGIN configured on Vercel. Provide a full https:// origin URL.',
    );
    return true;
  }

  if (parsedOrigin.protocol !== 'https:' && parsedOrigin.protocol !== 'http:') {
    sendJsonError(
      res,
      502,
      'Invalid API_ORIGIN protocol configured on Vercel. Use https://.',
    );
    return true;
  }

  const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (reqHost && parsedOrigin.host.toLowerCase() === reqHost) {
    return false;
  }

  const reqUrl = req.url || '/';
  const targetUrl = `${parsedOrigin.origin}${reqUrl.startsWith('/') ? reqUrl : `/${reqUrl}`}`;

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    const lower = key.toLowerCase();
    if (STRIP_PROXY_HEADERS.has(lower) || value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        headers.append(lower, item);
      }
    } else {
      headers.set(lower, value);
    }
  }
  if (reqHost) {
    headers.set('x-forwarded-host', reqHost);
  }
  const reqProto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  headers.set('x-forwarded-proto', reqProto);

  const method = (req.method || 'GET').toUpperCase();
  const init: RequestInit = {
    method,
    headers,
    redirect: 'manual',
  };

  if (method !== 'GET' && method !== 'HEAD') {
    const bodyBuf = await readRawBody(req);
    if (bodyBuf.length > 0) {
      init.body = new Uint8Array(bodyBuf);
    }
  }

  try {
    const upstream = await fetch(targetUrl, init);
    res.statusCode = upstream.status;
    upstream.headers.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (lower === 'transfer-encoding' || lower === 'content-encoding' || lower === 'content-length') {
        return;
      }
      res.setHeader(key, value);
    });
    const outBuf = Buffer.from(await upstream.arrayBuffer());
    res.end(outBuf);
  } catch (err) {
    console.error('Vercel API_ORIGIN proxy error:', err);
    sendJsonError(
      res,
      502,
      'Unable to reach the external backend API server configured in API_ORIGIN.',
    );
  }
  return true;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const rawOrigin = (process.env.API_ORIGIN || '').trim().replace(/\/+$/, '');
  const reqPath = (req.url || '').split('?')[0];
  if (rawOrigin && (reqPath.startsWith('/api') || reqPath.startsWith('/uploads'))) {
    try {
      const proxied = await proxyToApiOrigin(req, res, rawOrigin);
      if (proxied) return;
    } catch (err) {
      console.error('Vercel proxy handler error:', err);
      sendJsonError(res, 502, 'Proxy request to backend API failed.');
      return;
    }
  }

  app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
