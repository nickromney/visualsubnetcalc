// The page: reads the form, changes the design and keeps the table, history and dialogs in step with it.

import { analyzeNetwork, parseSubnetRequests, parseSubnetSize, planAllocation, type SortOrder, type SubnetRequest } from './allocate.js';
import {
    isVlanId,
    isRecord,
    baseNetworkOf,
    exportDesign,
    findParent,
    fitsSmallestPrefix,
    hasChildren,
    isSortedTree,
    joinSubnet,
    parseDesign,
    rebaseTree,
    removeColors,
    setProperty,
    sortTree,
    splitSubnet,
    type Design,
    type Property,
    type SubnetTree,
} from './design.js';
import { byId, closestTo, escapeHtml, inputById, onMatching } from './dom.js';
import { cidrParts, toCidr, type Cidr, type OperatingMode, type SubnetFacts } from './net/family.js';
import type { Allocation } from './net/ipv4.js';
import { app, family } from './state.js';
import { colourName, factsFor, forgetRow, lastJoin, listRows, renderTable } from './table.js';
import { closeDialog, hideTooltip, openDialog, showTooltip } from './ui.js';

/** How long a button says "Copied!" or "Reset!", and how long typing pauses before a note is saved. */
const FEEDBACK_DURATION_MS = 1000;

const FAMILY_NAME = family.id === 'ipv4' ? 'IPv4' : 'IPv6';

const networkInput = inputById('network');
const sizeInput = inputById('netsize');
const calcBody = byId('calcbody');

/** The prefix length typed in the form. The form is validated before this is used for arithmetic. */
const typedPrefix = (): number => parseInt(sizeInput.value, 10);

if (family.id === 'ipv6') {
    // ipv6.html is index.html with another address family, so the headings that differ are set here
    for (const [id, label] of [
        ['maskHeader', family.columns.mask],
        ['hostsHeader', family.columns.hosts],
        ['useableHeader', family.columns.usable],
    ] as const) {
        const heading = byId(id);
        heading.textContent = label;
        heading.setAttribute('aria-label', label);
    }
}

function showWarning(html: string): void {
    byId('notifyModalDescription').innerHTML = html;
    openDialog('notifyModal');
}

// --- Cloud modes ---------------------------------------------------------------------------------------

interface CloudDocs {
    name: string;
    /** How many addresses the provider keeps in each subnet, counting the network and broadcast addresses. */
    reserved: number;
    reservedHref: string;
    sizeHref: string;
    sizeTitle: string;
}

const CLOUD_DOCS: Record<Exclude<OperatingMode, 'Standard'>, CloudDocs> = {
    AWS: {
        name: 'AWS',
        reserved: 5,
        reservedHref: 'https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html#subnet-sizing-ipv4',
        sizeHref: 'https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html#subnet-sizing-ipv4',
        sizeTitle: 'Amazon Virtual Private Cloud > User Guide > Subnet CIDR Blocks > Subnet Sizing for IPv4',
    },
    AZURE: {
        name: 'Azure',
        reserved: 5,
        reservedHref:
            'https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-faq#are-there-any-restrictions-on-using-ip-addresses-within-these-subnets',
        sizeHref:
            'https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-faq#how-small-and-how-large-can-virtual-networks-and-subnets-be',
        sizeTitle: 'Azure Virtual Network FAQ > How small and how large can virtual networks and subnets be?',
    },
    GCP: {
        name: 'GCP',
        reserved: 4,
        reservedHref: 'https://cloud.google.com/vpc/docs/subnets#unusable-addresses-in-ipv4-subnet-ranges',
        sizeHref: 'https://cloud.google.com/vpc/docs/subnets#valid-ranges',
        sizeTitle: 'Google Cloud > VPC > Subnets > Valid IPv4 ranges',
    },
    OCI: {
        name: 'OCI',
        reserved: 3,
        reservedHref: 'https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/overview.htm#Reserved__reserved_subnet',
        sizeHref: 'https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/overview.htm#Reserved__reserved_subnet',
        sizeTitle: 'Infrastructure Services>Networking>Networking Overview>Three IP Addresses in Each Subnet',
    },
};

const docLink = (href: string, text: string): string => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;

/** Shown when a split would make a subnet smaller than the mode allows. */
function smallestSizeMessage(mode: OperatingMode): string {
    const smallest = family.smallestPrefix(mode);
    if (mode === 'Standard') {
        return `The minimum size for an ${FAMILY_NAME} subnet is /${smallest}.<br/><br/>More Information:<br/>${docLink('https://en.wikipedia.org/wiki/Classless_Inter-Domain_Routing', 'Wikipedia - Classless Inter-Domain Routing')}`;
    }
    const docs = CLOUD_DOCS[mode];
    return `The minimum IPv4 subnet size for ${docs.name} is /${smallest}.<br/><br/>More Information:<br/>${docLink(docs.sizeHref, docs.sizeTitle)}`;
}

/** Shown when the design already has subnets smaller than the mode being switched to allows. */
function tooSmallForModeMessage(mode: Exclude<OperatingMode, 'Standard'>): string {
    const docs = CLOUD_DOCS[mode];
    return `One or more subnets are smaller than the minimum allowed for ${docs.name}.<br/>The smallest size allowed is /${family.smallestPrefix(mode)}.<br/>See: ${docLink(docs.sizeHref, docs.sizeTitle)}`;
}

function showUsableHeading(mode: OperatingMode): void {
    const heading = byId('useableHeader');
    if (mode === 'Standard') {
        heading.textContent = family.columns.usable;
        return;
    }
    const docs = CLOUD_DOCS[mode];
    heading.innerHTML = `Usable IPs (<a href="${docs.reservedHref}" target="_blank" rel="noopener noreferrer" class="cloud-mode-link" data-tooltip="${docs.name} reserves ${docs.reserved} addresses in each subnet for platform use. Click to navigate to the ${docs.name} documentation.">${docs.name}</a>)`;
}

const modeMenuItem = (mode: OperatingMode): HTMLElement => byId(`dropdown_${mode.toLowerCase()}`);

/** Redraws for a mode. Returns false, with a warning, when the design has subnets the mode does not allow. */
function switchMode(mode: OperatingMode): boolean {
    if (mode !== 'Standard' && !fitsSmallestPrefix(app.tree, family.smallestPrefix(mode))) {
        showWarning(`<div>${tooSmallForModeMessage(mode)}</div>`);
        return false;
    }
    renderTable();
    showUsableHeading(mode);
    sizeInput.setAttribute('pattern', family.prefixPattern(mode));
    byId('input_form').classList.remove('was-validated');
    for (const known of family.modes) modeMenuItem(known).classList.toggle('active', known === mode);
    return true;
}

for (const mode of family.modes) {
    modeMenuItem(mode).addEventListener('click', () => {
        const previous = app.mode;
        app.mode = mode;
        if (!switchMode(mode)) {
            app.mode = previous;
            modeMenuItem(previous).classList.add('active');
        }
    });
}

// --- The network form ----------------------------------------------------------------------------------

networkInput.addEventListener('paste', event => {
    // Text without a slash has no size, and is pasted as it is
    const [network = '', size = ''] = (event.clipboardData?.getData('text') ?? '').split('/', 2).map(part => part.trim());
    if (!network || !size) return;
    networkInput.value = network;
    sizeInput.value = size;
    byId('input_form').classList.add('was-validated');
    event.preventDefault();
});

networkInput.addEventListener('keydown', event => {
    if (event.key === '/') {
        event.preventDefault();
        sizeInput.focus();
        sizeInput.select();
    }
});

function fieldError(input: HTMLInputElement): string {
    const value = input.value;
    if (input === networkInput) {
        if (value === '') return 'Please enter a network';
        return family.isAddress(value) ? '' : `Must be a valid ${FAMILY_NAME} Address`;
    }
    if (value === '') return 'Please enter a network size';
    if (new RegExp(family.prefixPattern(app.mode)).test(value)) return '';
    const prefix = app.mode === 'Standard' ? '' : `${CLOUD_DOCS[app.mode].name} Mode - `;
    return `${prefix}Smallest size is /${family.smallestPrefix(app.mode)}`;
}

function validateField(input: HTMLInputElement): boolean {
    const error = fieldError(input);
    input.classList.toggle('error', error !== '');
    input.setAttribute('aria-invalid', String(error !== ''));
    // Lets the form's own :invalid styling follow this check, whatever the field's pattern says
    input.setCustomValidity(error);
    if (error) {
        showTooltip(input, error, 'tooltip-error');
    } else {
        hideTooltip(input);
    }
    return error === '';
}

function validateForm(): boolean {
    return [networkInput, sizeInput].map(validateField).every(Boolean);
}

for (const input of [networkInput, sizeInput]) {
    input.addEventListener('input', () => {
        byId('input_form').classList.add('was-validated');
        // Once a field shows an error, check it again on every change
        if (input.classList.contains('error')) validateField(input);
    });
    input.addEventListener('focusout', () => validateField(input));
    // The form has no submit button, so Enter, or Go on a phone's keyboard, presses Go
    input.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        input.blur();
        byId('btn_go').click();
    });
}

/** Starts a design from the form: a new base network, or the same layout moved to another network. */
function reset(): void {
    showUsableHeading(app.mode);

    const typed = networkInput.value;
    const prefix = typedPrefix();
    const rootNetwork = family.networkOf(typed, prefix);
    if (family.canonical(typed) !== rootNetwork) {
        showWarning(
            `<div>Your network input is not on a network boundary for this network size. It has been automatically changed:</div><div class="font-monospace pt-2">${escapeHtml(typed)} -> ${rootNetwork}</div>`,
        );
    }
    networkInput.value = rootNetwork;
    const rootCidr = toCidr(rootNetwork, prefix);

    const current = baseNetworkOf(app.tree);
    // The same size keeps the layout and moves it. A different size starts again.
    app.tree = current !== undefined && cidrParts(current)[1] === prefix ? rebaseTree(family, app.tree, rootCidr) : { [rootCidr]: {} };
    app.basePrefix = prefix;
    renderTable();
}

byId('btn_go').addEventListener('click', () => {
    byId('input_form').classList.remove('was-validated');
    if (validateForm()) {
        byId('input_form').classList.add('was-validated');
        reset();
        updateBrowserHistory();
    } else {
        showWarning('<div>Please correct the errors in the form!</div>');
    }
});

// --- Split, join, notes --------------------------------------------------------------------------------

/**
 * The tree as currentDesign() last left it, in address order. A note, colour or VLAN ID cannot change the order,
 * so it stays in order until a split or a join, or until app.tree is replaced.
 */
let treeInOrder: SubnetTree | null = null;

function split(network: Cidr): void {
    const parent = findParent(family, app.tree, network);
    if (parent !== null) splitIn(parent, network);
}

/** Splits a subnet whose holder is already known. Returns false, after warning, when the mode's smallest size is reached. */
function splitIn(parent: SubnetTree, network: Cidr): boolean {
    treeInOrder = null;
    if (cidrParts(network)[1] < family.smallestPrefix(app.mode)) {
        splitSubnet(family, parent, network);
        return true;
    }
    showWarning(`<div>${smallestSizeMessage(app.mode)}</div>`);
    return false;
}

function join(network: Cidr): void {
    const parent = findParent(family, app.tree, network);
    if (parent === null) return;
    treeInOrder = null;
    joinSubnet(parent, network);
}

function setSubnetProperty(network: Cidr, property: Property, value: string): void {
    const parent = findParent(family, app.tree, network);
    if (parent !== null) setProperty(parent, network, property, value);
}

/** The subnet a table cell or note field belongs to. */
const subnetOf = (element: HTMLElement): Cidr => (element.dataset['subnet'] ?? '') as Cidr;

onMatching(calcBody, 'click', 'td.split,td.join', cell => {
    if (cell.dataset['mutateVerb'] === 'split') {
        split(subnetOf(cell));
    } else {
        join(subnetOf(cell));
    }
    renderTable();
    updateBrowserHistory();
});

let noteTimeout: number | undefined;

/**
 * True while Back or Forward puts a design back. Redrawing takes away the field being typed in, and Chromium
 * then says the field was left. What was typed belongs to the design being left, so it is not saved into this one.
 */
let restoring = false;

onMatching(calcBody, 'input', 'td.note input, td.row_vlan input', input => {
    const row = input.closest('tr');
    if (row) forgetRow(row);
});

// A VLAN is saved when the field is left. Text that is not a VLAN ID stays on screen, marked, and is not saved.
onMatching<'focusout', HTMLInputElement>(calcBody, 'focusout', 'td.row_vlan input', input => {
    const typed = input.value.trim();
    if (restoring) return;
    const valid = typed === '' || isVlanId(typed);
    input.classList.toggle('is-invalid', !valid);
    input.title = valid ? '' : 'A VLAN ID is a number from 1 to 4094';
    if (!valid) return;
    input.value = typed;
    // The row names its subnet. Only the note field carries data-subnet, and other code finds it that way.
    setSubnetProperty((input.closest('tr')?.getAttribute('aria-label') ?? '') as Cidr, 'vlan', typed);
    updateBrowserHistory();
});

onMatching<'keyup', HTMLInputElement>(calcBody, 'keyup', 'td.note input', input => {
    clearTimeout(noteTimeout);
    noteTimeout = window.setTimeout(() => {
        // Its row was redrawn from another design, by Back, Forward or Import
        if (!input.isConnected) return;
        setSubnetProperty(subnetOf(input), 'note', input.value);
        updateBrowserHistory();
    }, FEEDBACK_DURATION_MS);
});

onMatching<'focusout', HTMLInputElement>(calcBody, 'focusout', 'td.note input', input => {
    clearTimeout(noteTimeout);
    if (restoring) return;
    setSubnetProperty(subnetOf(input), 'note', input.value);
    updateBrowserHistory();
});

// Arrow keys and Tab move between notes, one row at a time. The arrow keys do the same for VLANs.
/** The keys that move between fields in a column, and which way. Tab moves between notes only. */
const FIELD_MOVES = new Map<string, 'previousElementSibling' | 'nextElementSibling'>([
    ['ArrowUp note', 'previousElementSibling'],
    ['ArrowUp row_vlan', 'previousElementSibling'],
    ['ArrowDown note', 'nextElementSibling'],
    ['ArrowDown row_vlan', 'nextElementSibling'],
    ['Tab note', 'nextElementSibling'],
]);

onMatching<'keydown', HTMLInputElement>(calcBody, 'keydown', '.note input, .row_vlan input', (input, event) => {
    const cell = input.closest('td') as HTMLTableCellElement;
    const column = cell.classList.contains('row_vlan') ? 'row_vlan' : 'note';
    const towards = FIELD_MOVES.get(`${event.key} ${column}`);
    if (towards === undefined) return;
    event.preventDefault();
    const nextInput = (cell.parentElement as HTMLTableRowElement)[towards]?.querySelector<HTMLInputElement>(`.${column} input`);
    nextInput?.focus();
    nextInput?.select(); // ready to be replaced
});

// --- Keyboard shortcuts --------------------------------------------------------------------------------

onMatching<'click', HTMLTableRowElement>(document, 'click', '#calcbody tr', row => {
    app.focusedRow = row;
});

/** Each shortcut returns true when it did something, so that the browser does not act on the key as well. */
const SHORTCUTS = new Map<string, (event: KeyboardEvent) => boolean>([
    [
        'enter',
        () => {
            const splitCell = app.focusedRow?.querySelector<HTMLElement>('td.split[data-mutate-verb="split"]');
            splitCell?.click();
            return Boolean(splitCell);
        },
    ],
    [
        'escape',
        () => {
            // The outermost join that starts on the focused row, or failing that the last one in the table.
            // Not every row is drawn in a large table, so the last one comes from the design.
            const joinCell = [
                ...(app.focusedRow?.querySelectorAll<HTMLElement>('td.join[data-mutate-verb="join"]:not(.carried)') ?? []),
            ].at(-1);
            const subnet = joinCell ? subnetOf(joinCell) : lastJoin();
            if (subnet === undefined) return false;
            join(subnet);
            renderTable();
            updateBrowserHistory();
            return true;
        },
    ],
    [
        'c',
        event => {
            if (event.ctrlKey || event.metaKey) return false;
            byId('copyTable').click();
            return true;
        },
    ],
]);

document.addEventListener('keydown', event => {
    if (closestTo(event, 'input, textarea, select') || document.querySelector('dialog[open]')) return;
    if (!app.focusedRow?.isConnected) app.focusedRow = null;
    // Browsers send keydown with no key when they fill a form in, whatever the type says
    const shortcut = SHORTCUTS.get((event.key as string | undefined)?.toLowerCase() ?? '');
    if (shortcut?.(event)) event.preventDefault();
});

// --- Colours ---------------------------------------------------------------------------------------------
// Colouring works in either order. Click a row and then a swatch, and the swatch colours that row. Or pick
// a swatch first, and every row clicked after it takes that colour.

/** The picked swatch, as the hex that exports store. */
let pickedColour: string | null = null;
let colourTarget: HTMLTableRowElement | null = null;

/** Browsers report a computed colour as rgb() or rgba(). Exports store hex. */
function rgba2hex(rgba: string): string {
    if (!rgba.startsWith('rgb')) return '';
    const [red = 0, green = 0, blue = 0, alpha] = (rgba.match(/[\d.]+/g) ?? []).map(Number);
    const hex = (value: number): string => Math.round(value).toString(16).padStart(2, '0');
    return `#${hex(red)}${hex(green)}${hex(blue)}${alpha === undefined ? '' : hex(alpha * 255)}`;
}

const swatches = (): NodeListOf<HTMLElement> => document.querySelectorAll<HTMLElement>('[id^="palette_picker_"]');
const swatchColour = (swatch: Element): string => rgba2hex(getComputedStyle(swatch).backgroundColor);
const rowSubnet = (row: Element | null): Cidr | undefined =>
    row?.querySelector<HTMLElement>('.row_address')?.dataset['subnet'] as Cidr | undefined;

function paintRow(row: HTMLTableRowElement, colour: string): void {
    const subnet = rowSubnet(row);
    if (subnet === undefined) return;
    setSubnetProperty(subnet, 'color', colour);
    // Only the background and its name change, so there is no need to render the table
    row.style.backgroundColor = colour;
    row.title = `Colour: ${colourName(colour)}`;
    forgetRow(row);
    updateBrowserHistory();
}

function setColourTarget(row: HTMLTableRowElement | null): void {
    colourTarget?.classList.remove('colour-target');
    colourTarget = row;
    colourTarget?.classList.add('colour-target');
}

/** Shows which swatch is picked, which row it applies to and what to do next. */
function showColouring(): void {
    const open = !byId('color_palette').classList.contains('d-none');
    if (!colourTarget?.isConnected) setColourTarget(null);
    const subnet = rowSubnet(colourTarget);

    for (const swatch of swatches()) {
        swatch.setAttribute('aria-pressed', String(pickedColour !== null && swatchColour(swatch) === pickedColour));
    }
    document.body.classList.toggle('choosing-colour', open);

    const hint = byId('colour_hint');
    hint.classList.toggle('d-none', !open);
    hint.textContent = colouringHint(pickedColour, subnet);
}

function colouringHint(colour: string | null, subnet: Cidr | undefined): string {
    if (colour === null) return subnet ? `Pick a colour for ${subnet}, or click a different row.` : 'Pick a colour, then click a row.';
    const name = colourName(colour);
    return subnet
        ? `${subnet} is now ${name}. Pick another colour, or click other rows to colour them too.`
        : `${name} picked. Click a row to colour it.`;
}

/** The themes use different shades, so a picked swatch changes colour with the theme. */
function nameSwatches(): void {
    for (const swatch of swatches()) {
        const hex = swatchColour(swatch);
        swatch.title = colourName(hex);
        if (swatch.getAttribute('aria-pressed') === 'true') pickedColour = hex;
    }
    showColouring();
}

byId('color_palette').addEventListener('click', event => {
    const swatch = closestTo(event, '[id^="palette_picker_"]');
    if (!swatch) return;
    pickedColour = swatchColour(swatch);
    if (colourTarget?.isConnected) paintRow(colourTarget, pickedColour);
    showColouring();
});

calcBody.addEventListener('click', event => {
    // Links, Split and Join do their own thing
    if (closestTo(event, 'a, .split, .join')) return;
    const row = closestTo<HTMLTableRowElement>(event, 'tr');
    if (!row || row.classList.contains('spacer')) return;
    if (pickedColour === null) {
        setColourTarget(row);
    } else {
        // Now painting row by row, so the next swatch must not recolour this one
        setColourTarget(null);
        paintRow(row, pickedColour);
    }
    showColouring();
});

function setPaletteOpen(open: boolean): void {
    byId('color_palette').classList.toggle('d-none', !open);
    byId('colors_word_close').classList.toggle('d-none', !open);
    byId('colors_word_open').classList.toggle('d-none', open);
    if (!open) pickedColour = null;
    showColouring();
}

byId('colors_word_open').addEventListener('click', () => setPaletteOpen(true));
byId('colors_word_close').addEventListener('click', () => setPaletteOpen(false));

byId('reset_colors').addEventListener('click', event => {
    removeColors(app.tree);
    renderTable();
    updateBrowserHistory();

    const label = (event.currentTarget as HTMLElement).querySelector('span');
    if (!label) return;
    label.textContent = 'Reset!';
    setTimeout(() => {
        label.textContent = 'Reset';
    }, FEEDBACK_DURATION_MS);
});

nameSwatches();
new MutationObserver(nameSwatches).observe(document.documentElement, { attributeFilter: ['data-bs-theme'] });

// --- Column toggles --------------------------------------------------------------------------------------

byId('toggleColumns').addEventListener('click', event => {
    const show = !app.additionalColumns;
    app.additionalColumns = show;
    // The table draws its own rows
    document.querySelectorAll<HTMLElement>('#calc thead .additional-column').forEach(cell => {
        cell.style.display = show ? '' : 'none';
    });
    (event.currentTarget as HTMLElement).innerHTML = `<i class="bi bi-table"></i> ${show ? 'Hide' : 'Show'} Additional Columns`;
    // The wider table prints in landscape
    document.body.classList.toggle('show-additional-columns', show);
    document.getElementById('landscape-print-style')?.remove();
    if (show) {
        document.head.insertAdjacentHTML('beforeend', '<style id="landscape-print-style">@page { size: landscape; }</style>');
    }
    // Spans depend on the number of columns
    renderTable();
});

let splitJoinVisible = true;
byId('toggleSplitJoin').addEventListener('click', event => {
    splitJoinVisible = !splitJoinVisible;
    // A class on the table also covers rows that are rendered later
    byId('calc').classList.toggle('split-join-hidden', !splitJoinVisible);
    const heading = byId('splitHeader').parentElement;
    if (heading) heading.style.display = splitJoinVisible ? '' : 'none';
    (event.currentTarget as HTMLElement).innerHTML = splitJoinVisible
        ? '<i class="bi bi-arrows-expand"></i> Hide Split/Join'
        : '<i class="bi bi-arrows-collapse"></i> Show Split/Join';
    // The Split and Join columns come and go with the cells
    renderTable();
});

// --- Copying tables --------------------------------------------------------------------------------------

/** One subnet as the copied table shows it. Every column is copied, whether or not it is on screen. */
interface CopiedRow {
    subnet: string;
    ip: string;
    cidr: string;
    mask: string;
    type: string;
    range: string;
    usable: string;
    hosts: string;
    note: string;
    vlan: string;
}

const COPY_HEADERS = [
    'Network Address',
    'IP',
    'CIDR',
    family.columns.mask,
    'Type',
    'Range of Addresses',
    family.columns.usable,
    family.columns.hosts,
    'Note',
    'VLAN',
];

// Two queries, not '.note input': Chromium answers the one-step form by searching far more of the page than the row
const cellInput = (row: Element, selector: string): HTMLInputElement | null | undefined =>
    row.querySelector(selector)?.querySelector('input');

function copiedRow(network: string, prefix: number, facts: SubnetFacts, note: string, vlan: string): CopiedRow {
    return {
        subnet: toCidr(network, prefix),
        ip: network,
        cidr: `/${prefix}`,
        mask: facts.mask,
        type: facts.typeLabel,
        range: facts.range,
        usable: facts.usable,
        hosts: facts.hosts,
        note,
        vlan,
    };
}

const describeSubnet = (network: string, prefix: number, note: string, vlan = ''): CopiedRow =>
    copiedRow(network, prefix, factsFor(network, prefix, app.mode), note, vlan);

const copiedCells = (row: CopiedRow): string[] => [
    row.subnet,
    row.ip,
    row.cidr,
    row.mask,
    row.type,
    row.range,
    row.usable,
    row.hosts,
    row.note,
    row.vlan,
];

/**
 * Every row of the design. A note or VLAN ID still being typed is read from the page, for the rows that are drawn;
 * the rest comes from the design, because a large table draws only the rows near the screen.
 */
function captureRows(): CopiedRow[] {
    const typed = new Map<string, { note: string | undefined; vlan: string | undefined }>();
    for (const row of calcBody.children) {
        const subnet = row.getAttribute('aria-label');
        if (subnet) typed.set(subnet, { note: cellInput(row, '.note')?.value, vlan: cellInput(row, '.row_vlan')?.value.trim() });
    }
    return listRows().map(row => {
        const fields = typed.get(row.cidr);
        return describeSubnet(row.network, row.prefix, fields?.note ?? row.note, fields?.vlan ?? row.vlan);
    });
}

function htmlTable(lines: readonly string[]): string {
    const [header = '', ...body] = lines;
    const cells = (line: string, tag: string): string =>
        line
            .split('\t')
            .map(cell => `<${tag}>${escapeHtml(cell)}</${tag}>`)
            .join('');
    return `<table><thead><tr>${cells(header, 'th')}</tr></thead><tbody>${body.map(line => `<tr>${cells(line, 'td')}</tr>`).join('')}</tbody></table>`;
}

/** Copies tab-separated rows as text and as an HTML table, for Excel and Confluence. */
async function copyRows(lines: readonly string[], button: HTMLElement): Promise<void> {
    if (!navigator.clipboard) {
        showWarning(
            '<div class="alert alert-warning">Your browser does not support clipboard access. Please use Ctrl+C/Cmd+C to copy.</div>',
        );
        return;
    }
    const text = lines.join('\n');
    try {
        try {
            await navigator.clipboard.write([
                new ClipboardItem({
                    'text/plain': new Blob([text], { type: 'text/plain' }),
                    'text/html': new Blob([htmlTable(lines)], { type: 'text/html' }),
                }),
            ]);
        } catch {
            await navigator.clipboard.writeText(text);
        }
    } catch (error) {
        console.error('Failed to copy: ', error);
        showWarning('<div class="alert alert-danger">Failed to copy to clipboard. Please try again.</div>');
        return;
    }

    if (button.dataset['copied']) return;
    const { innerHTML, className } = button;
    button.dataset['copied'] = 'true';
    button.innerHTML = '<i class="bi bi-check2"></i> Copied!';
    button.classList.replace('btn-outline-secondary', 'btn-success');
    setTimeout(() => {
        Object.assign(button, { innerHTML, className });
        delete button.dataset['copied'];
    }, 2000);
}

byId('copyTable').addEventListener('click', event => {
    // The network the table shows, which is not the form's when someone has typed without pressing Go
    const parent = baseNetworkOf(app.tree);
    const rows = captureRows();
    if (parent === undefined || rows.length === 0) {
        showWarning('<div class="alert alert-danger">No network to copy. Please calculate a network first.</div>');
        return;
    }

    const lines = [COPY_HEADERS.join('\t')];
    const [only] = rows;
    if (rows.length === 1 && only?.subnet === parent) {
        // The one row is the parent network, so say so unless it already has a note
        if (only.note === '') only.note = 'Parent Network';
    } else {
        lines.push(copiedCells(describeSubnet(...cidrParts(parent), 'Parent Network')).join('\t'));
    }
    for (const row of rows) lines.push(copiedCells(row).join('\t'));

    void copyRows(lines, event.currentTarget as HTMLElement);
});

// --- Mirror ----------------------------------------------------------------------------------------------

const mirrorInput = inputById('mirrorNetwork');

function mirrorHint(): string {
    return `Enter the base network for the mirror (must use same CIDR size as original - /${sizeInput.value})`;
}

/** '' when `value` can be the mirror's base network, otherwise what is wrong with it. */
function mirrorError(value: string): string {
    const prefix = typedPrefix();
    if (!family.isAddress(value)) return 'Invalid IP address format';
    if (family.networkOf(value, prefix) !== family.canonical(value)) return `Network must be aligned to /${prefix} boundary`;
    return '';
}

mirrorInput.addEventListener('input', () => {
    const value = mirrorInput.value.trim();
    const error = mirrorError(value);
    // Nothing typed is neither right nor wrong, but there is nothing to use either
    const invalid = value !== '' && error !== '';
    const usable = value !== '' && error === '';
    mirrorInput.classList.toggle('is-valid', usable);
    mirrorInput.classList.toggle('is-invalid', invalid);
    byId('copySourceAndMirror', HTMLButtonElement).disabled = !usable;
    byId('confirmMirror', HTMLButtonElement).disabled = !usable;
    const hint = byId('mirrorSizeHint');
    hint.classList.toggle('text-danger', invalid);
    hint.classList.toggle('text-muted', !invalid);
    hint.textContent = invalid ? error : mirrorHint();
});

/** The typed mirror network, or null after telling the user why it cannot be used. */
function checkedMirrorBase(): string | null {
    const mirrorBase = mirrorInput.value.trim();
    const error = mirrorBase === '' ? 'Please enter a mirror network base address' : mirrorError(mirrorBase);
    if (error !== '') {
        alert(error);
        return null;
    }
    return family.canonical(mirrorBase);
}

/** The same subnets, in the same positions, under the mirror's base network. */
function mirrorRows(source: readonly CopiedRow[], sourceBase: Cidr, mirrorBase: Cidr): CopiedRow[] {
    return source.map(row => {
        const [network, prefix] = cidrParts(family.rebase(row.subnet as Cidr, sourceBase, mirrorBase));
        return describeSubnet(network, prefix, row.note, row.vlan);
    });
}

byId('generateMirror').addEventListener('click', () => {
    const base = baseNetworkOf(app.tree);
    if (base === undefined) {
        showWarning('<div class="alert alert-danger">No network to mirror. Please calculate a network first.</div>');
        return;
    }

    // The mirror copies the table, so put back any address or size that was typed without pressing Go
    const [network, prefix] = cidrParts(base);
    networkInput.value = network;
    sizeInput.value = String(prefix);
    validateForm();

    byId('sourceNetworkDisplay').textContent = base;
    mirrorInput.value = family.suggestMirror(network, prefix);
    openDialog('mirrorModal');
    // Check the suggestion as if it had been typed
    mirrorInput.dispatchEvent(new Event('input'));
});

byId('copySourceAndMirror').addEventListener('click', event => {
    const sourceLabel = inputById('sourceLabel').value.trim() || 'Blue';
    const mirrorLabel = inputById('mirrorLabel').value.trim() || 'Green';
    const mirrorBase = checkedMirrorBase();
    if (mirrorBase === null) return;

    const prefix = typedPrefix();
    const sourceRows = captureRows();
    const lines = [['Source/Mirror', ...COPY_HEADERS].join('\t')];
    const add = (label: string, network: string, rows: readonly CopiedRow[]): void => {
        for (const row of [describeSubnet(network, prefix, 'Parent Network'), ...rows]) {
            lines.push([label, ...copiedCells(row)].join('\t'));
        }
    };
    add(sourceLabel, networkInput.value, sourceRows);
    add(mirrorLabel, mirrorBase, mirrorRows(sourceRows, toCidr(networkInput.value, prefix), toCidr(mirrorBase, prefix)));

    void copyRows(lines, event.currentTarget as HTMLElement);
});

// Moves the whole design to the mirror network. Notes and colours stay as they are.
byId('confirmMirror').addEventListener('click', () => {
    const mirrorBase = checkedMirrorBase();
    if (mirrorBase === null) return;
    const prefix = typedPrefix();

    networkInput.value = mirrorBase;
    sizeInput.value = String(prefix);
    app.tree = rebaseTree(family, app.tree, toCidr(mirrorBase, prefix));
    renderTable();
    updateBrowserHistory();
    // Closing makes the browser restyle the whole page, so it comes after the redraw: one pass, not two
    closeDialog('mirrorModal');
});

// --- Import, export and history ----------------------------------------------------------------------

function currentDesign(): Design {
    if (app.tree !== treeInOrder && !isSortedTree(family, app.tree)) app.tree = sortTree(family, app.tree);
    treeInOrder = app.tree;
    return exportDesign(app.tree, app.mode);
}

/**
 * The text of history.state as this page last wrote it, or undefined when it has to be read again: before the first
 * write after a load, and after Back or Forward, which change history.state without this page writing it.
 * Reading history.state makes the browser rebuild the whole design, so on a large design this saves real time.
 */
let writtenState: string | undefined;

/** Each change is a step in browser history, so Back undoes it. The address stays the same. */
function updateBrowserHistory(): void {
    const design = currentDesign();
    const text = JSON.stringify(design);
    let empty = false;
    if (writtenState === undefined) {
        const state: unknown = window.history.state;
        writtenState = JSON.stringify(state);
        empty = !state;
    }
    if (writtenState === text) return;
    if (empty) {
        window.history.replaceState(design, '');
    } else {
        window.history.pushState(design, '', window.location.pathname);
    }
    writtenState = text;
}

/** Replaces the design with one from an import or from history. Throws, changing nothing, when it is not a design. */
function importDesign(value: unknown): void {
    const design = parseDesign(family, value);
    const [network, prefix] = cidrParts(design.base_network);
    networkInput.value = network;
    sizeInput.value = String(prefix);
    app.basePrefix = prefix;
    app.tree = design.subnets;
    app.mode = design.operating_mode ?? 'Standard';
    switchMode(app.mode);
}

/** True for a design made on the other family's page, which this page cannot show. */
function isOtherFamilyDesign(value: unknown): boolean {
    const base = isRecord(value) ? value['base_network'] : undefined;
    return typeof base === 'string' && base.includes(':') !== (family.id === 'ipv6');
}

byId('importBtn').addEventListener('click', () => {
    let value: unknown;
    try {
        value = JSON.parse(byId('importExportArea', HTMLTextAreaElement).value);
        importDesign(value);
    } catch (error) {
        console.error('Import failed:', error);
        // Text that is not JSON has no reason worth showing. A design that was read and refused does.
        const reason =
            error instanceof Error && !(error instanceof SyntaxError) ? `<div class="pt-2">${escapeHtml(error.message)}.</div>` : '';
        const other = family.id === 'ipv4' ? 'IPv6' : 'IPv4';
        showWarning(
            isOtherFamilyDesign(value)
                ? `<div>That is an ${other} design. Switch to the ${other} calculator at the top of the page and import it there.</div>`
                : `<div>That is not a design exported from this calculator, so nothing was imported.</div>${reason}`,
        );
    }
});

byId('btn_import_export').addEventListener('click', () => {
    byId('importExportArea', HTMLTextAreaElement).value = JSON.stringify(currentDesign(), null, 2);
});

window.addEventListener('popstate', event => {
    writtenState = undefined;
    if (!event.state) return;
    clearTimeout(noteTimeout);
    restoring = true;
    try {
        importDesign(event.state);
        renderTable();
    } finally {
        restoring = false;
    }
});

// An import or a change of mode is not a step in history, so the design in history can be older than the one on
// the page. Leaving the page writes the one on the page, so that Back from another page returns to it.
window.addEventListener('pagehide', () => {
    if (Object.keys(app.tree).length === 0) return;
    const design = currentDesign();
    window.history.replaceState(design, '');
    writtenState = JSON.stringify(design);
});

/** Back from another page, such as the CIDR page, returns to the design that was left. A reload starts again. */
function restoreDesign(): boolean {
    const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (navigation?.type !== 'back_forward' || !window.history.state) return false;
    try {
        importDesign(window.history.state);
        return true;
    } catch (error) {
        console.error('Could not restore the design:', error);
        return false;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const isShareLink = new URLSearchParams(window.location.search).has('c');
    // A reload can bring back text that was typed but never checked. Start from the page's own values instead.
    if (!family.isAddress(networkInput.value) || !family.isPrefix(sizeInput.value)) {
        networkInput.value = networkInput.defaultValue;
        sizeInput.value = sizeInput.defaultValue;
    }
    if (!restoreDesign()) {
        reset();
        window.history.replaceState(currentDesign(), '', window.location.pathname);
    }
    writtenState = undefined;
    if (isShareLink) {
        showWarning(
            '<div>This version of the calculator does not open share links. Ask the sender for the text from Tools, Import / Export instead.</div>',
        );
    }
});

// --- Auto-allocation (IPv4) ------------------------------------------------------------------------------

const requestsArea = byId('subnetRequests', HTMLTextAreaElement);
const allocationResults = byId('allocation_results');

const alertBox = (kind: string, html: string): string => `<div class="alert alert-${kind}">${html}</div>`;
/** A list in an alert, or nothing when there are no items. */
const alertList = (kind: string, heading: string, items: readonly string[]): string =>
    items.length === 0 ? '' : alertBox(kind, `${heading}<ul class="mb-0">${items.map(item => `<li>${item}</li>`).join('')}</ul>`);

/** Swaps the line holding the cursor with its neighbour and keeps the cursor on it. */
function moveLine(step: -1 | 1): void {
    const start = requestsArea.selectionStart;
    const text = requestsArea.value;
    const lines = text.split('\n');
    // The cursor is on the line after the last newline before it
    const current = text.slice(0, start).split('\n').length - 1;

    const line = lines[current];
    const neighbour = lines[current + step];
    if (line === undefined || neighbour === undefined) return;
    lines[current] = neighbour;
    lines[current + step] = line;
    requestsArea.value = lines.join('\n');

    const moved = neighbour.length + 1;
    const position = step === -1 ? Math.max(0, start - moved) : Math.min(text.length, start + moved);
    requestsArea.setSelectionRange(position, position);
    requestsArea.focus();
}

byId('moveLineUp').addEventListener('click', () => moveLine(-1));
byId('moveLineDown').addEventListener('click', () => moveLine(1));

/** The allocation's settings, or the alert that says what is wrong with them. */
function readAllocationRequest(): { padding: number | null; alignTo: number | null; requests: SubnetRequest[] } | string {
    const padding = parseSubnetSize(inputById('reserveSpace').value);
    const alignTo = parseSubnetSize(inputById('futureSubnetSize').value);
    if (padding === 'invalid') return alertBox('danger', 'Invalid padding size. Use empty, 0, /0, or /9 through /32');
    if (alignTo === 'invalid') return alertBox('danger', 'Invalid alignment size. Use empty, 0, /0, or /9 through /32');
    const parsed = parseSubnetRequests(requestsArea.value, byId('sortOrder', HTMLSelectElement).value as SortOrder);
    if (!parsed.ok) return alertList('danger', '<strong>Subnet Requirements Errors:</strong>', parsed.errors.map(escapeHtml));
    if (parsed.requests.length === 0) return alertBox('warning', 'Please enter subnet requirements');
    return { padding, alignTo, requests: parsed.requests };
}

/**
 * Splits down from the base network to one allocation, starting from the place the last one reached instead of
 * searching from the root. Returns the object that holds the allocation's subnet, or undefined when it cannot be
 * reached: then `splitting` is false once the cloud mode's minimum size has been reached and its warning shown.
 */
function splitDownTo(alloc: Allocation, basePrefix: number, state: { splitting: boolean }): SubnetTree | undefined {
    let holder: SubnetTree = app.tree;
    for (let prefix = basePrefix; prefix < alloc.size; prefix++) {
        const cidr = toCidr(family.networkOf(alloc.network, prefix), prefix);
        const node = holder[cidr];
        if (node === undefined) return undefined;
        if (!hasChildren(node)) {
            if (!state.splitting) return undefined;
            // Still unsplit: the cloud mode's minimum size was reached and its warning shown
            state.splitting = splitIn(holder, cidr);
            if (!state.splitting) return undefined;
        }
        holder = node;
    }
    return holder[alloc.cidr] === undefined ? undefined : holder;
}

byId('btn_auto_allocate').addEventListener('click', () => {
    const typedNetwork = networkInput.value;
    const request = readAllocationRequest();
    if (typeof request === 'string') {
        allocationResults.innerHTML = request;
        return;
    }
    if (!validateForm()) {
        showWarning('<div>Please correct the errors in the form!</div>');
        return;
    }
    byId('input_form').classList.add('was-validated');

    // Start from an empty base network, so that allocating twice does not allocate on top of itself
    app.tree = {};
    reset();

    try {
        const basePrefix = typedPrefix();
        const base = toCidr(family.networkOf(typedNetwork, basePrefix), basePrefix);
        const { allocations, errors } = planAllocation(base, request.requests, request);

        let html = '';
        if (allocations.length > 0) {
            html += alertList(
                'success',
                '<h6>Allocated Subnets:</h6>',
                allocations.map(alloc => `<strong>${escapeHtml(alloc.name)}:</strong> ${alloc.cidr}`),
            );
            const state = { splitting: true };
            const holders = allocations.map(alloc => splitDownTo(alloc, basePrefix, state));
            // The requests stay as typed. Writing the spare blocks back would turn them into requests.
            allocations.forEach((alloc, index) => {
                const holder = holders[index];
                if (holder !== undefined) setProperty(holder, alloc.cidr, 'note', alloc.name);
            });
            renderTable();
        }
        html += alertList('danger', '<h6>Errors:</h6>', errors.map(escapeHtml));

        allocationResults.innerHTML = html;
        updateBrowserHistory();
    } catch (error) {
        console.error('Auto-allocation error:', error);
        allocationResults.innerHTML = alertBox(
            'danger',
            `An error occurred during allocation: ${escapeHtml(error instanceof Error ? error.message : String(error))}`,
        );
    }
});

byId('btn_validate_alignment').addEventListener('click', () => {
    // The design's own size: the form can hold one that was typed and never applied
    const analysis = analyzeNetwork(app.tree, app.basePrefix);
    const html = alertBox(
        'info',
        '<h6>Network Analysis:</h6><ul class="mb-0">' +
            `<li><strong>Total Subnets:</strong> ${analysis.totalSubnets}</li>` +
            `<li><strong>Total Allocated:</strong> ${analysis.totalAllocated} addresses (${analysis.utilizationPercent}%)</li>` +
            `<li><strong>Total Available:</strong> ${analysis.totalAvailable} addresses</li>` +
            '</ul>',
    );

    const problems =
        alertList('danger', '<h6>Issues Found:</h6>', analysis.issues.map(escapeHtml)) +
        alertList('warning', '<h6>Gaps Detected:</h6>', analysis.warnings.map(escapeHtml));
    allocationResults.innerHTML = html + (problems || alertBox('success', 'All subnets are properly aligned with no gaps!'));
});
