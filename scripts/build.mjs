// Builds the site: copies the static files from src/ to dist/, compiles src/ts to dist/js, and writes
// ipv6.html, which is index.html with the address family and its defaults changed.
// Usage: node scripts/build.mjs
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const dist = join(root, 'dist');
const STATIC = ['css', 'icon', '404.html', 'favicon.ico', 'robots.txt', 'sitemap.xml', 'ads.txt'];

const IPV4_PATTERN = 'pattern="^(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)"';

// What ipv6.html changes in index.html: [text to find, replacement, how many times it must appear].
// The build stops if a count is wrong, so an edit to one of these lines cannot be missed. Text that is not
// listed here is the same on both pages; blocks with class "ipv4-only" are hidden on the IPv6 page.
const IPV6_CHANGES = [
  ['<html lang="en" data-bs-theme="dark">', '<html lang="en" data-bs-theme="dark" data-family="ipv6">', 1],
  ['<title>Visual Subnet Calculator - Fork</title>', '<title>Visual IPv6 Subnet Calculator - Fork</title>', 1],
  ['content="https://visualsubnetcalculator.pages.dev/"', 'content="https://visualsubnetcalculator.pages.dev/ipv6"', 2],
  ['<a href="/" class="text-decoration-none text-reset"\n            >Visual Subnet Calculator - Fork</a', '<a href="/ipv6" class="text-decoration-none text-reset"\n            >Visual IPv6 Subnet Calculator - Fork</a', 1],
  ['<a href="/" aria-current="page">IPv4</a>', '<a href="/">IPv4</a>', 1],
  ['<a href="/ipv6">IPv6</a>', '<a href="/ipv6" aria-current="page">IPv6</a>', 1],
  ['value="10.0.0.0"', 'value="2001:db8::"', 1],
  ['value="16"', 'value="48"', 1],
  // The page checks addresses itself. No pattern attribute can describe every way to write an IPv6 address.
  [IPV4_PATTERN, 'spellcheck="false"', 2],
  ['pattern="^([0-9]|[12][0-9]|3[0-2])$"', 'pattern="^([1-9]?[0-9]|1[01][0-9]|12[0-8])$"', 1],
  ['content="Visual Subnet Calculator - Split/Join"', 'content="Visual IPv6 Subnet Calculator - Split/Join"', 2],
  ['<tr id="row_10-0-0-0_16" aria-label="10.0.0.0/16">', '<tr aria-label="2001:db8::/48">', 1],
  ['Example: Source <code>10.0.0.0/16</code> → Mirror\n                              <code>10.100.0.0/16</code>', 'Example: Source <code>2001:db8::/48</code> → Mirror\n                              <code>2001:db8:1::/48</code>', 1],
  ['placeholder="e.g., 10.200.0.0"', 'placeholder="e.g., 2001:db8:1::"', 1],
];

function replaceExactly(text, [from, to, count]) {
  const found = text.split(from).length - 1;
  if (found !== count) throw new Error(`ipv6.html: expected ${count} of ${JSON.stringify(from)} in index.html, found ${found}`);
  return text.replaceAll(from, to);
}

function filesUnder(folder) {
  return readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter(entry => entry.isFile())
    .map(entry => relative(folder, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
for (const name of STATIC) cpSync(join(src, name), join(dist, name), { recursive: true });

// The compiler is installed next to whichever package.json the build was started from: the repository
// root locally, src/ on Cloudflare Pages.
const tsc = [process.cwd(), root, src].map(folder => join(folder, 'node_modules/typescript/bin/tsc')).find(existsSync);
if (!tsc) throw new Error('TypeScript is not installed. Run npm ci first.');
// tsconfig.json checks everything, including the compile-time tests in src/ts/tests, and writes nothing.
// tsconfig.build.json then writes the browser files.
for (const project of ['tsconfig.json', 'tsconfig.build.json']) {
  const compiled = spawnSync(process.execPath, [tsc, '-p', join(root, project)], { stdio: 'inherit' });
  if (compiled.status !== 0) process.exit(compiled.status ?? 1);
}

// The page loads main.js, which imports the rest. Naming every module up front lets the browser fetch
// them together instead of discovering them one import at a time.
const preloads = filesUnder(join(dist, 'js')).filter(file => file.endsWith('.js')).sort()
  .map(file => `<link rel="modulepreload" href="js/${file}" />`).join('\n    ');
const index = replaceExactly(readFileSync(join(src, 'index.html'), 'utf8'), ['<!-- build:modulepreload -->', preloads, 1]);

writeFileSync(join(dist, 'index.html'), index);
writeFileSync(join(dist, 'ipv6.html'), IPV6_CHANGES.reduce(replaceExactly, index));
