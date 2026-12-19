import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { serve } from '../scripts/serve.mjs';

let folder;
let server;

// http.request sends the path as written; fetch would tidy away the `..` these tests need.
const get = (path, method = 'GET') =>
  new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port: server.address().port, path, method }, response => {
      let body = '';
      response.on('data', chunk => {
        body += chunk;
      });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
    })
      .on('error', reject)
      .end();
  });

before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'serve-test-'));
  await mkdir(join(folder, 'site'));
  await mkdir(join(folder, 'site-private'));
  await writeFile(join(folder, 'secret.txt'), 'secret');
  await writeFile(join(folder, 'site-private', 'secret.txt'), 'secret');
  await writeFile(join(folder, 'site', 'index.html'), 'home');
  await writeFile(join(folder, 'site', '404.html'), 'missing');
  await writeFile(join(folder, 'site', 'main.js'), 'code');
  server = await serve(join(folder, 'site'), { port: 0 });
});

after(async () => {
  server.close();
  await rm(folder, { recursive: true });
});

test('serves files with a type and no caching, ignoring the query', async () => {
  const home = await get('/?c=old-share-link');
  assert.equal(home.status, 200);
  assert.equal(home.body, 'home');
  assert.match(home.headers['content-type'], /^text\/html/);
  assert.match(home.headers['cache-control'], /no-store/);
  assert.match((await get('/main.js')).headers['content-type'], /^text\/javascript/);
  assert.equal((await get('/main.js', 'HEAD')).body, '');
});

test('shows 404.html for a missing page', async () => {
  const missing = await get('/nothing-here');
  assert.equal(missing.status, 404);
  assert.equal(missing.body, 'missing');
});

test('never serves files outside the folder', async () => {
  for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/../site-private/secret.txt', '/%', '/%00']) {
    const response = await get(path);
    assert.equal(response.status, 400, path);
    assert.doesNotMatch(response.body, /secret/);
  }
});

test('listens on this machine only and reports a busy port', async () => {
  assert.equal(server.address().address, '127.0.0.1');
  await assert.rejects(serve(folder, { port: server.address().port }), { code: 'EADDRINUSE' });
});
