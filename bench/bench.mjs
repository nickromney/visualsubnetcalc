// Times the page's main actions in headless Chromium on large designs, and records what each action
// left on the page so that a later run can prove an optimisation changed nothing.
//
// Usage: node bench/bench.mjs [--leaves 1024] [--only name,name] [--json out.json]
//                             [--write-golden | --check] [--profile scenario]
//   --write-golden  saves each scenario's output to bench/.out/golden and its hash to bench/golden_checksums.txt
//   --check         compares each scenario's output with bench/golden_checksums.txt and exits 1 on a difference
//   --dist folder   serves that build instead of dist/ (to compare with an older one)
//   --profile name  writes bench/.out/<name>.cpuprofile for one scenario and prints its hottest functions
// Build first (npm run build): the benchmark serves dist/ on a free port of its own.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { serve } from '../scripts/serve.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'bench/.out');
const checksumFile = join(root, 'bench/golden_checksums.txt');

const { values: args } = parseArgs({
  options: {
    leaves: { type: 'string', default: '1024' },
    only: { type: 'string' },
    json: { type: 'string' },
    'write-golden': { type: 'boolean', default: false },
    check: { type: 'boolean', default: false },
    profile: { type: 'string' },
    dist: { type: 'string' },
    repeats: { type: 'string', default: '15' },
  },
});
const LEAVES = Number(args.leaves);
const REPEATS = Number(args.repeats);
const DEPTH = Math.log2(LEAVES);
if (!Number.isInteger(DEPTH)) throw new Error('--leaves must be a power of two');

const { ipv4 } = await import(pathToFileURL(join(root, 'dist/js/net/ipv4.js')).href);
const { ipv6 } = await import(pathToFileURL(join(root, 'dist/js/net/ipv6.js')).href);

// --- Designs -----------------------------------------------------------------------------------------

/** A base network split evenly `depth` times. Every third row has a note, fifth a colour, seventh a VLAN. */
function balancedDesign(family, base, depth, tag = 'net') {
  let leaf = 0;
  const build = (cidr, remaining) => {
    if (remaining === 0) {
      const node = {};
      if (leaf % 3 === 0) node._note = `${tag}-${leaf}`;
      if (leaf % 5 === 0) node._color = leaf % 2 === 0 ? '#8b3a3a' : '#1565c0';
      if (leaf % 7 === 0) node._vlan = String((leaf % 4094) + 1);
      leaf++;
      return node;
    }
    const [address, prefix] = cidr.split('/');
    const node = {};
    for (const half of family.split(address, Number(prefix))) node[half] = build(half, remaining - 1);
    return node;
  };
  return { config_version: '2', base_network: base, subnets: { [base]: build(base, depth) } };
}

/** The first half is split again and again, which makes the deepest table the page can draw. */
function combDesign(family, base, depth) {
  const build = (cidr, remaining) => {
    if (remaining === 0) return { _note: 'tip' };
    const [address, prefix] = cidr.split('/');
    const [lower, upper] = family.split(address, Number(prefix));
    return { [lower]: build(lower, remaining - 1), [upper]: { _note: `side-${remaining}` } };
  };
  return { config_version: '2', base_network: base, subnets: { [base]: build(base, depth) } };
}

const V4_BASE = '10.0.0.0/16';
const V6_BASE = '2001:db8::/48';
const designs = {
  v4Big: JSON.stringify(balancedDesign(ipv4, V4_BASE, DEPTH)),
  v4BigOther: JSON.stringify(balancedDesign(ipv4, V4_BASE, DEPTH, 'other')),
  v4Small: JSON.stringify(balancedDesign(ipv4, V4_BASE, 1)),
  v4Comb: JSON.stringify(combDesign(ipv4, V4_BASE, 16)),
  v6Big: JSON.stringify(balancedDesign(ipv6, V6_BASE, DEPTH)),
  v6Small: JSON.stringify(balancedDesign(ipv6, V6_BASE, 1)),
  v6Comb: JSON.stringify(combDesign(ipv6, V6_BASE, 80)),
};

/** A row in the middle of the big design, and the split subnet above it. */
function middleLeaf(family, base) {
  let cidr = base;
  for (let level = 0; level < DEPTH; level++) {
    const [address, prefix] = cidr.split('/');
    cidr = family.split(address, Number(prefix))[level === 0 ? 1 : 0];
  }
  return cidr;
}
const V4_LEAF = middleLeaf(ipv4, V4_BASE);
const V6_LEAF = middleLeaf(ipv6, V6_BASE);

const allocationRequests = Array.from({ length: 400 }, (_, index) => `team-${index} /${22 + (index % 7)}`).join('\n');

// --- What runs in the page ---------------------------------------------------------------------------

/** Installed before the page's own scripts. Each helper returns the milliseconds its action took, layout included. */
function installHelpers() {
  const layout = () => void document.getElementById('calc').offsetHeight;
  const timed = action => {
    const start = performance.now();
    action();
    layout();
    return performance.now() - start;
  };
  const $ = id => document.getElementById(id);
  /** How many rows come before a subnet's first row. */
  const rowsBefore = cidr => {
    const before = $('importExportArea').value;
    $('btn_import_export').click();
    const design = JSON.parse($('importExportArea').value);
    $('importExportArea').value = before;
    let count = 0;
    const walk = node => {
      for (const [key, child] of Object.entries(node)) {
        if (key.startsWith('_')) continue;
        if (key === cidr) return true;
        if (Object.keys(child).some(name => !name.startsWith('_'))) {
          if (walk(child)) return true;
        } else {
          count++;
        }
      }
      return false;
    };
    return walk(design.subnets) ? count : 0;
  };
  /**
   * A large table draws only the rows near the screen, so a row or cell that is not drawn is scrolled to first,
   * as a person would. The page draws the rows for a new scroll position at once when the window is resized.
   */
  const drawn = (selector, cidr) => {
    const found = document.querySelector(selector);
    if (found) return found;
    const body = $('calcbody');
    const pitch = body.querySelector('tr:not(.spacer)').getBoundingClientRect().height;
    window.scrollTo({
      top: window.scrollY + body.getBoundingClientRect().top + rowsBefore(cidr) * pitch - window.innerHeight / 2,
      behavior: 'instant',
    });
    window.dispatchEvent(new Event('resize'));
    return document.querySelector(selector);
  };
  const row = cidr => drawn(`#calcbody tr[aria-label="${cidr}"]`, cidr);
  const copied = [];
  window.__copied = copied;
  window.__bench = {
    timed,
    click: id => timed(() => $(id).click()),
    importDesign: json =>
      timed(() => {
        $('importExportArea').value = json;
        $('importBtn').click();
      }),
    split: cidr => {
      const tr = row(cidr);
      return timed(() => tr.querySelector('td.split').click());
    },
    join: cidr => {
      const cell = drawn(`#calcbody td.join[data-subnet="${cidr}"]`, cidr);
      return timed(() => cell.click());
    },
    note: (cidr, text) =>
      timed(() => {
        const input = (document.querySelector(`#calcbody tr[aria-label="${cidr}"]`) ?? row(cidr)).querySelector('td.note input');
        input.value = text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      }),
    vlan: (cidr, text) =>
      timed(() => {
        const input = (document.querySelector(`#calcbody tr[aria-label="${cidr}"]`) ?? row(cidr)).querySelector('td.row_vlan input');
        input.value = text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      }),
    paint: cidr => {
      const tr = row(cidr);
      return timed(() => tr.querySelector('.row_range').click());
    },
    popstate: state => timed(() => window.dispatchEvent(new PopStateEvent('popstate', { state }))),
    allocate: (network, size, requests) => {
      $('network').value = network;
      $('netsize').value = size;
      $('subnetRequests').value = requests;
      return timed(() => $('btn_auto_allocate').click());
    },
    /** Everything a person could see or export after an action. */
    capture: () => {
      const before = $('importExportArea').value;
      $('btn_import_export').click();
      const exported = $('importExportArea').value;
      $('importExportArea').value = before;
      // A large table draws only the rows near the screen, and all of them for printing
      window.dispatchEvent(new Event('beforeprint'));
      const table = `rows ${$('calcbody').children.length}\n${$('calcbody').innerHTML}`;
      window.dispatchEvent(new Event('afterprint'));
      const data = [
        `history ${JSON.stringify(history.state)}`,
        `export ${exported}`,
        `print ${document.body.getAttribute('data-print-title')}`,
        `form ${$('network').value}/${$('netsize').value}`,
        `heading ${$('useableHeader').innerHTML}`,
        `results ${$('allocation_results').innerHTML}`,
        `copied ${JSON.stringify(copied)}`,
      ].join('\n');
      return { data, table };
    },
  };
  // Copy goes to an array instead of the clipboard, so that the benchmark can read it back
  const clipboard = {
    // Each copy takes its place in the list when it starts, so that copies which overlap stay in click order
    write: async items => {
      const entry = [];
      copied.push(entry);
      for (const item of items) for (const type of item.types) entry.push(type, await (await item.getType(type)).text());
      entry.done = true;
    },
    writeText: async text => {
      copied.push(Object.assign(['text', text], { done: true }));
    },
  };
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
}

// --- Scenarios ---------------------------------------------------------------------------------------

/** Runs `step` REPEATS times in the page. `step` returns one time, or an object of named times. */
async function repeat(page, step, argument) {
  const samples = {};
  for (let index = 0; index < REPEATS; index++) {
    const result = await page.evaluate(step, argument);
    for (const [name, value] of Object.entries(typeof result === 'number' ? { '': result } : result)) {
      (samples[name] ??= []).push(value);
    }
  }
  return samples;
}

const load = (page, json) => page.evaluate(text => window.__bench.importDesign(text), json);

function familyScenarios(prefix, path, big, small, comb, leaf, mirrorable) {
  const [leafAddress, leafPrefix] = leaf.split('/');
  const family = prefix === 'v4' ? ipv4 : ipv6;
  const halves = family.split(leafAddress, Number(leafPrefix));
  const scenarios = [
    {
      name: `${prefix}-import-fresh`,
      run: page =>
        repeat(
          page,
          ([bigJson, smallJson]) => {
            window.__bench.importDesign(smallJson);
            return window.__bench.importDesign(bigJson);
          },
          [big, small],
        ),
    },
    {
      name: `${prefix}-import-same`,
      setup: page => load(page, big),
      run: page => repeat(page, json => window.__bench.importDesign(json), big),
    },
    {
      name: `${prefix}-split-join`,
      setup: page => load(page, big),
      run: page => repeat(page, cidr => ({ split: window.__bench.split(cidr), join: window.__bench.join(cidr) }), leaf),
    },
    {
      name: `${prefix}-split-deeper`,
      // Two levels below the rest of the table, so every row's spans change
      setup: page => load(page, big),
      run: page =>
        repeat(
          page,
          ([cidr, lower]) => {
            const first = window.__bench.split(cidr);
            const second = window.__bench.split(lower);
            const joined = window.__bench.join(cidr);
            return { split: first, deeper: second, join: joined };
          },
          [leaf, halves[0]],
        ),
    },
    {
      name: `${prefix}-note`,
      setup: page => load(page, big),
      run: async page => {
        let count = 0;
        const samples = [];
        for (let index = 0; index < REPEATS; index++) {
          samples.push(await page.evaluate(([cidr, text]) => window.__bench.note(cidr, text), [leaf, `edited ${count++}`]));
        }
        return { '': samples };
      },
    },
    {
      name: `${prefix}-vlan`,
      setup: async page => {
        await load(page, big);
        await page.evaluate(() => window.__bench.click('toggleColumns'));
      },
      run: async page => {
        const samples = [];
        for (let index = 0; index < REPEATS; index++) {
          samples.push(await page.evaluate(([cidr, text]) => window.__bench.vlan(cidr, text), [leaf, String(100 + index)]));
        }
        return { '': samples };
      },
    },
    {
      name: `${prefix}-paint`,
      setup: async page => {
        await load(page, big);
        await page.evaluate(() => {
          window.__bench.click('colors_word_open');
          window.__bench.click('palette_picker_3');
        });
      },
      run: async page => {
        const samples = [];
        for (let index = 0; index < REPEATS; index++) {
          // Alternate two swatches so that every click changes the design
          samples.push(
            await page.evaluate(
              ([cidr, swatch]) => {
                window.__bench.click(swatch);
                return window.__bench.paint(cidr);
              },
              [leaf, index % 2 === 0 ? 'palette_picker_4' : 'palette_picker_6'],
            ),
          );
        }
        return { '': samples };
      },
    },
    {
      name: `${prefix}-toggle-columns`,
      setup: page => load(page, big),
      run: page => repeat(page, () => window.__bench.click('toggleColumns')),
    },
    {
      name: `${prefix}-undo`,
      setup: async page => {
        await load(page, big);
        // An import is not a history step, so take both states from changes made in the table
        await page.evaluate(cidr => {
          window.__bench.split(cidr);
          window.__after = history.state;
          window.__bench.join(cidr);
          window.__before = history.state;
        }, leaf);
      },
      run: page =>
        repeat(page, () => ({ back: window.__bench.popstate(window.__before), forward: window.__bench.popstate(window.__after) })),
    },
    {
      name: `${prefix}-copy`,
      setup: page => load(page, big),
      run: async page => {
        const samples = await repeat(page, () => window.__bench.click('copyTable'));
        await page.waitForFunction(count => window.__copied.length >= count && window.__copied.every(entry => entry.done), REPEATS);
        return samples;
      },
    },
    {
      name: `${prefix}-reset-colours`,
      setup: page => load(page, big),
      run: page =>
        repeat(
          page,
          json => {
            window.__bench.importDesign(json);
            return window.__bench.click('reset_colors');
          },
          big,
        ),
    },
    {
      name: `${prefix}-comb`,
      run: page =>
        repeat(
          page,
          ([combJson, smallJson]) => {
            window.__bench.importDesign(smallJson);
            return window.__bench.importDesign(combJson);
          },
          [comb, small],
        ),
    },
    {
      name: `${prefix}-mirror`,
      setup: page => load(page, big),
      run: async page => {
        const samples = await repeat(page, () => {
          const open = window.__bench.click('generateMirror');
          const copy = window.__bench.click('copySourceAndMirror');
          const confirm = window.__bench.click('confirmMirror');
          return { open, copy, confirm };
        });
        await page.waitForFunction(count => window.__copied.length >= count && window.__copied.every(entry => entry.done), REPEATS);
        return samples;
      },
    },
  ];
  return scenarios.filter(scenario => mirrorable || !scenario.name.endsWith('-mirror')).map(scenario => ({ ...scenario, path }));
}

const scenarios = [
  ...familyScenarios('v4', '/', designs.v4Big, designs.v4Small, designs.v4Comb, V4_LEAF, true),
  {
    name: 'v4-mode-switch',
    path: '/',
    setup: page => load(page, designs.v4Big),
    run: page => repeat(page, () => ({ aws: window.__bench.click('dropdown_aws'), standard: window.__bench.click('dropdown_standard') })),
  },
  {
    name: 'v4-auto-allocate',
    path: '/',
    run: page => repeat(page, requests => window.__bench.allocate('10.0.0.0', '8', requests), allocationRequests),
  },
  {
    name: 'v4-analyze',
    path: '/',
    setup: page => load(page, designs.v4Big),
    run: page => repeat(page, () => window.__bench.click('btn_validate_alignment')),
  },
  ...familyScenarios('v6', '/ipv6', designs.v6Big, designs.v6Small, designs.v6Comb, V6_LEAF, true),
];

// --- Running -----------------------------------------------------------------------------------------

const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};
const p95 = values => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
};
const sha256 = text => createHash('sha256').update(text).digest('hex');

async function hottestFunctions(client, run) {
  await client.send('Profiler.enable');
  await client.send('Profiler.setSamplingInterval', { interval: 100 });
  await client.send('Profiler.start');
  await run();
  const { profile } = await client.send('Profiler.stop');
  const selfTime = new Map();
  const byId = new Map(profile.nodes.map(node => [node.id, node]));
  profile.samples.forEach((id, index) => {
    const node = byId.get(id);
    const frame = node.callFrame;
    const key = `${frame.functionName || '(anonymous)'} ${frame.url.split('/').pop()}:${frame.lineNumber + 1}`;
    selfTime.set(key, (selfTime.get(key) ?? 0) + (profile.timeDeltas[index] ?? 0));
  });
  const total = [...selfTime.values()].reduce((sum, value) => sum + value, 0);
  const top = [...selfTime]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 25)
    .map(([name, time]) => `${(time / 1000).toFixed(1).padStart(8)} ms ${((time / total) * 100).toFixed(1).padStart(5)}%  ${name}`);
  return { profile, top };
}

const server = await serve(args.dist ? resolve(args.dist) : join(root, 'dist'), { port: 0 });
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const only = args.only?.split(',');
const results = {};
const captures = {};
mkdirSync(join(out, 'golden'), { recursive: true });
mkdirSync(join(out, 'actual'), { recursive: true });

try {
  // Cold load: a new browser context each time, so nothing is cached
  if (!only || only.includes('load')) {
    for (const [name, path] of [
      ['v4-load', '/'],
      ['v6-load', '/ipv6'],
    ]) {
      const samples = { domContentLoaded: [], load: [], scriptMs: [] };
      for (let index = 0; index < REPEATS; index++) {
        const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
        const page = await context.newPage();
        await page.goto(origin + path, { waitUntil: 'load' });
        const timing = await page.evaluate(() => {
          const [navigation] = performance.getEntriesByType('navigation');
          return { domContentLoaded: navigation.domContentLoadedEventEnd, load: navigation.loadEventEnd || navigation.domComplete };
        });
        samples.domContentLoaded.push(timing.domContentLoaded);
        samples.load.push(timing.load);
        await context.close();
      }
      delete samples.scriptMs;
      results[name] = samples;
    }
  }

  for (const scenario of scenarios) {
    if (only && !only.includes(scenario.name)) continue;
    if (args.profile && args.profile !== scenario.name) continue;
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await context.addInitScript(installHelpers);
    const page = await context.newPage();
    page.on('pageerror', error => {
      console.error(`${scenario.name}: page error: ${error.message}`);
      process.exitCode = 1;
    });
    page.on('dialog', dialog => dialog.dismiss());
    await page.goto(origin + scenario.path, { waitUntil: 'load' });
    await scenario.setup?.(page);
    if (args.profile) {
      const client = await context.newCDPSession(page);
      const { profile, top } = await hottestFunctions(client, () => scenario.run(page));
      writeFileSync(join(out, `${scenario.name}.cpuprofile`), JSON.stringify(profile));
      console.log(`Self time in ${scenario.name} (${REPEATS} repeats):\n${top.join('\n')}`);
    } else {
      results[scenario.name] = await scenario.run(page);
    }
    // Two outputs for each scenario: what the design is (history, export, copied text) and how the table is drawn.
    // A change to how the table is drawn must leave the first alone.
    const { data, table } = await page.evaluate(() => window.__bench.capture());
    captures[scenario.name] = data;
    captures[`${scenario.name}.table`] = table;
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}

// --- Reporting ---------------------------------------------------------------------------------------

const summary = {};
for (const [name, samples] of Object.entries(results)) {
  for (const [part, values] of Object.entries(samples)) {
    summary[part === '' ? name : `${name}:${part}`] = { median: Number(median(values).toFixed(2)), p95: Number(p95(values).toFixed(2)) };
  }
}
if (!args.profile) {
  console.log(`${'scenario'.padEnd(34)} ${'median ms'.padStart(10)} ${'p95 ms'.padStart(10)}   (${LEAVES} rows, ${REPEATS} repeats)`);
  for (const [name, { median: mid, p95: high }] of Object.entries(summary)) {
    console.log(`${name.padEnd(34)} ${mid.toFixed(2).padStart(10)} ${high.toFixed(2).padStart(10)}`);
  }
}
if (args.json) writeFileSync(args.json, JSON.stringify({ leaves: LEAVES, repeats: REPEATS, summary }, null, 2));

const checksums = Object.entries(captures).map(([name, text]) => `${sha256(text)}  ${name}`);
if (args['write-golden']) {
  for (const [name, text] of Object.entries(captures)) writeFileSync(join(out, 'golden', `${name}.txt`), text);
  writeFileSync(checksumFile, `# leaves=${LEAVES} repeats=${REPEATS}\n${checksums.join('\n')}\n`);
  console.log(`Wrote ${checksums.length} golden outputs to bench/.out/golden and their hashes to bench/golden_checksums.txt`);
} else if (args.check) {
  if (!existsSync(checksumFile)) throw new Error('bench/golden_checksums.txt is missing. Run with --write-golden on the baseline first.');
  const [header, ...lines] = readFileSync(checksumFile, 'utf8').trim().split('\n');
  if (header !== `# leaves=${LEAVES} repeats=${REPEATS}`)
    throw new Error(`The golden outputs were written with "${header.slice(2)}". Run with the same --leaves and --repeats.`);
  const expected = new Map(lines.map(line => line.split('  ').reverse()));
  let different = 0;
  for (const [name, text] of Object.entries(captures)) {
    if (expected.get(name) === sha256(text)) continue;
    different++;
    writeFileSync(join(out, 'actual', `${name}.txt`), text);
    console.error(`DIFFERENT: ${name} (saved to bench/.out/actual/${name}.txt; compare with bench/.out/golden/${name}.txt)`);
  }
  console.log(
    different === 0
      ? `Golden check passed: ${Object.keys(captures).length} outputs identical`
      : `Golden check FAILED: ${different} outputs differ`,
  );
  if (different > 0) process.exitCode = 1;
}
