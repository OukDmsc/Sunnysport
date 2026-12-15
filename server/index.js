import http from 'node:http';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { routes } from './routes/index.js';
import { ApiError, matchRoute, rateLimit, ROLE_RANK, sessionUser } from './lib.js';
import { ready } from './db.js';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC_DIR = path.join(ROOT, 'public');
const MAX_BODY = 1_000_000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2'
};

function sendJson(res, status, data) {
  const body = data === undefined ? '' : JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new ApiError(413, 'Request is too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleApi(req, res, url) {
  await ready();
  const parts = url.pathname.split('/').filter(Boolean);
  const match = matchRoute(routes, req.method, parts);
  if (!match) throw new ApiError(404, 'API endpoint not found.');

  let body = {};
  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) {
    const raw = await readBody(req);
    if (raw) {
      const type = String(req.headers['content-type'] || '');
      if (!type.includes('application/json')) throw new ApiError(415, 'Please send JSON (Content-Type: application/json).');
      try { body = JSON.parse(raw); } catch { throw new ApiError(400, 'Invalid JSON body.'); }
    }
  }

  const ip = req.socket.remoteAddress || 'unknown';
  rateLimit(`api:${ip}`, 600, 60_000);
  const user = await sessionUser(req);
  const need = match.route.auth;
  if (need) {
    if (!user) throw new ApiError(401, 'Please sign in first.');
    if (need !== 'user' && (ROLE_RANK[user.role] ?? -1) < ROLE_RANK[need]) {
      throw new ApiError(403, 'You do not have permission for this action.');
    }
  }

  const ctx = {
    req, res, ip, user, body,
    params: match.params,
    query: url.searchParams,
    status: 200
  };
  const result = await match.route.handler(ctx);
  if (res.writableEnded) return;
  sendJson(res, ctx.status, result);
}

async function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end();
  }
  let rel;
  try { rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, ''); }
  catch { res.writeHead(400); return res.end('Bad request'); }
  const file = path.resolve(PUBLIC_DIR, rel);
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  try {
    const data = await readFile(file);
    const ext = path.extname(file).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': data.length,
      'Cache-Control': 'no-cache'
    };
    if (ext === '.html') {
      headers['Content-Security-Policy'] = "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; media-src 'self' https:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
    }
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

export async function handle(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch {
    res.writeHead(400);
    return res.end('Bad request');
  }

  try {
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else await serveStatic(req, res, url);
  } catch (err) {
    if (res.writableEnded) return;
    if (err instanceof ApiError) return sendJson(res, err.status, { error: err.message });
    console.error(err);
    sendJson(res, 500, { error: 'Something went wrong on the server.' });
  }
}

export function createServer() {
  return http.createServer(handle);
}

export function startServer(port = Number(process.env.PORT) || 3000) {
  const server = createServer();
  server.listen(port, '0.0.0.0', () => {
    const actual = server.address().port;
    console.log(`\n☀  Sunny Sport Club running at http://localhost:${actual}`);
    for (const iface of Object.values(os.networkInterfaces()).flat()) {
      if (iface && iface.family === 'IPv4' && !iface.internal) console.log(`   On your phone: http://${iface.address}:${actual}`);
    }
  });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) startServer();
