// Takes screenshots of the page in Chromium and Firefox, light and dark, and compares them pixel for pixel
// with reference screenshots, to prove that a CSS or markup change drew exactly the same page.
//
// Usage: node bench/pixels.mjs --write [--dist folder]   saves reference screenshots of that build
//        node bench/pixels.mjs --check [--dist folder]   compares that build with the references
//        options: --browsers chromium,firefox  --themes light,dark  --only shot,shot
//   --dist     the build to serve (default dist/). Write the references from the build you trust.
//   --check    exits 1 if any screenshot differs by even one pixel, and names each one that does; the
//              screenshots that differ are saved to bench/.out/pixels-actual/ to look at.
// References go to bench/.out/pixels/<browser>-<theme>-<shot>.png. Build first (npm run build).
// Run --check twice on the same build if in doubt: the shots are meant to be the same every time.
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { inflateSync } from 'node:zlib';
import { chromium, firefox } from '@playwright/test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const referenceDir = join(root, 'bench/.out/pixels');
const actualDir = join(root, 'bench/.out/pixels-actual');

const { values: args } = parseArgs({
  options: {
    write: { type: 'boolean', default: false },
    check: { type: 'boolean', default: false },
    dist: { type: 'string' },
    browsers: { type: 'string', default: 'chromium,firefox' },
    themes: { type: 'string', default: 'light,dark' },
    only: { type: 'string' },
  },
});
if (args.write === args.check) {
  console.error('Give one of --write or --check');
  process.exit(2);
}

// --- Designs, written here so that they do not depend on the build being tested ----------------------

/** A small random number generator with a fixed seed, so that the ragged design is the same every run. */
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const v4 = {
  split(cidr) {
    const [address, prefix] = cidr.split('/');
    const number = address.split('.').reduce((total, part) => total * 256 + Number(part), 0);
    const text = value => [24, 16, 8, 0].map(shift => Math.floor(value / 2 ** shift) % 256).join('.');
    const next = Number(prefix) + 1;
    return [`${text(number)}/${next}`, `${text(number + 2 ** (32 - next))}/${next}`];
  },
};

const v6 = {
  split(cidr) {
    const [address, prefix] = cidr.split('/');
    const [head, tail = ''] = address.split('::');
    const headParts = head ? head.split(':') : [];
    const tailParts = tail ? tail.split(':') : [];
    const parts = [...headParts, ...Array(8 - headParts.length - tailParts.length).fill('0'), ...tailParts];
    const number = parts.reduce((total, part) => (total << 16n) + BigInt(parseInt(part, 16)), 0n);
    const text = value => {
      const groups = Array.from({ length: 8 }, (_, index) => ((value >> BigInt(112 - 16 * index)) & 0xffffn).toString(16));
      // The longest run of zero groups becomes ::, as the page writes it
      let best = [-1, 0];
      for (let start = 0; start < 8; start++) {
        let end = start;
        while (end < 8 && groups[end] === '0') end++;
        if (end - start > best[1] && end - start > 1) best = [start, end - start];
      }
      if (best[0] < 0) return groups.join(':');
      return `${groups.slice(0, best[0]).join(':')}::${groups.slice(best[0] + best[1]).join(':')}`;
    };
    const next = Number(prefix) + 1;
    return [`${text(number)}/${next}`, `${text(number + (1n << BigInt(128 - next)))}/${next}`];
  },
};

/** Splits at random, deeper on the left, with notes, colours and VLAN IDs on some rows. */
function raggedDesign(family, base, leaves, maxPrefix) {
  const random = seeded(7);
  const colours = ['#ffadad', '#caffbf', '#a0c4ff', '#8b3a3a', '#1565c0'];
  const tree = { [base]: {} };
  const open = [[tree, base]];
  let count = 1;
  while (count < leaves && open.length > 0) {
    const pick = Math.floor(random() ** 2 * open.length);
    const [parent, cidr] = open.splice(pick, 1)[0];
    if (Number(cidr.split('/')[1]) >= maxPrefix) continue;
    const node = {};
    for (const half of family.split(cidr)) {
      node[half] = {};
      open.push([node, half]);
    }
    parent[cidr] = node;
    count++;
  }
  let index = 0;
  const decorate = node => {
    for (const child of Object.values(node)) {
      if (Object.keys(child).length > 0) {
        decorate(child);
        continue;
      }
      if (index % 3 === 0) child._note = `note ${index} ${'x'.repeat(index % 11)}`;
      if (index % 4 === 1) child._color = colours[index % colours.length];
      if (index % 5 === 2) child._vlan = String(100 + index);
      index++;
    }
  };
  decorate(tree);
  return { config_version: '2', base_network: base, subnets: tree };
}

/** A base network split evenly, every row in one of the palette colours (both themes' palettes). */
function evenDesign(family, base, depth, coloured) {
  const palette = [
    '#ffadad',
    '#ffd6a5',
    '#fdffb6',
    '#caffbf',
    '#9bf6ff',
    '#a0c4ff',
    '#bdb2ff',
    '#ffc6ff',
    '#e6e6e6',
    '#ffffff',
    '#8b3a3a',
    '#8b5a2b',
    '#8b7500',
    '#2e7d32',
    '#006064',
    '#1565c0',
    '#6a1b9a',
    '#880e4f',
    '#424242',
    '#616161',
  ];
  let leaf = 0;
  const build = (cidr, remaining) => {
    if (remaining === 0) {
      const node = {};
      if (leaf % 3 === 0) node._note = `row ${leaf}`;
      if (coloured) node._color = palette[leaf % palette.length];
      leaf++;
      return node;
    }
    const node = {};
    for (const half of family.split(cidr)) node[half] = build(half, remaining - 1);
    return node;
  };
  return { config_version: '2', base_network: base, subnets: { [base]: build(base, depth) } };
}

const designs = {
  ragged: JSON.stringify(raggedDesign(v4, '10.0.0.0/16', 60, 30)),
  rows256: JSON.stringify(evenDesign(v4, '172.16.0.0/16', 8, false)),
  coloured: JSON.stringify(evenDesign(v4, '192.168.0.0/16', 6, true)),
  ipv6: JSON.stringify(raggedDesign(v6, '2001:db8::/48', 40, 80)),
};

// --- Shots ---------------------------------------------------------------------------------------

const WIDE = { width: 1920, height: 1080 };

/** Each shot loads a page, does something, and takes a full-page screenshot unless it says otherwise. */
const shots = [
  { name: 'default' },
  { name: 'ragged', design: 'ragged' },
  { name: 'rows256-top', design: 'rows256', scroll: 0 },
  { name: 'rows256-middle', design: 'rows256', scroll: 0.5 },
  { name: 'rows256-bottom', design: 'rows256', scroll: 1 },
  { name: 'columns', design: 'ragged', clicks: ['toggleColumns'] },
  { name: 'aws', design: 'ragged', clicks: ['dropdown_aws'] },
  { name: 'coloured', design: 'coloured' },
  { name: 'no-split-join', design: 'ragged', clicks: ['toggleSplitJoin'] },
  { name: 'narrow', design: 'ragged', viewport: { width: 900, height: 1000 } },
  { name: 'very-wide', design: 'ragged', viewport: { width: 2560, height: 1440 } },
  { name: 'ipv6', path: '/ipv6', design: 'ipv6' },
  { name: 'ipv6-columns', path: '/ipv6', design: 'ipv6', clicks: ['toggleColumns'] },
  { name: 'print', design: 'ragged', print: true },
];

const settle = page =>
  page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  });

// The page prints its own address, so it is served at the same one every run, from inside the browser
const ORIGIN = 'http://pixels.localhost';
const TYPES = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
};

async function serveFrom(context, folder) {
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) return route.abort();
    let path = decodeURIComponent(url.pathname);
    if (path.endsWith('/')) path += 'index.html';
    if (!extname(path)) path += '.html';
    const file = resolve(folder, `.${path}`);
    if (!file.startsWith(folder + sep) || !existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, contentType: TYPES[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) });
  });
}

async function takeShot(browser, theme, shot, folder) {
  const context = await browser.newContext({ viewport: shot.viewport ?? WIDE, deviceScaleFactor: 1 });
  await serveFrom(context, folder);
  await context.addInitScript(value => localStorage.setItem('theme', value), theme);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.dismiss());
  await page.goto(ORIGIN + (shot.path ?? '/'), { waitUntil: 'load' });
  await settle(page);
  if (shot.design) {
    await page.evaluate(json => {
      document.getElementById('importExportArea').value = json;
      document.getElementById('importBtn').click();
    }, designs[shot.design]);
  }
  // Clicks go through the DOM, not the mouse, so that nothing is left hovered
  for (const id of shot.clicks ?? []) await page.evaluate(target => document.getElementById(target).click(), id);
  await page.evaluate(() => {
    document.activeElement?.blur?.();
    for (const tip of document.querySelectorAll('.tooltip')) tip.remove();
  });
  if (shot.print) await page.emulateMedia({ media: 'print' });
  await settle(page);
  let image;
  if (shot.scroll === undefined) {
    image = await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
  } else {
    // Instant, because the page asks for smooth scrolling
    await page.evaluate(
      fraction =>
        window.scrollTo({
          top: Math.round((document.documentElement.scrollHeight - window.innerHeight) * fraction),
          behavior: 'instant',
        }),
      shot.scroll,
    );
    await settle(page);
    image = await page.screenshot({ animations: 'disabled', caret: 'hide' });
  }
  await context.close();
  if (errors.length > 0) throw new Error(`${shot.name}: page error: ${errors.join('; ')}`);
  return image;
}

// --- Comparing PNGs ------------------------------------------------------------------------------

/** Decodes the 8-bit, non-interlaced RGB or RGBA PNGs that the browsers write. */
function decodePng(buffer) {
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const data = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('latin1', offset + 4, offset + 8);
    const body = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const [depth, colourType, , , interlace] = body.subarray(8);
      channels = { 2: 3, 6: 4 }[colourType];
      if (depth !== 8 || !channels || interlace !== 0)
        throw new Error(`Unsupported PNG (depth ${depth}, colour type ${colourType}, interlace ${interlace})`);
    } else if (type === 'IDAT') {
      data.push(body);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? pixels[y * stride + x - channels] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const upLeft = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels] : 0;
      let value = line[x];
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += (left + up) >> 1;
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const [a, b, c] = [Math.abs(estimate - left), Math.abs(estimate - up), Math.abs(estimate - upLeft)];
        value += a <= b && a <= c ? left : b <= c ? up : upLeft;
      }
      pixels[y * stride + x] = value & 0xff;
    }
  }
  // Always RGBA, so that an RGB and an RGBA file of the same picture compare equal
  if (channels === 4) return { width, height, pixels };
  const rgba = Buffer.alloc(width * height * 4, 255);
  for (let index = 0; index < width * height; index++) pixels.copy(rgba, index * 4, index * 3, index * 3 + 3);
  return { width, height, pixels: rgba };
}

/** Empty if the two pictures are the same, otherwise how they differ. */
function difference(expectedPng, actualPng) {
  if (expectedPng.equals(actualPng)) return '';
  const expected = decodePng(expectedPng);
  const actual = decodePng(actualPng);
  if (expected.width !== actual.width || expected.height !== actual.height) {
    return `size ${actual.width}x${actual.height}, expected ${expected.width}x${expected.height}`;
  }
  let count = 0;
  let first = null;
  for (let index = 0; index < expected.pixels.length; index += 4) {
    if (expected.pixels.readUInt32BE(index) !== actual.pixels.readUInt32BE(index)) {
      count++;
      first ??= index / 4;
    }
  }
  if (count === 0) return '';
  return `${count} pixels differ, the first at x=${first % expected.width} y=${Math.floor(first / expected.width)}`;
}

// --- Running -------------------------------------------------------------------------------------

const engines = { chromium, firefox };
const only = args.only?.split(',');
const folder = args.dist ? resolve(args.dist) : join(root, 'dist');
mkdirSync(referenceDir, { recursive: true });
if (args.check) {
  rmSync(actualDir, { recursive: true, force: true });
  mkdirSync(actualDir, { recursive: true });
}

let compared = 0;
const failures = [];
for (const browserName of args.browsers.split(',')) {
  const browser = await engines[browserName].launch();
  try {
    for (const theme of args.themes.split(',')) {
      for (const shot of shots) {
        if (only && !only.includes(shot.name)) continue;
        const file = `${browserName}-${theme}-${shot.name}.png`;
        const image = await takeShot(browser, theme, shot, folder);
        if (args.write) {
          writeFileSync(join(referenceDir, file), image);
          continue;
        }
        if (!existsSync(join(referenceDir, file))) {
          failures.push(`${file}: no reference (run with --write first)`);
          continue;
        }
        compared++;
        const result = difference(readFileSync(join(referenceDir, file)), image);
        if (result) {
          failures.push(`${file}: ${result}`);
          writeFileSync(join(actualDir, file), image);
        }
      }
    }
  } finally {
    await browser.close();
  }
}

if (args.write) {
  console.log(`Wrote reference screenshots to ${referenceDir}`);
} else {
  for (const failure of failures) console.error(`DIFFERENT: ${failure}`);
  console.log(
    failures.length === 0
      ? `Pixel check passed: ${compared} screenshots identical`
      : `Pixel check FAILED: ${failures.length} screenshots differ (saved to bench/.out/pixels-actual)`,
  );
  if (failures.length > 0) process.exitCode = 1;
}
