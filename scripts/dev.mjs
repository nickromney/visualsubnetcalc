// Development server behind `make dev`: builds dist/, serves it, and rebuilds when src/ changes.
import { spawnSync } from 'node:child_process';
import { watch } from 'node:fs';
import { serve } from './serve.mjs';

const port = process.env.PORT || '8080';

function build() {
  const { status } = spawnSync('npm', ['run', '--silent', 'build'], { stdio: 'inherit' });
  return status === 0;
}

try {
  await serve('dist', { port: Number(port) });
} catch (error) {
  console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use. Try: make dev PORT=${Number(port) + 1}` : error.message);
  process.exit(1);
}
if (!build()) {
  console.error('The build failed, so there is nothing to serve.');
  process.exit(1);
}

let timer;
watch('src', { recursive: true }, (_event, file) => {
  if (!file || /^(tests|node_modules)\b/.test(file)) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    console.log(
      build()
        ? `  Rebuilt after a change to src/${file}. Refresh the browser.`
        : `  Build failed after a change to src/${file}. Still serving the last build.`,
    );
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
