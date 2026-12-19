// Differential test: drives two builds of the page through the same random sequence of user actions and
// compares everything a person could see or export after every step.
//
// Usage: node bench/difftest.mjs --base <dist folder> [--steps 120] [--seeds 4]
// The build under test is dist/. Exits 1 on the first difference and prints the seed, the step and the action.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { serve } from '../scripts/serve.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values: args } = parseArgs({ options: { base: { type: 'string' }, steps: { type: 'string', default: '120' }, seeds: { type: 'string', default: '4' } } });
if (!args.base) throw new Error('--base <dist folder> is required');

function random(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function installHelpers() {
    const $ = id => document.getElementById(id);
    const copied = [];
    window.__copied = copied;
    Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
            write: async items => {
                const entry = [];
                copied.push(entry);
                for (const item of items) for (const type of item.types) entry.push(type, await (await item.getType(type)).text());
            },
            writeText: async text => { copied.push(['text', text]); },
        },
    });
    window.__alerts = [];
    window.alert = message => { window.__alerts.push(String(message)); };
    window.__capture = () => {
        const before = $('importExportArea').value;
        $('btn_import_export').click();
        const exported = $('importExportArea').value;
        $('importExportArea').value = before;
        return [
            `rows ${$('calcbody').children.length}`,
            `history ${JSON.stringify(history.state)}`,
            `export ${exported}`,
            `print ${document.body.getAttribute('data-print-title')} ${document.body.getAttribute('data-print-url')}`,
            `form ${$('network').value}/${$('netsize').value} ${$('subnetRequests')?.value ?? ''}`,
            `heading ${$('useableHeader').innerHTML}`,
            `results ${$('allocation_results')?.innerHTML ?? ''}`,
            `copied ${JSON.stringify(copied)}`,
            `alerts ${JSON.stringify(window.__alerts)}`,
            `warning ${document.querySelector('#warning, .alert')?.outerHTML ?? ''}`,
            `body ${document.body.className} ${document.getElementById('colour_hint')?.textContent ?? ''}`,
            `head ${[...document.querySelectorAll('#calc thead th')].map(th => th.outerHTML).join('')}`,
            `footer ${document.querySelector('.print-footer')?.textContent ?? ''}`,
            $('calcbody').innerHTML,
        ].join('\n');
    };
}

const V4 = '10.0.0.0/16';
const V6 = '2001:db8::/48';
const NOTES = ['web', 'db tier', 'a<b>&"c', '', 'x'.repeat(30), 'ünï'];
const COLOURS = ['#ffadad', '#8b3a3a', '#1565c0', 'not-a-colour', '#ABCDEF'];

/** One action, as a function the page runs. `r` holds the numbers chosen up front, so both pages get the same ones. */
const ACTIONS = {
    split: ({ pick }) => { const cells = [...document.querySelectorAll('#calcbody td.split')]; cells[Math.floor(pick * cells.length)]?.click(); },
    splitMany: ({ pick }) => { const cells = [...document.querySelectorAll('#calcbody td.split')]; for (let n = 0; n < 4; n++) cells[Math.floor(((pick * 7 + n * 0.23) % 1) * cells.length)]?.click(); },
    join: ({ pick }) => { const cells = [...document.querySelectorAll('#calcbody td.join')]; cells[Math.floor(pick * cells.length)]?.click(); },
    note: ({ pick, text }) => {
        const inputs = [...document.querySelectorAll('#calcbody td.note input')];
        const input = inputs[Math.floor(pick * inputs.length)];
        if (!input) return;
        input.value = text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    },
    vlan: ({ pick, vlan }) => {
        const inputs = [...document.querySelectorAll('#calcbody td.row_vlan input')];
        const input = inputs[Math.floor(pick * inputs.length)];
        if (!input) return;
        input.value = vlan;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    },
    paint: ({ pick, colour }) => {
        const rows = [...document.querySelectorAll('#calcbody tr')];
        const row = rows[Math.floor(pick * rows.length)];
        const swatch = [...document.querySelectorAll('[id^="palette_picker_"]')][colour % 10];
        document.getElementById('colors_word_open')?.click();
        swatch?.click();
        row?.querySelector('.row_range')?.click();
        document.getElementById('colors_word_close')?.click();
    },
    typeColour: ({ pick, colourText }) => {
        // Colours arrive from imports, so also push one through an import of the current design
        const design = JSON.parse((() => { document.getElementById('btn_import_export').click(); return document.getElementById('importExportArea').value; })());
        const paint = node => { for (const key of Object.keys(node)) if (!key.startsWith('_')) { if (Object.keys(node[key]).some(k => !k.startsWith('_'))) paint(node[key]); else if (pick > 0.3) node[key]._color = colourText; } };
        paint(design.subnets);
        document.getElementById('importExportArea').value = JSON.stringify(design);
        document.getElementById('importBtn').click();
    },
    toggleColumns: () => document.getElementById('toggleColumns').click(),
    mode: ({ mode }) => document.getElementById(`dropdown_${mode}`)?.click(),
    undo: () => history.back(),
    redo: () => history.forward(),
    resetColours: () => document.getElementById('reset_colors').click(),
    copy: () => document.getElementById('copyTable').click(),
    mirrorCopy: ({ label }) => {
        document.getElementById('generateMirror').click();
        document.getElementById('sourceLabel').value = label;
        document.getElementById('copySourceAndMirror').click();
        document.getElementById('mirrorModal')?.close?.();
    },
    mirrorConfirm: () => {
        document.getElementById('generateMirror').click();
        document.getElementById('confirmMirror').click();
        document.getElementById('mirrorModal')?.close?.();
    },
    mirrorBad: ({ text }) => {
        document.getElementById('generateMirror').click();
        const input = document.getElementById('mirrorNetwork');
        input.value = text;
        input.dispatchEvent(new Event('input'));
        document.getElementById('copySourceAndMirror').click();
        document.getElementById('confirmMirror').click();
        document.getElementById('mirrorModal')?.close?.();
    },
    importSame: () => {
        document.getElementById('btn_import_export').click();
        document.getElementById('importBtn').click();
    },
    importJson: ({ json }) => {
        document.getElementById('importExportArea').value = json;
        document.getElementById('importBtn').click();
    },
    importState: async ({ json }) => {
        // A history state no click could make: a cloud mode with subnets smaller than the mode allows.
        // Push it, step back off it and forward onto it, so that the page receives it as a popstate.
        history.pushState(JSON.parse(json), '', location.pathname);
        const popped = () => new Promise(resolve => window.addEventListener('popstate', resolve, { once: true }));
        let wait = popped();
        history.back();
        await wait;
        wait = popped();
        history.forward();
        await wait;
    },
    form: ({ network, size }) => {
        document.getElementById('network').value = network;
        document.getElementById('netsize').value = size;
        document.getElementById('network').dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('btn_go').click();
    },
    allocate: ({ requests, sort }) => {
        document.getElementById('subnetRequests').value = requests;
        const select = document.getElementById('sortOrder');
        if (select) select.value = sort;
        document.getElementById('btn_auto_allocate')?.click();
    },
    analyze: () => document.getElementById('btn_validate_alignment')?.click(),
    key: ({ pick, key }) => {
        const inputs = [...document.querySelectorAll('#calcbody td.note input')];
        const input = inputs[Math.floor(pick * inputs.length)];
        input?.focus();
        input?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    },
    rowClickKeys: ({ pick, key }) => {
        const rows = [...document.querySelectorAll('#calcbody tr')];
        rows[Math.floor(pick * rows.length)]?.click();
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    },
};

function design(family, base, depth, mode) {
    // The same layout in both families, with some notes, colours and VLANs
    let leaf = 0;
    const build = (cidr, remaining) => {
        if (remaining === 0) {
            const node = {};
            if (leaf % 3 === 0) node._note = `n-${leaf}`;
            if (leaf % 5 === 0) node._color = '#8b3a3a';
            if (leaf % 7 === 0) node._vlan = String(leaf + 1);
            leaf++;
            return node;
        }
        const [address, prefix] = cidr.split('/');
        const node = {};
        for (const half of family(address, Number(prefix))) node[half] = build(half, remaining - 1);
        return node;
    };
    return JSON.stringify({ config_version: '2', ...(mode ? { operating_mode: mode } : {}), base_network: base, subnets: { [base]: build(base, depth) } });
}

const { ipv4 } = await import(new URL('../dist/js/net/ipv4.js', import.meta.url).href);
const { ipv6 } = await import(new URL('../dist/js/net/ipv6.js', import.meta.url).href);

function steps(rand, count, v6) {
    const base = v6 ? V6 : V4;
    const family = v6 ? ipv6.split : ipv4.split;
    const names = Object.keys(ACTIONS).filter(name => !v6 || !['allocate', 'analyze'].includes(name));
    const modes = v6 ? ['standard'] : ['standard', 'aws', 'azure', 'gcp', 'oci'];
    const small = JSON.stringify({ config_version: '2', operating_mode: 'AWS', base_network: V4, subnets: { [V4]: { '10.0.0.0/17': { '10.0.0.0/18': { '10.0.0.0/30': {}, '10.0.0.4/30': { _note: 'tiny' } }, '10.0.64.0/18': {} }, '10.0.128.0/17': {} } } });
    const chosen = [];
    for (let index = 0; index < count; index++) {
        const name = names[Math.floor(rand() * names.length)];
        const r = {
            pick: rand(), text: NOTES[Math.floor(rand() * NOTES.length)], vlan: ['', '7', '4094', '4095', '0', 'x', '100'][Math.floor(rand() * 7)],
            colour: Math.floor(rand() * 10), colourText: COLOURS[Math.floor(rand() * COLOURS.length)],
            mode: modes[Math.floor(rand() * modes.length)], label: ['', 'Blue', 'Red<'][Math.floor(rand() * 3)],
            key: ['ArrowDown', 'ArrowUp', 'Tab', 'Enter', 'ArrowLeft', 's', 'j', 'u'][Math.floor(rand() * 8)],
            text2: '',
        };
        if (name === 'mirrorBad') r.text = v6 ? ['2001:db9::', '2001:db8:0:1::', 'zzz', ''][Math.floor(rand() * 4)] : ['10.200.0.0', '10.200.0.1', '999.1.1.1', ''][Math.floor(rand() * 4)];
        if (name === 'importJson') {
            const choices = v6
                ? [design(family, base, 3), design(family, base, 5, null), '{"nope":1}', 'not json', design(ipv4.split, V4, 3), JSON.stringify({ config_version: '2', base_network: '2001:DB8::/48', subnets: { '2001:0DB8::/48': { '2001:db8::/49': {}, '2001:db8:0:8000::/49': { _vlan: '5' } } } })]
                : [design(family, base, 3), design(family, base, 5, 'Azure'), '{"nope":1}', 'not json', design(ipv6.split, V6, 3), small];
            r.json = choices[Math.floor(rand() * choices.length)];
        }
        if (name === 'importState') r.json = small;
        if (name === 'form') Object.assign(r, v6 ? { network: ['2001:db8:1::', '2001:db8::', 'bad'][Math.floor(rand() * 3)], size: ['48', '56', '64', '200'][Math.floor(rand() * 4)] } : { network: ['10.1.0.0', '192.168.0.0', '300.1.1.1'][Math.floor(rand() * 3)], size: ['16', '20', '24', '8'][Math.floor(rand() * 4)] });
        if (name === 'allocate') Object.assign(r, { requests: ['a /24\nb /26\nc /27\nd /22', 'x /20\ny /28\nz /30\n/24 q', 'bad\n/40'][Math.floor(rand() * 3)], sort: ['preserve', 'alphabetical', 'optimal', 'preserve'][Math.floor(rand() * 4)] });
        chosen.push([name, r]);
    }
    return chosen;
}

async function open(browser, origin, path, startJson) {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await context.addInitScript(installHelpers);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text().split('\n')[0]); });
    page.on('dialog', dialog => dialog.dismiss());
    await page.goto(origin + path, { waitUntil: 'load' });
    await page.evaluate(json => { document.getElementById('importExportArea').value = json; document.getElementById('importBtn').click(); }, startJson);
    return { context, page, errors };
}

const baseServer = await serve(resolve(args.base), { port: 0 });
const newServer = await serve(join(root, 'dist'), { port: 0 });
const browser = await chromium.launch();
let failed = false;
let compared = 0;
try {
    for (const v6 of [false, true]) {
        for (let seed = 1; seed <= Number(args.seeds); seed++) {
            const rand = random(seed * 7919 + (v6 ? 101 : 0));
            const family = v6 ? ipv6.split : ipv4.split;
            const start = design(family, v6 ? V6 : V4, 3 + (seed % 4) * 2, null);
            const sequence = steps(rand, Number(args.steps), v6);
            const path = v6 ? '/ipv6' : '/';
            const a = await open(browser, `http://127.0.0.1:${baseServer.address().port}`, path, start);
            const b = await open(browser, `http://127.0.0.1:${newServer.address().port}`, path, start);
            for (let index = 0; index < sequence.length && !failed; index++) {
                const [name, r] = sequence[index];
                for (const side of [a, b]) {
                    await side.page.evaluate(`(${ACTIONS[name].toString()})(${JSON.stringify(r)})`);
                    await side.page.waitForTimeout(name === 'undo' || name === 'redo' || name === 'importState' ? 120 : 15);
                }
                const [left, right] = (await Promise.all([a.page.evaluate(() => window.__capture()), b.page.evaluate(() => window.__capture())])).map(text => text.replace(/127\.0\.0\.1:\d+/g, 'HOST'));
                compared++;
                if (left !== right || a.errors.join('|') !== b.errors.join('|')) {
                    failed = true;
                    console.error(`DIFFERENCE: ${v6 ? 'v6' : 'v4'} seed ${seed} step ${index} action ${name} ${JSON.stringify(r).slice(0, 200)}`);
                    const l = left.split('\n'), rr = right.split('\n');
                    const at = l.findIndex((line, i) => line !== rr[i]);
                    console.error(`first differing line ${at}:\n base: ${(l[at] ?? '').slice(0, 300)}\n new:  ${(rr[at] ?? '').slice(0, 300)}`);
                    console.error(`errors base: ${a.errors.join(' | ')}\nerrors new: ${b.errors.join(' | ')}`);
                }
            }
            await a.context.close();
            await b.context.close();
            if (failed) break;
        }
        if (failed) break;
    }
} finally {
    await browser.close();
    baseServer.close();
    newServer.close();
}
if (failed) process.exit(1);
console.log(`Differential test passed: ${compared} steps identical`);
