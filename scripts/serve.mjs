// Serves a folder of static files on this machine only, with caching off.
// Usage: node scripts/serve.mjs <folder> [--port 8080] [--cert cert.pem --key key.pem]
import { readFileSync, realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.xml': 'application/xml; charset=utf-8',
};

// The file a request path refers to, or null if it is malformed or outside the folder.
function fileFor(root, url) {
  let path;
  try {
    path = decodeURIComponent(url.split(/[?#]/)[0]);
  } catch {
    return null;
  }
  if (path.includes('\0')) return null;
  const file = resolve(join(root, path.endsWith('/') ? `${path}index.html` : path));
  return file.startsWith(root + sep) ? file : null;
}

// Resolves to the listening server, or rejects if the port cannot be used.
export function serve(folder, { port = 8080, cert, key } = {}) {
  const root = resolve(folder);

  const handle = async (request, response) => {
    const send = (status, type, body) => {
      response.writeHead(status, {
        'Content-Type': type,
        'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    };

    if (request.method !== 'GET' && request.method !== 'HEAD') return send(405, TYPES['.txt'], 'Method not allowed');
    const file = fileFor(root, request.url);
    if (!file) return send(400, TYPES['.txt'], 'Bad request');
    try {
      // Cloudflare Pages serves ipv6.html at /ipv6, so a path with no extension tries .html too.
      const page = extname(file) === '' ? `${file}.html` : file;
      const body = await readFile(page);
      send(200, TYPES[extname(page)] ?? 'application/octet-stream', body);
    } catch {
      // Cloudflare Pages shows 404.html for a missing page, so do the same here.
      send(404, TYPES['.html'], await readFile(join(root, '404.html')).catch(() => 'Not found'));
    }
  };

  const server = cert && key
    ? https.createServer({ cert: readFileSync(cert), key: readFileSync(key) }, handle)
    : http.createServer(handle);
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => done(server));
  });
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { port: { type: 'string', default: process.env.PORT || '8080' }, cert: { type: 'string' }, key: { type: 'string' } },
  });
  if (positionals.length !== 1 || !values.cert !== !values.key) {
    console.error('Usage: node scripts/serve.mjs <folder> [--port 8080] [--cert cert.pem --key key.pem]');
    process.exit(2);
  }
  try {
    await serve(positionals[0], { ...values, port: Number(values.port) });
  } catch (error) {
    console.error(error.code === 'EADDRINUSE' ? `Port ${values.port} is already in use.` : error.message);
    process.exit(1);
  }
  console.log(`Serving ${positionals[0]} on ${values.cert ? 'https' : 'http'}://localhost:${values.port}`);
}
