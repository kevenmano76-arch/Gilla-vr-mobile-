import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { GameServerStore, StoreError } from './store.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.svg': 'image/svg+xml',
};

function sendJson(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 1_000_000) {
      throw new StoreError(413, 'BODY_TOO_LARGE', 'Corpo da requisição grande demais.');
    }
  }
  if (!body) return {};
  try {
    return JSON.parse(body);
  } catch {
    throw new StoreError(400, 'INVALID_JSON', 'JSON inválido.');
  }
}

function serveStatic(request, response, root, pathname) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return false; }
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const filename = path.resolve(root, relative);
  if (!filename.startsWith(`${path.resolve(root)}${path.sep}`) && filename !== path.resolve(root, 'index.html')) {
    sendJson(response, 403, { error: 'Caminho inválido.' });
    return true;
  }
  let stat;
  try { stat = fs.statSync(filename); } catch { return false; }
  if (!stat.isFile()) return false;
  response.writeHead(200, {
    'Content-Type': MIME_TYPES[path.extname(filename).toLowerCase()] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': path.extname(filename) === '.html' ? 'no-cache' : 'public, max-age=300',
  });
  if (request.method === 'HEAD') response.end();
  else fs.createReadStream(filename).pipe(response);
  return true;
}

export function createApiServer(store = new GameServerStore(), { staticRoot = null } = {}) {
  return http.createServer(async (request, response) => {
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (request.method === 'OPTIONS') {
      response.writeHead(204);
      response.end();
      return;
    }

    try {
      const url = new URL(request.url, 'http://localhost');
      if (staticRoot && serveStatic(request, response, staticRoot, url.pathname)) return;
      const parts = url.pathname.split('/').filter(Boolean);

      if (request.method === 'GET' && url.pathname === '/api/health') {
        sendJson(response, 200, { ok: true });
        return;
      }
      if (request.method === 'GET' && url.pathname === '/api/servers') {
        sendJson(response, 200, { servers: store.listPublicServers() });
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/servers') {
        const result = store.createServer(await readJson(request));
        sendJson(response, 201, result);
        return;
      }

      if (parts[0] === 'api' && parts[1] === 'servers' && parts[2]) {
        const code = decodeURIComponent(parts[2]).toUpperCase();
        if (parts.length === 3 && request.method === 'GET') {
          sendJson(response, 200, { server: store.getPublicServer(code) });
          return;
        }
        if (parts.length === 4 && parts[3] === 'join' && request.method === 'POST') {
          const result = store.joinServer(code, await readJson(request));
          sendJson(response, 200, result);
          return;
        }
        if (parts.length === 4 && parts[3] === 'leave' && request.method === 'POST') {
          const body = await readJson(request);
          const result = store.leaveServer(code, body.playerId, body.token);
          sendJson(response, 200, result);
          return;
        }
        if (parts.length === 4 && parts[3] === 'start' && request.method === 'POST') {
          const body = await readJson(request);
          const result = store.startServer(code, body.playerId, body.token);
          sendJson(response, 200, result);
          return;
        }
      }

      sendJson(response, 404, { error: 'Rota não encontrada.' });
    } catch (error) {
      const status = error instanceof StoreError ? error.status : 400;
      sendJson(response, status, {
        error: error.message || 'Erro interno.',
        code: error.code || 'BAD_REQUEST',
      });
    }
  });
}
