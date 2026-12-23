import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createApiApp } from './server/app.ts';

function resolveServerPort(): number {
  if (process.env.PORT) {
    const envPort = Number(process.env.PORT);
    if (Number.isFinite(envPort) && envPort > 0) return envPort;
  }
  const flagIdx = process.argv.findIndex((arg) => arg === '--port' || arg === '-p');
  if (flagIdx !== -1 && process.argv[flagIdx + 1]) {
    const argPort = Number(process.argv[flagIdx + 1]);
    if (Number.isFinite(argPort) && argPort > 0) return argPort;
  }
  const eqFlag = process.argv.find((arg) => arg.startsWith('--port='));
  if (eqFlag) {
    const eqPort = Number(eqFlag.slice('--port='.length));
    if (Number.isFinite(eqPort) && eqPort > 0) return eqPort;
  }
  return 3000;
}

const PORT = resolveServerPort();

async function startServer() {
  const app = createApiApp();
  const httpServer = http.createServer(app);
  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProd) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const disableHmr = process.env.DISABLE_HMR === 'true';

    if (disableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(`
var sheetsMap = {};
var linkSheetsMap = {};
function forEachNode(list, fn) {
  if (!list) return;
  for (var i = 0; i < list.length; i++) fn(list[i]);
}
function escapeAttr(val) {
  return String(val).replace(/["\\\\]/g, '\\\\$&');
}
if (typeof document !== 'undefined') {
  forEachNode(document.querySelectorAll('style[data-vite-dev-id]'), function (el) {
    sheetsMap[el.getAttribute('data-vite-dev-id')] = el;
  });
  forEachNode(document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]'), function (el) {
    linkSheetsMap[el.getAttribute('data-vite-dev-id')] = el;
  });
}
export function updateStyle(id, content) {
  if (linkSheetsMap[id]) return;
  var style = sheetsMap[id];
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap[id] = style;
}
export function removeStyle(id) {
  if (linkSheetsMap[id]) {
    forEachNode(document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + escapeAttr(id) + '"]'), function (el) {
      if (el && el.parentNode) el.parentNode.removeChild(el);
    });
    delete linkSheetsMap[id];
  }
  var style = sheetsMap[id];
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    delete sheetsMap[id];
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export class ErrorOverlay {}
`);
      });
    }

    const vitePromise = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: disableHmr
            ? { middlewareMode: true, hmr: false, ws: false }
            : { middlewareMode: true, hmr: true, ws: { server: httpServer } },
          appType: 'spa',
        }),
      )
      .catch((err) => {
        console.error('Fatal Vite middleware startup error:', err);
        process.exit(1);
      });

    app.use((req, res, next) => {
      vitePromise
        .then((vite) => {
          vite.middlewares(req, res, next);
        })
        .catch(next);
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SureDeal Store server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
