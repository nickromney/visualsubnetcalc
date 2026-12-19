// Times the first (cold) load of the page: first paint, first contentful paint, DOMContentLoaded, load,
// the CDP task / script / style / layout durations and the requests made, with optional throttling.
// Usage: node bench/load.mjs [--dist folder] [--repeats 15] [--path /,/ipv6] [--json out.json]
//                            [--throttle none|slow] [--compress] [--browser chromium|firefox] [--requests]
//   --throttle slow  1.6 Mbit/s down, 150 ms round trip, 4x CPU slowdown (Chromium only)
//   --h2             serves over HTTP/2 with TLS (needs --cert/--key or BENCH_CERT/BENCH_KEY), like Cloudflare Pages; implies --compress
//   --compress       serves every file Brotli-compressed, as Cloudflare Pages does (the local server does not)
//   --requests       also prints the request list of one load (start, end, bytes, duplicates)
// Each sample is a new browser context with nothing cached. Prints medians and the spread (min to max).
import { createServer } from 'node:http';
import { createSecureServer } from 'node:http2';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { brotliCompressSync } from 'node:zlib';
import { extname, join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium, firefox } from '@playwright/test';
import { serve } from '../scripts/serve.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values: args } = parseArgs({
  options: {
    dist: { type: 'string' },
    repeats: { type: 'string', default: '15' },
    path: { type: 'string', default: '/,/ipv6' },
    json: { type: 'string' },
    throttle: { type: 'string', default: 'none' },
    compress: { type: 'boolean', default: false },
    h2: { type: 'boolean', default: false },
    cert: { type: 'string', default: process.env.BENCH_CERT ?? join(root, 'certs/cert.pem') },
    key: { type: 'string', default: process.env.BENCH_KEY ?? join(root, 'certs/cert.key') },
    browser: { type: 'string', default: 'chromium' },
    requests: { type: 'boolean', default: false },
  },
});
const folder = args.dist ? resolve(args.dist) : join(root, 'dist');
const inner = await serve(folder, { port: 0 });
let origin = `http://127.0.0.1:${inner.address().port}`;
let front;
if (args.h2) args.compress = true;
if (args.compress) {
  // A small server that Brotli-compresses text files (compressed once, then kept)
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
    '.webmanifest': 'application/manifest+json',
  };
  const kept = new Map();
  const handler = async (request, response) => {
    request.url ??= request.headers[':path'];
    try {
      const path = decodeURIComponent(request.url.split(/[?#]/)[0]);
      const file = resolve(join(folder, path === '/' ? 'index.html' : path === '/ipv6' ? 'ipv6.html' : path));
      if (!kept.has(file)) {
        const body = await readFile(file);
        const type = types[extname(file)] ?? 'application/octet-stream';
        const text = /^text|manifest/.test(type);
        kept.set(file, { type, text, body: text ? brotliCompressSync(body) : body });
      }
      const { type, text, body } = kept.get(file);
      response.writeHead(200, {
        'content-type': type,
        'content-length': body.length,
        ...(text ? { 'content-encoding': 'br' } : {}),
        'cache-control': 'no-store',
      });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  };
  front = args.h2
    ? createSecureServer({ cert: readFileSync(args.cert), key: readFileSync(args.key), allowHTTP1: true }, handler)
    : createServer(handler);
  await new Promise(done => front.listen(0, args.h2 ? '::' : '127.0.0.1', done));
  origin = `${args.h2 ? 'https' : 'http'}://localhost:${front.address().port}`;
}

const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const browser = await (args.browser === 'firefox' ? firefox : chromium).launch();
const results = {};
try {
  for (const path of args.path.split(',')) {
    const samples = {};
    const add = (key, value) => (samples[key] ??= []).push(value);
    for (let index = 0; index < Number(args.repeats) + 1; index++) {
      const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, ignoreHTTPSErrors: true });
      const page = await context.newPage();
      let client;
      const requests = [];
      if (args.browser === 'chromium') {
        client = await context.newCDPSession(page);
        await client.send('Network.enable');
        await client.send('Network.setCacheDisabled', { cacheDisabled: true });
        await client.send('Performance.enable');
        if (args.throttle === 'slow') {
          await client.send('Network.emulateNetworkConditions', {
            offline: false,
            latency: 150,
            downloadThroughput: 1.6e6 / 8,
            uploadThroughput: 750e3 / 8,
          });
          await client.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        }
        client.on(
          'Network.requestWillBeSent',
          event =>
            event.request.url.startsWith('data:') ||
            requests.push({ url: event.request.url.replace(origin, ''), id: event.requestId, start: event.timestamp }),
        );
        client.on('Network.loadingFinished', event => {
          const r = requests.find(item => item.id === event.requestId);
          if (r) {
            r.end = event.timestamp;
            r.bytes = event.encodedDataLength;
          }
        });
      }
      await page.goto(origin + path, { waitUntil: 'load' });
      await page.waitForTimeout(150);
      const timing = await page.evaluate(() => {
        const [navigation] = performance.getEntriesByType('navigation');
        const paint = Object.fromEntries(performance.getEntriesByType('paint').map(entry => [entry.name, entry.startTime]));
        return {
          fp: paint['first-paint'],
          fcp: paint['first-contentful-paint'],
          dcl: navigation.domContentLoadedEventEnd,
          load: navigation.loadEventEnd,
          responseEnd: navigation.responseEnd,
        };
      });
      const metrics = {};
      if (client) {
        for (const { name, value } of (await client.send('Performance.getMetrics')).metrics) metrics[name] = value;
      }
      if (index > 0) {
        // the first run warms the browser and is dropped
        for (const [key, value] of Object.entries(timing)) if (value !== undefined) add(key, value);
        for (const key of ['TaskDuration', 'ScriptDuration', 'RecalcStyleDuration', 'LayoutDuration'])
          if (key in metrics) add(key, metrics[key] * 1000);
        add('requests', requests.length);
        add(
          'bytes',
          requests.reduce((sum, item) => sum + (item.bytes ?? 0), 0),
        );
      }
      if (args.requests && index === 1) {
        const zero = Math.min(...requests.map(item => item.start));
        for (const item of requests)
          console.log(
            `  ${((item.start - zero) * 1000).toFixed(1).padStart(7)} -> ${(((item.end ?? item.start) - zero) * 1000).toFixed(1).padStart(7)} ms ${String(item.bytes ?? '').padStart(7)} B  ${item.url}`,
          );
      }
      await context.close();
    }
    results[path] = Object.fromEntries(
      Object.entries(samples).map(([key, values]) => [key, { median: median(values), min: Math.min(...values), max: Math.max(...values) }]),
    );
    console.log(`${path} (${args.browser}, throttle ${args.throttle}${args.compress ? ', brotli' : ''}, ${args.repeats} runs)`);
    for (const [key, { median: m, min, max }] of Object.entries(results[path]))
      console.log(`  ${key.padEnd(20)} ${m.toFixed(1).padStart(9)}   (${min.toFixed(1)} - ${max.toFixed(1)})`);
  }
  if (args.json) (await import('node:fs')).writeFileSync(args.json, JSON.stringify(results, null, 2));
} finally {
  await browser.close();
  front?.close();
  inner.close();
}
