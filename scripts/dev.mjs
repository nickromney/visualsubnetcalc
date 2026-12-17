// Development server behind `make dev`: builds dist/, serves it, and rebuilds when src/ changes.
import { spawn, spawnSync } from 'node:child_process';
import { watch } from 'node:fs';
import { createServer } from 'node:net';

const port = process.env.PORT || '8080';

function build() {
  const { status } = spawnSync('npm', ['run', '--silent', 'build'], { stdio: 'inherit' });
  return status === 0;
}

const portIsFree = await new Promise((resolve) => {
  const probe = createServer().once('error', () => resolve(false));
  probe.listen(Number(port), '127.0.0.1', () => probe.close(() => resolve(true)));
});
if (!portIsFree) {
  console.error(`Port ${port} is already in use. Try: make dev PORT=${Number(port) + 1}`);
  process.exit(1);
}
if (!build()) {
  console.error('The build failed, so there is nothing to serve.');
  process.exit(1);
}

// Listens on this machine only. -c-1 turns caching off, so a browser refresh shows the new build.
const server = spawn('node', ['node_modules/http-server/bin/http-server', 'dist', '-c-1', '-s', '-a', '127.0.0.1', '-p', port], { stdio: 'inherit' });
server.on('exit', (code) => process.exit(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill());

let timer;
watch('src', { recursive: true }, (_event, file) => {
  if (!file || /^(tests|node_modules)\b/.test(file)) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    console.log(build() ? `  Rebuilt after a change to src/${file}. Refresh the browser.` : `  Build failed after a change to src/${file}. Still serving the last build.`);
  }, 100);
});

// Several checkouts can run side by side, so say which branch this one is.
const branch = spawnSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).stdout?.trim();
console.log(`
  Visual Subnet Calculator${branch ? ` (${branch})` : ''}

  Open     http://localhost:${port}
  Edit     files in src/, then refresh the browser
  Stop     Ctrl+C
`);
