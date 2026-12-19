// Builds the site: copies the static files from src/ to dist/, compiles src/ts to dist/js, and writes
// ipv6.html, which is index.html with the address family and its defaults changed.
// Usage: node scripts/build.mjs
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const dist = join(root, 'dist');
const STATIC = ['css', 'icon', 'favicon.ico', 'robots.txt', 'sitemap.xml', 'ads.txt', '_headers'];

const IPV4_PATTERN =
  'pattern="^(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)"';

// What ipv6.html changes in index.html: [text to find, replacement, how many times it must appear].
// The build stops if a count is wrong, so an edit to one of these lines cannot be missed. Text that is not
// listed here is the same on both pages; blocks with class "ipv4-only" are hidden on the IPv6 page.
const IPV6_CHANGES = [
  ['<html lang="en" data-bs-theme="dark">', '<html lang="en" data-bs-theme="dark" data-family="ipv6">', 1],
  ['<title>Visual Subnet Calculator - Fork</title>', '<title>Visual Subnet Calculator - Fork (IPv6)</title>', 1],
  ['content="https://visualsubnetcalculator.pages.dev/"', 'content="https://visualsubnetcalculator.pages.dev/ipv6"', 2],
  [
    '<a href="/" class="text-decoration-none text-reset"\n            >Visual Subnet Calculator - Fork</a',
    '<a href="/ipv6" class="text-decoration-none text-reset"\n            >Visual Subnet Calculator - Fork</a',
    1,
  ],
  ['<a href="/" aria-current="page">IPv4</a>', '<a href="/">IPv4</a>', 1],
  ['<a href="/ipv6">IPv6</a>', '<a href="/ipv6" aria-current="page">IPv6</a>', 1],
  ['value="10.0.0.0"', 'value="2001:db8::"', 1],
  ['value="16"', 'value="48"', 1],
  // The page checks addresses itself. No pattern attribute can describe every way to write an IPv6 address.
  [IPV4_PATTERN, 'spellcheck="false"', 2],
  ['pattern="^([0-9]|[12][0-9]|3[0-2])$"', 'pattern="^([1-9]?[0-9]|1[01][0-9]|12[0-8])$"', 1],
  ['<tr id="row_10-0-0-0_16" aria-label="10.0.0.0/16">', '<tr aria-label="2001:db8::/48">', 1],
  [
    'Example: Source <code>10.0.0.0/16</code> → Mirror\n                              <code>10.100.0.0/16</code>',
    'Example: Source <code>2001:db8::/48</code> → Mirror\n                              <code>2001:db8:1::/48</code>',
    1,
  ],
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

// _headers lets browsers keep scripts and styles for a year without asking again, so every address of one
// carries a version: a hash of all of them. A change to any of them changes every address, and the pages,
// which browsers do ask for again, name the new ones.
const scripts = filesUnder(join(dist, 'js'))
  .filter(file => file.endsWith('.js'))
  .sort();
const styles = filesUnder(join(dist, 'css')).sort();
const hash = createHash('sha256');
for (const file of [...scripts.map(name => `js/${name}`), ...styles.map(name => `css/${name}`)]) {
  hash
    .update(file)
    .update('\0')
    .update(readFileSync(join(dist, file)))
    .update('\0');
}
const version = `?v=${hash.digest('hex').slice(0, 12)}`;

for (const file of scripts) {
  const path = join(dist, 'js', file);
  const text = readFileSync(path, 'utf8').replace(/^(import [^'"\n]*'\.{1,2}\/[^'"\n]+\.js)(';)$/gm, `$1${version}$2`);
  // An import written another way would be fetched without its version, and so kept past the next build
  if (/\.js['"]/.test(text)) throw new Error(`${file}: an import of a .js file was not given a version`);
  writeFileSync(path, text);
}

// The page loads main.js, which imports the rest. Naming every module up front lets the browser fetch
// them together instead of discovering them one import at a time. The import map gives a module one address
// however it is asked for, so that import('/js/state.js') in a test or the console gets the page's copy.
const importMap = JSON.stringify({ imports: Object.fromEntries(scripts.map(file => [`/js/${file}`, `/js/${file}${version}`])) });
const preloads = [
  `<script type="importmap">${importMap}</script>`,
  // cidr.js belongs to the CIDR page alone
  ...scripts.filter(file => file !== 'cidr.js').map(file => `<link rel="modulepreload" href="js/${file}${version}" />`),
].join('\n    ');
const versioned = text =>
  [
    ['href="css/base.css"', `href="css/base.css${version}"`, 1],
    ['href="css/main.css"', `href="css/main.css${version}"`, 1],
  ].reduce(replaceExactly, text);
const index = [
  ['<!-- build:modulepreload -->', preloads, 1],
  ['<script type="module" src="js/main.js"></script>', `<script type="module" src="js/main.js${version}"></script>`, 1],
].reduce(replaceExactly, versioned(readFileSync(join(src, 'index.html'), 'utf8')));

writeFileSync(join(dist, '404.html'), versioned(readFileSync(join(src, '404.html'), 'utf8')));
// cidr.html is a page of its own with one script, which imports only the IPv4 arithmetic
writeFileSync(
  join(dist, 'cidr.html'),
  replaceExactly(versioned(readFileSync(join(src, 'cidr.html'), 'utf8')), [
    '<script type="module" src="js/cidr.js"></script>',
    `<script type="module" src="js/cidr.js${version}"></script>`,
    1,
  ]),
);
writeFileSync(join(dist, 'index.html'), index);
writeFileSync(join(dist, 'ipv6.html'), IPV6_CHANGES.reduce(replaceExactly, index));
