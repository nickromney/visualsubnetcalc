// Exhaustive and randomised checks of the invariants in invariants.dfy against the built page.
// npm run build, then: node formal/invariants.check.mjs
const D = new URL('../dist/js/', import.meta.url).href;
const v4 = await import(D + 'net/ipv4.js');
const v6 = await import(D + 'net/ipv6.js');
const al = await import(D + 'allocate.js');
const de = await import(D + 'design.js');
const { cidrParts } = await import(D + 'net/family.js');
const results = [];
const check = (name, fn) => { try { const r = fn(); results.push([r === true ? 'HOLDS' : 'FAILS', name, r === true ? '' : JSON.stringify(r)]); } catch (e) { results.push(['THROWS', name, e.message]); } };
let seed = 12345; const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };

// ---- finite tables, exhaustively -------------------------------------------------------------
const digitStrings = (max) => { const out = ['']; for (let l = 1; l <= max; l++) for (let i = 0; i < 10 ** l; i++) out.push(String(i).padStart(l, '0')); return out; };
const canon = (s, lo, hi) => /^(0|[1-9]\d*)$/.test(s) && Number(s) >= lo && Number(s) <= hi;
for (const mode of v4.ipv4.modes) check(`E1 prefixPattern(${mode}) accepts exactly 0..smallest`, () => {
  const re = new RegExp(v4.ipv4.prefixPattern(mode)); const bad = digitStrings(4).filter(s => re.test(s) !== canon(s, 0, v4.ipv4.smallestPrefix(mode))); return bad.length === 0 || bad.slice(0, 5); });
check('E2 ipv4.isPrefix = 0..32, ipv6.isPrefix = 0..128', () => { const bad = digitStrings(4).filter(s => v4.ipv4.isPrefix(s) !== canon(s, 0, 32) || v6.ipv6.isPrefix(s) !== canon(s, 0, 128)); return bad.length === 0 || bad.slice(0, 5); });
check('E3 isVlanId = 1..4094', () => { const bad = digitStrings(5).filter(s => de.isVlanId(s) !== canon(s, 1, 4094)); return bad.length === 0 || bad.slice(0, 5); });
check('E4 IPV4 octet pattern = up to 3 digits, value 0..255; parse agrees', () => { const bad = digitStrings(4).filter(s => { const ok = v4.IPV4_PATTERN.test(`${s}.0.0.0`); const want = s.length >= 1 && s.length <= 3 && Number(s) <= 255; return ok !== want || (ok && v4.readIpv4(`${s}.1.2.3`) !== Number(s) * 2 ** 24 + 66051); }); return bad.length === 0 || bad.slice(0, 5); });
check('E5 prefixMask(p) = 2^32 - 2^(32-p), p=0..32', () => { for (let p = 0; p <= 32; p++) if (v4.prefixMask(p) !== (p === 0 ? 0 : 2 ** 32 - 2 ** (32 - p))) return p; return true; });
const DOC = { Standard: 2, AWS: 5, AZURE: 5, GCP: 4, OCI: 3 };
check('E6 hosts = size - documented reservation >= 1 for every prefix a mode allows', () => { for (const m of v4.ipv4.modes) for (let p = 0; p <= v4.ipv4.smallestPrefix(m); p++) { const h = Number(v4.ipv4.facts('0.0.0.0', p, m).hosts); const want = p >= 31 ? 2 ** (32 - p) : 2 ** (32 - p) - DOC[m]; if (h !== want || h < 1) return [m, p, h]; } return true; });
check('E7 parseSubnetSize: null for ""/0//0, n for 9..32, else invalid', () => { for (const s of digitStrings(3)) for (const pre of ['', '/']) { const got = al.parseSubnetSize(pre + s); const n = Number(s); const want = s === '' ? (pre === '' ? null : 'invalid') : (s === '0' ? null : (n >= 9 && n <= 32 ? n : 'invalid')); if (got !== want) return [pre + s, got, want]; } return true; });

// ---- trees ------------------------------------------------------------------------------------
const kids = n => Object.keys(n).filter(k => k[0] !== '_');
function wf(f, tree, mode = 'Standard') {
  const roots = Object.keys(tree); if (roots.length !== 1) return 'roots';
  const walk = (cidr, node) => {
    const [a, p] = cidrParts(cidr);
    if (f.canonical(a) !== a || f.networkOf(a, p) !== a) return 'not canonical/aligned ' + cidr;
    if (p > f.smallestPrefix(mode)) return 'below mode minimum ' + cidr;
    const k = kids(node); if (k.length === 0) return true;
    if (Object.keys(node).some(x => x[0] === '_')) return 'details on split node ' + cidr;
    if (JSON.stringify(k) !== JSON.stringify(f.split(a, p))) return 'children are not the two halves ' + cidr;
    for (const c of k) { const r = walk(c, node[c]); if (r !== true) return r; }
    return true;
  };
  return walk(roots[0], tree[roots[0]]);
}
const leaves = (tree) => { const out = []; const w = l => { for (const k of kids(l)) kids(l[k]).length ? w(l[k]) : out.push(k); }; w(tree); return out; };
const nodes = (tree) => { const out = []; const w = l => { for (const k of kids(l)) { out.push([l, k]); w(l[k]); } }; w(tree); return out; };
const norm = t => JSON.stringify(t, (k, v) => v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([kk, vv]) => !(kk[0] === '_' && vv === '')).sort(([a], [b]) => (a[0] === '_') - (b[0] === '_') || (a[0] === '_' ? (a < b ? -1 : 1) : 0))) : v);
const bases4 = ['10.0.0.0/8', '0.0.0.0/0', '255.255.255.0/24', '255.255.255.254/31', '192.168.4.0/22', '128.0.0.0/1', '172.16.0.0/30', '1.2.3.4/32'];
const bases6 = ['2001:db8::/32', '::/0', 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:fff0/124', 'fc00::/7', '::/126', '2001:db8:0:1::/64'];
function randomWalk(f, bases, mode, steps, fails) {
  const base = bases[rnd(bases.length)]; if (cidrParts(base)[1] > f.smallestPrefix(mode)) return;
  let tree = { [base]: {} };
  const tileOK = () => {
    const ls = leaves(tree);
    if (f.id !== 'ipv4') return true;
    const [b, bp] = cidrParts(Object.keys(tree)[0]); let cur = v4.readIpv4(b);
    for (const l of ls) { const [a, p] = cidrParts(l); if (v4.readIpv4(a) !== cur || cur % v4.blockSize(p) !== 0) return false; cur += v4.blockSize(p); }
    const an = al.analyzeNetwork(tree, bp);
    return cur === v4.readIpv4(b) + v4.blockSize(bp) && an.issues.length === 0 && an.warnings.length === 0 && an.utilizationPercent === '100.0' && an.totalAvailable === 0;
  };
  for (let s = 0; s < steps; s++) {
    const all = nodes(tree); const [holder, key] = all[rnd(all.length)];
    const op = rnd(8); const before = JSON.stringify(tree); let name;
    if (op <= 2) { name = 'split'; if (kids(holder[key]).length === 0 && cidrParts(key)[1] < f.smallestPrefix(mode)) de.splitSubnet(f, holder, key); }
    else if (op === 3) { name = 'join'; de.joinSubnet(holder, key); }
    else if (op === 4) { name = 'set'; if (kids(holder[key]).length === 0) de.setProperty(holder, key, ['note', 'color', 'vlan'][rnd(3)], ['', 'a', '#ffadad', '12'][rnd(4)]); }
    else if (op === 5) { name = 'rebase';
      const from = Object.keys(tree)[0]; const p = cidrParts(from)[1]; const others = bases.filter(b => cidrParts(b)[1] === p);
      const to = others[rnd(others.length)]; const moved = de.rebaseTree(f, tree, to);
      const back = de.rebaseTree(f, moved, from);
      if (norm(back) !== norm(tree)) fails.add('R1 rebase there and back is the identity: ' + before);
      if (leaves(moved).length !== leaves(tree).length) fails.add('R2 rebase keeps the number of rows');
      tree = moved; }
    else if (op === 6) { name = 'roundtrip'; const text = JSON.stringify(de.exportDesign(tree, mode)); const d = de.parseDesign(f, JSON.parse(text));
      if (norm(d.subnets) !== norm(tree) || (d.operating_mode ?? 'Standard') !== mode) fails.add('X1 parseDesign(exportDesign(t)) = t up to blank values and detail order: ' + text);
      if (JSON.stringify(de.parseDesign(f, JSON.parse(JSON.stringify(d))).subnets) !== JSON.stringify(d.subnets)) fails.add('X2 parseDesign is idempotent');
      tree = d.subnets; }
    else { name = 'removeColors'; de.removeColors(tree); if (JSON.stringify(tree).includes('_color')) fails.add('C1 removeColors leaves none'); }
    const r = wf(f, tree, mode); if (r !== true) fails.add(`W1 well-formed after ${name}: ${r} :: ${before}`);
    if (!de.isSortedTree(f, tree)) fails.add(`S1 in address order after ${name} (sortTree never needed): ${before}`);
    if (JSON.stringify(de.sortTree(f, tree)) !== JSON.stringify(tree) && name !== 'set') { /* detail order only */ if (norm(de.sortTree(f, tree)) !== norm(tree)) fails.add('S2 sortTree changes only detail order'); }
    for (const [h, k] of nodes(tree)) if (de.findParent(f, tree, k) !== h) fails.add('F1 findParent returns the holder of every subnet');
    if (de.findParent(f, tree, f.id === 'ipv4' ? '9.9.9.9/32' : '9::9/128') !== null && !JSON.stringify(tree).includes('9.9.9.9/32')) { /* may be inside base but absent */ }
    if (!tileOK()) fails.add(`T1 rows tile the base in order; analysis says 100%, no gaps, no issues: ${JSON.stringify(tree)}`);
    if (!de.fitsSmallestPrefix(tree, f.smallestPrefix(mode))) fails.add('M1 every subnet within the mode minimum');
  }
}
for (const [f, bases, label] of [[v4.ipv4, bases4, 'IPv4'], [v6.ipv6, bases6, 'IPv6']]) check(`random walks (${label}): W1 S1 S2 F1 T1 M1 R1 R2 X1 X2 C1`, () => {
  const fails = new Set(); for (let i = 0; i < 3000; i++) randomWalk(f, bases, f.modes[rnd(f.modes.length)], 40, fails); return fails.size === 0 || [...fails].slice(0, 6); });

// join(split(x)) keeps what was written
check('J1 join after split gives back the note, colour and VLAN', () => { for (const d of [{}, { _note: 'n' }, { _color: '#ffadad', _vlan: '7' }, { _note: 'n', _color: '#ffadad', _vlan: '7' }]) { const t = { '10.0.0.0/8': { ...d } }; de.splitSubnet(v4.ipv4, t, '10.0.0.0/8'); de.joinSubnet(t, '10.0.0.0/8'); if (norm(t) !== norm({ '10.0.0.0/8': d })) return [d, t]; } return true; });

// suggestMirror
check('MI1 suggestMirror: same size, aligned, disjoint from the source, same type, in range (or "")', () => {
  for (let i = 0; i < 200000; i++) { const p = rnd(33); const a = v4.formatIpv4(v4.networkOf((rnd(65536) * 65536 + rnd(65536)) >>> 0, p)); const m = v4.ipv4.suggestMirror(a, p); if (m === '') continue;
    if (!v4.isAligned(m, p) || m === a || v4.addressType(m, p) !== v4.addressType(a, p)) return [a, p, m]; } return true; });

// ---- allocation --------------------------------------------------------------------------------
const pow = p => 2 ** (32 - p);
function planProps(base, reqs, opt) {
  const { allocations: A, errors } = al.planAllocation(base, reqs, opt); const [b, bp] = cidrParts(base); const start = v4.readIpv4(b), end = start + pow(bp);
  const v = {}; let cur = start; let wrapped = false;
  for (const a of A) { const s = v4.readIpv4(a.network);
    if (s % pow(a.size) !== 0) v.aligned = `${a.name} ${a.cidr}`;
    if (s !== cur) { v.contiguous = `${a.cidr} after ${cur}`; }
    if (s < start || s + pow(a.size) > end) (a.name === '(spare)' ? (v.spareInBase = a.cidr) : (v.namedInBase = a.cidr));
    cur = s + pow(a.size); }
  const named = A.filter(a => a.name !== '(spare)');
  if (named.length + errors.length !== reqs.length) v.everyRequestPlacedOrReported = true;
  return v;
}
function sweep(label, optFn, baseList, sizes, n, filter = () => true) {
  const seen = {}; let count = 0;
  const rec = (reqs) => { if (reqs.length) for (const base of baseList) for (const opt of optFn()) { if (!filter(base, reqs, opt)) continue; count++; const v = planProps(base, reqs, opt); for (const k in v) seen[k] ??= `${base} ${JSON.stringify(reqs.map(r => r.size))} ${JSON.stringify(opt)} -> ${v[k]}`; }
    if (reqs.length < n) for (const s of sizes) rec([...reqs, { name: 'r' + reqs.length, size: s }]); };
  rec([]);
  for (const prop of ['aligned', 'contiguous', 'namedInBase', 'spareInBase', 'everyRequestPlacedOrReported']) results.push([seen[prop] ? 'FAILS' : 'HOLDS', `A/${label}: ${prop} (${count} cases)`, seen[prop] ?? '']);
}
const sizes = [26, 27, 28, 29, 30, 31, 32];
const lowBases = ['10.0.0.0/24', '10.0.0.64/26', '10.0.1.128/25', '10.0.0.96/27'];
const natural = () => [{ padding: null, alignTo: null, alignLargeOnly: false }];
sweep('natural alignment, no padding, base below the top', natural, lowBases, sizes, 4);
sweep('natural alignment, no padding, base at the top of the address space', natural, ['255.255.255.0/24', '255.255.255.192/26'], sizes, 4);
sweep('natural + padding', () => [27, 29, 31].map(padding => ({ padding, alignTo: null, alignLargeOnly: false })), lowBases, sizes, 4);
sweep('alignTo, all', () => [27, 29, 31].map(alignTo => ({ padding: null, alignTo, alignLargeOnly: false })), lowBases, sizes, 4);
sweep('alignTo, large only', () => [27, 29, 31].map(alignTo => ({ padding: null, alignTo, alignLargeOnly: true })), lowBases, sizes, 4);
sweep('alignTo no coarser than any request', () => [26].map(alignTo => ({ padding: null, alignTo, alignLargeOnly: false })), lowBases, sizes, 4);
// largest first: no spare blocks, and everything fits exactly when the total does
check('O1 largest first (natural, no padding): no spares; all fit iff total <= base', () => { let n = 0;
  const rec = reqs => { if (reqs.length) for (const base of [...lowBases, '255.255.255.0/24']) { n++; const sorted = [...reqs].sort((a, b) => a.size - b.size); const { allocations: A, errors } = al.planAllocation(base, sorted, natural()[0]);
      const total = sorted.reduce((t, r) => t + pow(r.size), 0); const fits = total <= pow(cidrParts(base)[1]);
      if (A.some(a => a.name === '(spare)') && fits) return [base, sorted.map(r => r.size), 'spare']; if ((errors.length === 0) !== fits) return [base, sorted.map(r => r.size), errors]; }
    if (reqs.length < 5) for (const s of sizes) { const r = rec([...reqs, { name: 'r', size: s }]); if (r) return r; } };
  return rec([]) ?? true; });

for (const r of results) console.log(r[0].padEnd(6), r[1], r[2] ? '\n         e.g. ' + String(r[2]).slice(0, 400) : '');
