// Times the calculation modules in Node, without a browser, and hashes their results so that a later
// run can prove an optimisation changed nothing.
//
// Usage: node bench/micro.mjs [--write-golden | --check] [--json out.json]
// Build first (npm run build): this imports the compiled modules from dist/js.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const checksumFile = join(root, 'bench/golden_micro_checksums.txt');
const load = file => import(pathToFileURL(join(root, 'dist/js', file)).href);
const { ipv4 } = await load('net/ipv4.js');
const { ipv6 } = await load('net/ipv6.js');
const design = await load('design.js');
const allocate = await load('allocate.js');

const { values: args } = parseArgs({
  options: { 'write-golden': { type: 'boolean', default: false }, check: { type: 'boolean', default: false }, json: { type: 'string' } },
});

function balanced(family, base, depth) {
  let leaf = 0;
  const build = (cidr, remaining) => {
    if (remaining === 0) {
      const node = {};
      if (leaf % 3 === 0) node._note = `net-${leaf}`;
      if (leaf % 5 === 0) node._color = '#8b3a3a';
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

function leafKeys(tree, found = []) {
  for (const key of design.childKeys(tree)) {
    if (design.hasChildren(tree[key])) leafKeys(tree[key], found);
    else found.push(key);
  }
  return found;
}

/** The keys of every object reversed, to give sortTree() real work. */
function reversed(node) {
  const copy = {};
  for (const key of Object.keys(node).reverse()) copy[key] = typeof node[key] === 'object' ? reversed(node[key]) : node[key];
  return copy;
}

const cases = [];
for (const [name, family, base, mirror] of [
  ['v4', ipv4, '10.0.0.0/16', '10.100.0.0/16'],
  ['v6', ipv6, '2001:db8::/48', '2001:db8:1::/48'],
]) {
  const big = balanced(family, base, 12);
  const text = JSON.stringify(big);
  const tree = big.subnets;
  const leaves = leafKeys(tree);
  const upsideDown = { ...big, subnets: reversed(tree) };
  const mode = 'Standard';
  cases.push(
    [`${name} parseDesign (4096 rows)`, 20, () => design.parseDesign(family, JSON.parse(text))],
    [`${name} parseDesign unsorted`, 20, () => design.parseDesign(family, upsideDown)],
    [`${name} isSortedTree`, 50, () => design.isSortedTree(family, tree)],
    [`${name} sortTree`, 20, () => design.sortTree(family, tree)],
    [`${name} findParent x4096`, 20, () => leaves.map(leaf => Object.keys(design.findParent(family, tree, leaf)).length)],
    [
      `${name} facts x4096`,
      50,
      () =>
        leaves.map(leaf => {
          const [address, prefix] = leaf.split('/');
          return family.facts(address, Number(prefix), mode);
        }),
    ],
    [`${name} rebaseTree`, 20, () => design.rebaseTree(family, tree, mirror)],
    [
      `${name} split+join x4096`,
      20,
      () => {
        const copy = structuredClone(tree);
        for (const leaf of leaves) design.splitSubnet(family, design.findParent(family, copy, leaf), leaf);
        for (const leaf of leaves) design.joinSubnet(design.findParent(family, copy, leaf), leaf);
        return copy;
      },
    ],
    [`${name} fitsSmallestPrefix`, 50, () => design.fitsSmallestPrefix(tree, 29)],
    [
      `${name} removeColors`,
      20,
      () => {
        const copy = structuredClone(tree);
        design.removeColors(copy);
        return copy;
      },
    ],
    [
      `${name} suggestMirror`,
      50,
      () =>
        leaves.slice(0, 256).map(leaf => {
          const [address, prefix] = leaf.split('/');
          return family.suggestMirror(address, Number(prefix));
        }),
    ],
  );
  if (name === 'v4') {
    const requests = Array.from({ length: 2000 }, (_, index) => `team-${index} /${22 + (index % 9)}`).join('\n');
    cases.push(
      ['v4 parseSubnetRequests x2000', 50, () => allocate.parseSubnetRequests(requests, 'optimal')],
      [
        'v4 planAllocation x2000',
        20,
        () => {
          const parsed = allocate.parseSubnetRequests(requests, 'preserve');
          return allocate.planAllocation('10.0.0.0/8', parsed.requests, { padding: 26, alignTo: 24, alignLargeOnly: true });
        },
      ],
      ['v4 analyzeNetwork', 50, () => allocate.analyzeNetwork(tree, 16)],
    );
  }
}

const sha256 = text => createHash('sha256').update(text).digest('hex');
const summary = {};
const checksums = [];
console.log(`${'case'.padEnd(34)} ${'median ms'.padStart(10)} ${'min ms'.padStart(10)}`);
for (const [name, repeats, run] of cases) {
  let result;
  for (let warm = 0; warm < 5; warm++) result = run();
  const times = [];
  for (let index = 0; index < repeats; index++) {
    const start = performance.now();
    result = run();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  const mid = times[Math.floor(times.length / 2)];
  summary[name] = { median: Number(mid.toFixed(3)), min: Number(times[0].toFixed(3)) };
  // Key order is part of the result: the table is drawn in the order the keys are stored
  checksums.push(`${sha256(JSON.stringify(result))}  ${name}`);
  console.log(`${name.padEnd(34)} ${mid.toFixed(3).padStart(10)} ${times[0].toFixed(3).padStart(10)}`);
}
if (args.json) writeFileSync(args.json, JSON.stringify({ summary }, null, 2));

if (args['write-golden']) {
  writeFileSync(checksumFile, `${checksums.join('\n')}\n`);
  console.log(`Wrote ${checksums.length} hashes to bench/golden_micro_checksums.txt`);
} else if (args.check) {
  if (!existsSync(checksumFile))
    throw new Error('bench/golden_micro_checksums.txt is missing. Run with --write-golden on the baseline first.');
  const expected = new Set(readFileSync(checksumFile, 'utf8').trim().split('\n'));
  const different = checksums.filter(line => !expected.has(line));
  for (const line of different) console.error(`DIFFERENT: ${line.slice(66)}`);
  console.log(
    different.length === 0
      ? `Golden check passed: ${checksums.length} results identical`
      : `Golden check FAILED: ${different.length} results differ`,
  );
  if (different.length > 0) process.exitCode = 1;
}
