// Runs the Playwright tests against this checkout's own dist/ on a port of its own, so that several
// git worktrees can test at the same time. The repository's playwright.config.ts always uses port 8443.
// Usage: BENCH_PORT=8451 npx playwright test -c bench/playwright.worktree.config.ts --project=chromium [file]
// Needs a certificate: BENCH_CERT and BENCH_KEY, or certs/cert.pem and certs/cert.key in this checkout.
import { defineConfig } from '@playwright/test';
import { join, resolve } from 'node:path';
import base from '../playwright.config';

const root = resolve(__dirname, '..');
const port = Number(process.env.BENCH_PORT ?? 8451);
const cert = process.env.BENCH_CERT ?? join(root, 'certs/cert.pem');
const key = process.env.BENCH_KEY ?? join(root, 'certs/cert.key');

export default defineConfig({
  ...base,
  testDir: join(root, 'src/tests'),
  outputDir: join(root, 'bench/.out/test-results'),
  reporter: 'line',
  use: { ...base.use, baseURL: `https://localhost:${port}` },
  webServer: {
    command: `node scripts/serve.mjs dist --port ${port} --cert "${cert}" --key "${key}"`,
    cwd: root,
    port,
    reuseExistingServer: false,
  },
});
