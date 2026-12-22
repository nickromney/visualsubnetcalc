// The CIDR page: shows what a block means, bit by bit. It reads the block from the address fragment
// (/cidr#10.0.0.0/24), which is how the calculator's address links open it. Modelled on cidr.xyz.
//
// The coloured boxes are the editor: one for each octet (IPv4) or group of four hex digits (IPv6), and one
// for the prefix length. The boxes and bits are built once for a family and then changed in place, so that
// the box being typed in keeps the cursor.

import { byId, escapeHtml } from './dom.js';
import type { Family } from './net/family.js';
import { formatIpv4, ipv4, readIpv4 } from './net/ipv4.js';
import { formatIpv6, ipv6, parseIpv6 } from './net/ipv6.js';

interface Kind {
    family: Family;
    bits: number;
    /** How many bits one box holds. */
    groupBits: number;
    separator: string;
    /** What a box may hold, and how many characters. */
    groupPattern: RegExp;
    groupLength: number;
    radix: number;
    /** What a box is called, and what to type in it. */
    groupName: string;
    inputMode: string;
    groupError: string;
    example: string;
    read(address: string): bigint;
    format(value: bigint): string;
}

const KINDS: readonly Kind[] = [
    {
        family: ipv4,
        bits: 32,
        groupBits: 8,
        separator: '.',
        groupPattern: /^(25[0-5]|2[0-4]\d|1?\d?\d)$/,
        groupLength: 3,
        radix: 10,
        groupName: 'Octet',
        inputMode: 'numeric',
        groupError: 'Each part of an IPv4 address is a number from 0 to 255.',
        example: '10.0.0.0/16',
        read: address => BigInt(readIpv4(address)),
        format: value => formatIpv4(Number(value)),
    },
    {
        family: ipv6,
        bits: 128,
        groupBits: 16,
        separator: ':',
        groupPattern: /^[0-9a-f]{1,4}$/i,
        groupLength: 4,
        radix: 16,
        groupName: 'Group',
        inputMode: 'text',
        groupError: 'Each part of an IPv6 address is up to four hex digits.',
        example: '2001:db8::/48',
        read: address => parseIpv6(address) ?? 0n,
        format: formatIpv6,
    },
];

const bitsBox = byId('cidr_bits');
const slider = byId('cidr_slider', HTMLInputElement);
const factsBox = byId('cidr_facts');
const errorBox = byId('cidr_error');

/** The block on the page. */
let kind = KINDS[0] as Kind;
let value = 0n;
let prefix = 16;

const groupCount = (): number => kind.bits / kind.groupBits;
const groupValue = (index: number): number =>
    Number((value >> BigInt(kind.bits - (index + 1) * kind.groupBits)) & ((1n << BigInt(kind.groupBits)) - 1n));
const groupInputs = (): HTMLInputElement[] => [...bitsBox.querySelectorAll<HTMLInputElement>('input[data-group]')];
const prefixInput = (): HTMLInputElement => byId('cidr_prefix', HTMLInputElement);

function showError(message: string): void {
    errorBox.textContent = message;
    errorBox.hidden = message === '';
}

/** Builds the boxes and bits for the family. Their values are filled in by show(). */
function build(): void {
    let html = '';
    for (let group = 0; group < groupCount(); group++) {
        // Four colours in turn, so that each box's bits can be told from its neighbours'
        html +=
            `<div class="cidr-group cidr-hue-${group % 4}">` +
            `<input class="cidr-group-value" data-group="${group}" aria-label="${kind.groupName} ${group + 1}" type="text" inputmode="${kind.inputMode}" maxlength="${kind.groupLength}" autocomplete="off" spellcheck="false">` +
            '<div class="cidr-group-bits">';
        for (let offset = 0; offset < kind.groupBits; offset++) {
            html += `<button type="button" class="cidr-bit" data-bit="${group * kind.groupBits + offset}"></button>`;
        }
        html += '</div></div>';
        if (group + 1 < groupCount()) html += `<span class="cidr-separator" aria-hidden="true">${kind.separator}</span>`;
    }
    html +=
        '<span class="cidr-prefix-group"><span class="cidr-separator" aria-hidden="true">/</span>' +
        '<input id="cidr_prefix" class="cidr-prefix" aria-label="Prefix length" type="text" inputmode="numeric" maxlength="3" autocomplete="off"></span>';
    bitsBox.innerHTML = html;
    bitsBox.classList.toggle('cidr-bits-wide', kind.bits > 32);
    slider.max = String(kind.bits);
    byId('cidr_slider_end').textContent = `/${kind.bits}`;
    for (const button of document.querySelectorAll<HTMLElement>('[data-example]')) {
        button.setAttribute('aria-pressed', String(button.dataset['example'] === kind.example));
    }
}

function showFacts(): void {
    const { family } = kind;
    const address = kind.format(value);
    const network = family.networkOf(address, prefix);
    const facts = family.facts(network, prefix, 'Standard');
    const rows: [string, string][] = [['Network', `${network}/${prefix}`]];
    if (address !== network) rows.push(['Address typed', `${address}, inside this network`]);
    if (family.id === 'ipv4') {
        rows.push(
            ['Netmask', facts.mask],
            [
                'Wildcard mask',
                facts.mask
                    .split('.')
                    .map(octet => 255 - Number(octet))
                    .join('.'),
            ],
            ['Range of addresses', facts.range],
            ['Usable addresses', facts.usable],
            ['Addresses', (2 ** (32 - prefix)).toLocaleString('en')],
            ['Usable hosts', Number(facts.hosts).toLocaleString('en')],
        );
    } else {
        rows.push(
            ['Written in full', facts.mask],
            ['Range of addresses', facts.range],
            ['Addresses', facts.hosts],
            ['/64 networks', facts.usable],
        );
    }
    rows.push(['Type', facts.typeLabel]);
    factsBox.innerHTML = rows.map(([name, text]) => `<div class="cidr-card"><dt>${name}</dt><dd>${escapeHtml(text)}</dd></div>`).join('');
}

function showBits(): void {
    for (const button of bitsBox.querySelectorAll<HTMLElement>('[data-bit]')) {
        const index = Number(button.dataset['bit']);
        const bit = (value >> BigInt(kind.bits - 1 - index)) & 1n;
        const network = index < prefix;
        button.textContent = String(bit);
        button.classList.toggle('network', network);
        button.setAttribute('aria-pressed', String(bit === 1n));
        button.setAttribute('aria-label', `Bit ${index + 1}, ${network ? 'network' : 'host'}, ${bit}`);
    }
}

/**
 * Shows the block. The box being typed in is left alone, so "010" or an empty box is not rewritten under
 * the cursor. The address bar follows without a new history entry, so that Back leaves the page.
 */
function show(): void {
    for (const input of groupInputs()) {
        if (input === document.activeElement) continue;
        input.value = groupValue(Number(input.dataset['group'])).toString(kind.radix);
        input.classList.remove('is-invalid');
    }
    const prefixBox = prefixInput();
    if (prefixBox !== document.activeElement) {
        prefixBox.value = String(prefix);
        prefixBox.classList.remove('is-invalid');
    }
    slider.value = String(prefix);
    showBits();
    showFacts();
    if (!bitsBox.querySelector('.is-invalid')) showError('');

    const block = `${kind.format(value)}/${prefix}`;
    if (fragment() !== block) window.history.replaceState(window.history.state, '', `#${block}`);
}

/** Shows a block given as text, such as "10.0.0.0/24" or "2001:db8::". Returns false when it is not one. */
function open(text: string): boolean {
    const [address, length] = splitBlock(text);
    const found = KINDS.find(candidate => candidate.family.isAddress(address));
    if (!found) return false;
    if (found !== kind || bitsBox.childElementCount === 0) {
        kind = found;
        build();
        // The prefix length does not carry over from the other family
        prefix = Math.min(prefix, kind.bits);
    }
    value = kind.read(address);
    prefix = readPrefix(length) ?? prefix;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    show();
    return true;
}

/** The address and the prefix length of a block written as text. Either can be blank or wrong. */
function splitBlock(text: string): [address: string, length: string] {
    const trimmed = text.trim();
    const slash = trimmed.lastIndexOf('/');
    return slash > 0 ? [trimmed.slice(0, slash).trim(), trimmed.slice(slash + 1).trim()] : [trimmed, ''];
}

/** A prefix length for the family on the page, or null when the text is not one. */
function readPrefix(text: string): number | null {
    const typed = /^\d{1,3}$/.test(text) ? Number(text) : NaN;
    return typed <= kind.bits ? typed : null;
}

// --- Typing in the boxes -------------------------------------------------------------------------------

/** Takes the prefix length typed in its box. Returns what is wrong with it, or '' when it was taken. */
function typePrefix(input: HTMLInputElement): string {
    const typed = readPrefix(input.value);
    if (typed === null) return `The prefix length is a whole number from 0 to ${kind.bits}.`;
    prefix = typed;
    return '';
}

/** Takes the value typed in a group's box. Returns what is wrong with it, or '' when it was taken. */
function typeGroup(input: HTMLInputElement): string {
    if (!kind.groupPattern.test(input.value)) return kind.groupError;
    const shift = BigInt(kind.bits - (Number(input.dataset['group']) + 1) * kind.groupBits);
    const mask = ((1n << BigInt(kind.groupBits)) - 1n) << shift;
    value = (value & ~mask) | (BigInt(parseInt(input.value, kind.radix)) << shift);
    return '';
}

bitsBox.addEventListener('input', event => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const error = input.id === 'cidr_prefix' ? typePrefix(input) : typeGroup(input);
    input.classList.toggle('is-invalid', error !== '');
    if (error) {
        showError(error);
        return;
    }
    show();
});

// Leaving a box writes its value the usual way, and puts back the last good value if it held something else
bitsBox.addEventListener('focusout', event => {
    if (event.target instanceof HTMLInputElement) requestAnimationFrame(show);
});

bitsBox.addEventListener('focusin', event => {
    if (event.target instanceof HTMLInputElement) event.target.select();
});

// The separator moves on to the next box, as it would when typing an address in one go
bitsBox.addEventListener('keydown', event => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.dataset['group'] === undefined) return;
    if (event.key !== '/' && event.key !== kind.separator) return;
    event.preventDefault();
    const next = event.key === '/' ? prefixInput() : groupInputs()[Number(input.dataset['group']) + 1];
    next?.focus();
});

// A whole block pasted into any box replaces the block
bitsBox.addEventListener('paste', event => {
    const text = event.clipboardData?.getData('text') ?? '';
    if (!/[.:]/.test(text)) return;
    event.preventDefault();
    if (!open(text)) showError(`${text.trim()} is not an IPv4 or IPv6 block.`);
});

bitsBox.addEventListener('click', event => {
    const button = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-bit]') : null;
    if (!button) return;
    value ^= 1n << BigInt(kind.bits - 1 - Number(button.dataset['bit']));
    show();
});

slider.addEventListener('input', () => {
    prefix = Number(slider.value);
    show();
});

for (const button of document.querySelectorAll<HTMLElement>('[data-example]')) {
    button.addEventListener('click', () => open(button.dataset['example'] ?? ''));
}

/** The address fragment as text, or '' when it is not properly encoded, as in "#%". */
function fragment(): string {
    try {
        return decodeURIComponent(window.location.hash.slice(1));
    } catch {
        return '';
    }
}

const openFragment = (): boolean => open(fragment());
window.addEventListener('hashchange', openFragment);
if (!openFragment()) open(kind.example);
