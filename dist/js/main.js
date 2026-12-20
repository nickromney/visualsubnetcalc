import { analyzeNetwork, parseSubnetRequests, parseSubnetSize, planAllocation } from './allocate.js?v=de8a8717e71a';
import { isVlanId, baseNetworkOf, exportDesign, findParent, fitsSmallestPrefix, hasChildren, isSortedTree, joinSubnet, parseDesign, rebaseTree, removeColors, setProperty, sortTree, splitSubnet, } from './design.js?v=de8a8717e71a';
import { byId, closestTo, escapeHtml, inputById, onMatching } from './dom.js?v=de8a8717e71a';
import { cidrParts, toCidr } from './net/family.js?v=de8a8717e71a';
import { app, family } from './state.js?v=de8a8717e71a';
import { colourName, factsFor, forgetRow, lastJoin, listRows, renderTable } from './table.js?v=de8a8717e71a';
import { closeDialog, hideTooltip, openDialog, showTooltip } from './ui.js?v=de8a8717e71a';
const FEEDBACK_DURATION_MS = 1000;
const FAMILY_NAME = family.id === 'ipv4' ? 'IPv4' : 'IPv6';
const networkInput = inputById('network');
const sizeInput = inputById('netsize');
const calcBody = byId('calcbody');
const typedPrefix = () => parseInt(sizeInput.value, 10);
if (family.id === 'ipv6') {
    for (const [id, label] of [
        ['maskHeader', family.columns.mask],
        ['hostsHeader', family.columns.hosts],
        ['useableHeader', family.columns.usable],
    ]) {
        const heading = byId(id);
        heading.textContent = label;
        heading.setAttribute('aria-label', label);
    }
}
function showWarning(html) {
    byId('notifyModalDescription').innerHTML = html;
    openDialog('notifyModal');
}
const CLOUD_DOCS = {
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
        reservedHref: 'https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-faq#are-there-any-restrictions-on-using-ip-addresses-within-these-subnets',
        sizeHref: 'https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-faq#how-small-and-how-large-can-virtual-networks-and-subnets-be',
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
const docLink = (href, text) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
function smallestSizeMessage(mode) {
    const smallest = family.smallestPrefix(mode);
    if (mode === 'Standard') {
        return `The minimum size for an ${FAMILY_NAME} subnet is /${smallest}.<br/><br/>More Information:<br/>${docLink('https://en.wikipedia.org/wiki/Classless_Inter-Domain_Routing', 'Wikipedia - Classless Inter-Domain Routing')}`;
    }
    const docs = CLOUD_DOCS[mode];
    return `The minimum IPv4 subnet size for ${docs.name} is /${smallest}.<br/><br/>More Information:<br/>${docLink(docs.sizeHref, docs.sizeTitle)}`;
}
function tooSmallForModeMessage(mode) {
    const docs = CLOUD_DOCS[mode];
    return `One or more subnets are smaller than the minimum allowed for ${docs.name}.<br/>The smallest size allowed is /${family.smallestPrefix(mode)}.<br/>See: ${docLink(docs.sizeHref, docs.sizeTitle)}`;
}
function showUsableHeading(mode) {
    const heading = byId('useableHeader');
    if (mode === 'Standard') {
        heading.textContent = family.columns.usable;
        return;
    }
    const docs = CLOUD_DOCS[mode];
    heading.innerHTML = `Usable IPs (<a href="${docs.reservedHref}" target="_blank" rel="noopener noreferrer" class="cloud-mode-link" data-tooltip="${docs.name} reserves ${docs.reserved} addresses in each subnet for platform use. Click to navigate to the ${docs.name} documentation.">${docs.name}</a>)`;
}
const modeMenuItem = (mode) => byId(`dropdown_${mode.toLowerCase()}`);
function switchMode(mode) {
    if (mode !== 'Standard' && !fitsSmallestPrefix(app.tree, family.smallestPrefix(mode))) {
        showWarning(`<div>${tooSmallForModeMessage(mode)}</div>`);
        return false;
    }
    renderTable();
    showUsableHeading(mode);
    sizeInput.setAttribute('pattern', family.prefixPattern(mode));
    byId('input_form').classList.remove('was-validated');
    for (const known of family.modes)
        modeMenuItem(known).classList.toggle('active', known === mode);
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
networkInput.addEventListener('paste', event => {
    const pasted = (event.clipboardData?.getData('text') ?? '').trim();
    if (!pasted.includes('/'))
        return;
    const [network = '', size = ''] = pasted.split('/', 2).map(part => part.trim());
    if (!network || !size)
        return;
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
function fieldError(input) {
    const value = input.value;
    if (input === networkInput) {
        if (value === '')
            return 'Please enter a network';
        return family.isAddress(value) ? '' : `Must be a valid ${FAMILY_NAME} Address`;
    }
    if (value === '')
        return 'Please enter a network size';
    if (new RegExp(family.prefixPattern(app.mode)).test(value))
        return '';
    const prefix = app.mode === 'Standard' ? '' : `${CLOUD_DOCS[app.mode].name} Mode - `;
    return `${prefix}Smallest size is /${family.smallestPrefix(app.mode)}`;
}
function validateField(input) {
    const error = fieldError(input);
    input.classList.toggle('error', error !== '');
    input.setAttribute('aria-invalid', String(error !== ''));
    input.setCustomValidity(error);
    if (error) {
        showTooltip(input, error, 'tooltip-error');
    }
    else {
        hideTooltip(input);
    }
    return error === '';
}
function validateForm() {
    return [networkInput, sizeInput].map(validateField).every(Boolean);
}
for (const input of [networkInput, sizeInput]) {
    input.addEventListener('input', () => {
        byId('input_form').classList.add('was-validated');
        if (input.classList.contains('error'))
            validateField(input);
    });
    input.addEventListener('focusout', () => validateField(input));
    input.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || event.isComposing)
            return;
        event.preventDefault();
        input.blur();
        byId('btn_go').click();
    });
}
function reset() {
    showUsableHeading(app.mode);
    const typed = networkInput.value;
    const prefix = typedPrefix();
    const rootNetwork = family.networkOf(typed, prefix);
    if (family.canonical(typed) !== rootNetwork) {
        showWarning(`<div>Your network input is not on a network boundary for this network size. It has been automatically changed:</div><div class="font-monospace pt-2">${escapeHtml(typed)} -> ${rootNetwork}</div>`);
    }
    networkInput.value = rootNetwork;
    const rootCidr = toCidr(rootNetwork, prefix);
    const current = baseNetworkOf(app.tree);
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
    }
    else {
        showWarning('<div>Please correct the errors in the form!</div>');
    }
});
let treeInOrder = null;
function split(network) {
    const parent = findParent(family, app.tree, network);
    if (parent !== null)
        splitIn(parent, network);
}
function splitIn(parent, network) {
    treeInOrder = null;
    if (cidrParts(network)[1] < family.smallestPrefix(app.mode)) {
        splitSubnet(family, parent, network);
        return true;
    }
    showWarning(`<div>${smallestSizeMessage(app.mode)}</div>`);
    return false;
}
function join(network) {
    const parent = findParent(family, app.tree, network);
    if (parent === null)
        return;
    treeInOrder = null;
    joinSubnet(parent, network);
}
function setSubnetProperty(network, property, value) {
    const parent = findParent(family, app.tree, network);
    if (parent !== null)
        setProperty(parent, network, property, value);
}
const subnetOf = (element) => (element.dataset['subnet'] ?? '');
onMatching(calcBody, 'click', 'td.split,td.join', cell => {
    if (cell.dataset['mutateVerb'] === 'split') {
        split(subnetOf(cell));
    }
    else {
        join(subnetOf(cell));
    }
    renderTable();
    updateBrowserHistory();
});
let noteTimeout;
let restoring = false;
onMatching(calcBody, 'input', 'td.note input, td.row_vlan input', input => {
    const row = input.closest('tr');
    if (row)
        forgetRow(row);
});
onMatching(calcBody, 'focusout', 'td.row_vlan input', input => {
    const typed = input.value.trim();
    if (restoring)
        return;
    const valid = typed === '' || isVlanId(typed);
    input.classList.toggle('is-invalid', !valid);
    input.title = valid ? '' : 'A VLAN ID is a number from 1 to 4094';
    if (!valid)
        return;
    input.value = typed;
    setSubnetProperty((input.closest('tr')?.getAttribute('aria-label') ?? ''), 'vlan', typed);
    updateBrowserHistory();
});
onMatching(calcBody, 'keyup', 'td.note input', input => {
    clearTimeout(noteTimeout);
    noteTimeout = window.setTimeout(() => {
        if (!input.isConnected)
            return;
        setSubnetProperty(subnetOf(input), 'note', input.value);
        updateBrowserHistory();
    }, FEEDBACK_DURATION_MS);
});
onMatching(calcBody, 'focusout', 'td.note input', input => {
    clearTimeout(noteTimeout);
    if (restoring)
        return;
    setSubnetProperty(subnetOf(input), 'note', input.value);
    updateBrowserHistory();
});
onMatching(calcBody, 'keydown', '.note input, .row_vlan input', (input, event) => {
    const column = input.closest('td')?.classList.contains('row_vlan') ? '.row_vlan input' : '.note input';
    const moves = event.key === 'ArrowUp' || event.key === 'ArrowDown' || (event.key === 'Tab' && column === '.note input');
    if (!moves)
        return;
    event.preventDefault();
    const row = input.closest('tr');
    const next = event.key === 'ArrowUp' ? row?.previousElementSibling : row?.nextElementSibling;
    const nextInput = next?.querySelector(column);
    if (nextInput) {
        nextInput.focus();
        nextInput.select();
    }
});
onMatching(document, 'click', '#calcbody tr', row => {
    app.focusedRow = row;
});
document.addEventListener('keydown', event => {
    if (closestTo(event, 'input, textarea, select'))
        return;
    if (document.querySelector('dialog[open]'))
        return;
    if (app.focusedRow && !document.body.contains(app.focusedRow))
        app.focusedRow = null;
    switch (event.key?.toLowerCase()) {
        case 'enter': {
            const splitCell = app.focusedRow?.querySelector('td.split[data-mutate-verb="split"]');
            if (splitCell) {
                splitCell.click();
                event.preventDefault();
            }
            break;
        }
        case 'escape': {
            const joinCell = [
                ...(app.focusedRow?.querySelectorAll('td.join[data-mutate-verb="join"]:not(.carried)') ?? []),
            ].at(-1);
            const subnet = joinCell ? subnetOf(joinCell) : lastJoin();
            if (subnet !== undefined) {
                join(subnet);
                renderTable();
                updateBrowserHistory();
                event.preventDefault();
            }
            break;
        }
        case 'c': {
            if (!event.ctrlKey && !event.metaKey) {
                byId('copyTable').click();
                event.preventDefault();
            }
            break;
        }
    }
});
let pickedColour = null;
let colourTarget = null;
function rgba2hex(rgba) {
    const channels = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*(\d+\.{0,1}\d*))?\)$/.exec(rgba);
    if (channels === null)
        return '';
    const [, red = '0', green = '0', blue = '0', alpha] = channels;
    const hex = (value) => value.toString(16).padStart(2, '0');
    return `#${hex(Number(red))}${hex(Number(green))}${hex(Number(blue))}${alpha === undefined ? '' : hex(Math.round(parseFloat(alpha) * 255))}`;
}
const swatches = () => document.querySelectorAll('[id^="palette_picker_"]');
const swatchColour = (swatch) => rgba2hex(getComputedStyle(swatch).backgroundColor);
const rowSubnet = (row) => row?.querySelector('.row_address')?.dataset['subnet'];
function paintRow(row, colour) {
    const subnet = rowSubnet(row);
    if (subnet === undefined)
        return;
    setSubnetProperty(subnet, 'color', colour);
    row.style.backgroundColor = colour;
    row.title = `Colour: ${colourName(colour)}`;
    forgetRow(row);
    updateBrowserHistory();
}
function setColourTarget(row) {
    colourTarget?.classList.remove('colour-target');
    colourTarget = row;
    colourTarget?.classList.add('colour-target');
}
function showColouring() {
    const open = !byId('color_palette').classList.contains('d-none');
    if (colourTarget && !colourTarget.isConnected)
        setColourTarget(null);
    const subnet = rowSubnet(colourTarget);
    for (const swatch of swatches()) {
        swatch.setAttribute('aria-pressed', String(pickedColour !== null && swatchColour(swatch) === pickedColour));
    }
    document.body.classList.toggle('choosing-colour', open);
    const hint = byId('colour_hint');
    hint.classList.toggle('d-none', !open);
    if (pickedColour !== null && subnet) {
        hint.textContent = `${subnet} is now ${colourName(pickedColour)}. Pick another colour, or click other rows to colour them too.`;
    }
    else if (pickedColour !== null) {
        hint.textContent = `${colourName(pickedColour)} picked. Click a row to colour it.`;
    }
    else if (subnet) {
        hint.textContent = `Pick a colour for ${subnet}, or click a different row.`;
    }
    else {
        hint.textContent = 'Pick a colour, then click a row.';
    }
}
function nameSwatches() {
    for (const swatch of swatches()) {
        const hex = swatchColour(swatch);
        swatch.title = colourName(hex);
        if (swatch.getAttribute('aria-pressed') === 'true')
            pickedColour = hex;
    }
    showColouring();
}
byId('color_palette').addEventListener('click', event => {
    const swatch = closestTo(event, '[id^="palette_picker_"]');
    if (!swatch)
        return;
    pickedColour = swatchColour(swatch);
    if (colourTarget?.isConnected)
        paintRow(colourTarget, pickedColour);
    showColouring();
});
calcBody.addEventListener('click', event => {
    if (closestTo(event, 'a, .split, .join'))
        return;
    const row = closestTo(event, 'tr');
    if (!row || row.classList.contains('spacer'))
        return;
    if (pickedColour === null) {
        setColourTarget(row);
    }
    else {
        setColourTarget(null);
        paintRow(row, pickedColour);
    }
    showColouring();
});
function setPaletteOpen(open) {
    byId('color_palette').classList.toggle('d-none', !open);
    byId('colors_word_close').classList.toggle('d-none', !open);
    byId('colors_word_open').classList.toggle('d-none', open);
    if (!open)
        pickedColour = null;
    showColouring();
}
byId('colors_word_open').addEventListener('click', () => setPaletteOpen(true));
byId('colors_word_close').addEventListener('click', () => setPaletteOpen(false));
byId('reset_colors').addEventListener('click', event => {
    removeColors(app.tree);
    renderTable();
    updateBrowserHistory();
    const label = event.currentTarget.querySelector('span');
    if (!label)
        return;
    label.textContent = 'Reset!';
    setTimeout(() => {
        label.textContent = 'Reset';
    }, FEEDBACK_DURATION_MS);
});
nameSwatches();
new MutationObserver(nameSwatches).observe(document.documentElement, { attributeFilter: ['data-bs-theme'] });
byId('toggleColumns').addEventListener('click', event => {
    const show = !app.additionalColumns;
    app.additionalColumns = show;
    document.querySelectorAll('#calc thead .additional-column').forEach(cell => {
        cell.style.display = show ? '' : 'none';
    });
    event.currentTarget.innerHTML = `<i class="bi bi-table"></i> ${show ? 'Hide' : 'Show'} Additional Columns`;
    document.body.classList.toggle('show-additional-columns', show);
    document.getElementById('landscape-print-style')?.remove();
    if (show) {
        document.head.insertAdjacentHTML('beforeend', '<style id="landscape-print-style">@page { size: landscape; }</style>');
    }
    renderTable();
});
let splitJoinVisible = true;
byId('toggleSplitJoin').addEventListener('click', event => {
    splitJoinVisible = !splitJoinVisible;
    byId('calc').classList.toggle('split-join-hidden', !splitJoinVisible);
    const heading = byId('splitHeader').parentElement;
    if (heading)
        heading.style.display = splitJoinVisible ? '' : 'none';
    event.currentTarget.innerHTML = splitJoinVisible
        ? '<i class="bi bi-arrows-expand"></i> Hide Split/Join'
        : '<i class="bi bi-arrows-collapse"></i> Show Split/Join';
    renderTable();
});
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
const cellInput = (row, selector) => row.querySelector(selector)?.querySelector('input');
function copiedRow(network, prefix, facts, note, vlan) {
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
const describeSubnet = (network, prefix, note, vlan = '') => copiedRow(network, prefix, factsFor(network, prefix, app.mode), note, vlan);
const copiedCells = (row) => [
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
function captureRows() {
    const typed = new Map();
    for (const row of calcBody.children) {
        const subnet = row.getAttribute('aria-label');
        if (subnet)
            typed.set(subnet, { note: cellInput(row, '.note')?.value, vlan: cellInput(row, '.row_vlan')?.value.trim() });
    }
    return listRows().map(row => {
        const fields = typed.get(row.cidr);
        return describeSubnet(row.network, row.prefix, fields?.note ?? row.note, fields?.vlan ?? row.vlan);
    });
}
function htmlTable(lines) {
    const [header = '', ...body] = lines;
    const cells = (line, tag) => line
        .split('\t')
        .map(cell => `<${tag}>${escapeHtml(cell)}</${tag}>`)
        .join('');
    return `<table><thead><tr>${cells(header, 'th')}</tr></thead><tbody>${body.map(line => `<tr>${cells(line, 'td')}</tr>`).join('')}</tbody></table>`;
}
async function copyRows(lines, button) {
    if (!navigator.clipboard) {
        showWarning('<div class="alert alert-warning">Your browser does not support clipboard access. Please use Ctrl+C/Cmd+C to copy.</div>');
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
        }
        catch {
            await navigator.clipboard.writeText(text);
        }
    }
    catch (error) {
        console.error('Failed to copy: ', error);
        showWarning('<div class="alert alert-danger">Failed to copy to clipboard. Please try again.</div>');
        return;
    }
    if (button.dataset['copied'])
        return;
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
    const parent = baseNetworkOf(app.tree);
    const rows = captureRows();
    if (parent === undefined || rows.length === 0) {
        showWarning('<div class="alert alert-danger">No network to copy. Please calculate a network first.</div>');
        return;
    }
    const lines = [COPY_HEADERS.join('\t')];
    const [only] = rows;
    if (rows.length === 1 && only?.subnet === parent) {
        if (only.note === '')
            only.note = 'Parent Network';
    }
    else {
        lines.push(copiedCells(describeSubnet(...cidrParts(parent), 'Parent Network')).join('\t'));
    }
    for (const row of rows)
        lines.push(copiedCells(row).join('\t'));
    void copyRows(lines, event.currentTarget);
});
const mirrorInput = inputById('mirrorNetwork');
function mirrorHint() {
    return `Enter the base network for the mirror (must use same CIDR size as original - /${sizeInput.value})`;
}
function mirrorError(value) {
    const prefix = typedPrefix();
    if (!family.isAddress(value))
        return 'Invalid IP address format';
    if (family.networkOf(value, prefix) !== family.canonical(value))
        return `Network must be aligned to /${prefix} boundary`;
    return '';
}
mirrorInput.addEventListener('input', () => {
    const value = mirrorInput.value.trim();
    const isEmpty = value === '';
    const error = mirrorError(value);
    const invalid = !isEmpty && error !== '';
    mirrorInput.classList.toggle('is-valid', !isEmpty && !error);
    mirrorInput.classList.toggle('is-invalid', invalid);
    byId('copySourceAndMirror', HTMLButtonElement).disabled = isEmpty || error !== '';
    byId('confirmMirror', HTMLButtonElement).disabled = isEmpty || error !== '';
    const hint = byId('mirrorSizeHint');
    hint.classList.toggle('text-danger', invalid);
    hint.classList.toggle('text-muted', !invalid);
    hint.textContent = invalid ? error : mirrorHint();
});
function checkedMirrorBase() {
    const mirrorBase = mirrorInput.value.trim();
    if (!mirrorBase) {
        alert('Please enter a mirror network base address');
        return null;
    }
    if (!family.isAddress(mirrorBase)) {
        alert(family.id === 'ipv4'
            ? 'Please enter a valid IPv4 address (e.g., 10.200.0.0)'
            : 'Please enter a valid IPv6 address (e.g., 2001:db8:1::)');
        return null;
    }
    if (mirrorError(mirrorBase) !== '') {
        alert(`Mirror network must be aligned to /${typedPrefix()} boundary`);
        return null;
    }
    return family.canonical(mirrorBase);
}
function mirrorRows(source, sourceBase, mirrorBase) {
    return source.map(row => {
        const [network, prefix] = cidrParts(family.rebase(row.subnet, sourceBase, mirrorBase));
        return describeSubnet(network, prefix, row.note, row.vlan);
    });
}
byId('generateMirror').addEventListener('click', () => {
    const base = baseNetworkOf(app.tree);
    if (base === undefined) {
        showWarning('<div class="alert alert-danger">No network to mirror. Please calculate a network first.</div>');
        return;
    }
    const [network, prefix] = cidrParts(base);
    networkInput.value = network;
    sizeInput.value = String(prefix);
    validateForm();
    byId('sourceNetworkDisplay').textContent = base;
    mirrorInput.value = family.suggestMirror(network, prefix);
    openDialog('mirrorModal');
    mirrorInput.dispatchEvent(new Event('input'));
});
byId('copySourceAndMirror').addEventListener('click', event => {
    const sourceLabel = inputById('sourceLabel').value.trim() || 'Blue';
    const mirrorLabel = inputById('mirrorLabel').value.trim() || 'Green';
    const mirrorBase = checkedMirrorBase();
    if (mirrorBase === null)
        return;
    const prefix = typedPrefix();
    const sourceRows = captureRows();
    const lines = [['Source/Mirror', ...COPY_HEADERS].join('\t')];
    const add = (label, network, rows) => {
        for (const row of [describeSubnet(network, prefix, 'Parent Network'), ...rows]) {
            lines.push([label, ...copiedCells(row)].join('\t'));
        }
    };
    add(sourceLabel, networkInput.value, sourceRows);
    add(mirrorLabel, mirrorBase, mirrorRows(sourceRows, toCidr(networkInput.value, prefix), toCidr(mirrorBase, prefix)));
    void copyRows(lines, event.currentTarget);
});
byId('confirmMirror').addEventListener('click', () => {
    const mirrorBase = checkedMirrorBase();
    if (mirrorBase === null)
        return;
    const prefix = typedPrefix();
    networkInput.value = mirrorBase;
    sizeInput.value = String(prefix);
    app.tree = rebaseTree(family, app.tree, toCidr(mirrorBase, prefix));
    renderTable();
    updateBrowserHistory();
    closeDialog('mirrorModal');
});
function currentDesign() {
    if (app.tree !== treeInOrder && !isSortedTree(family, app.tree))
        app.tree = sortTree(family, app.tree);
    treeInOrder = app.tree;
    return exportDesign(app.tree, app.mode);
}
let writtenState;
function updateBrowserHistory() {
    const design = currentDesign();
    const text = JSON.stringify(design);
    let empty = false;
    if (writtenState === undefined) {
        const state = window.history.state;
        writtenState = JSON.stringify(state);
        empty = !state;
    }
    if (writtenState === text)
        return;
    if (empty) {
        window.history.replaceState(design, '');
    }
    else {
        window.history.pushState(design, '', window.location.pathname);
    }
    writtenState = text;
}
function importDesign(value) {
    const design = parseDesign(family, value);
    const [network, prefix] = cidrParts(design.base_network);
    networkInput.value = network;
    sizeInput.value = String(prefix);
    app.basePrefix = prefix;
    app.tree = design.subnets;
    app.mode = design.operating_mode ?? 'Standard';
    switchMode(app.mode);
}
function isOtherFamilyDesign(value) {
    const base = typeof value === 'object' && value !== null && 'base_network' in value ? value.base_network : undefined;
    return typeof base === 'string' && base.includes(':') !== (family.id === 'ipv6');
}
byId('importBtn').addEventListener('click', () => {
    let value;
    try {
        value = JSON.parse(byId('importExportArea', HTMLTextAreaElement).value);
        importDesign(value);
    }
    catch (error) {
        console.error('Import failed:', error);
        const reason = error instanceof Error && !(error instanceof SyntaxError) ? `<div class="pt-2">${escapeHtml(error.message)}.</div>` : '';
        showWarning(isOtherFamilyDesign(value)
            ? `<div>That is an ${family.id === 'ipv4' ? 'IPv6' : 'IPv4'} design. Switch to the ${family.id === 'ipv4' ? 'IPv6' : 'IPv4'} calculator at the top of the page and import it there.</div>`
            : `<div>That is not a design exported from this calculator, so nothing was imported.</div>${reason}`);
    }
});
byId('btn_import_export').addEventListener('click', () => {
    byId('importExportArea', HTMLTextAreaElement).value = JSON.stringify(currentDesign(), null, 2);
});
window.addEventListener('popstate', event => {
    writtenState = undefined;
    if (!event.state)
        return;
    clearTimeout(noteTimeout);
    restoring = true;
    try {
        importDesign(event.state);
        renderTable();
    }
    finally {
        restoring = false;
    }
});
window.addEventListener('pagehide', () => {
    if (Object.keys(app.tree).length === 0)
        return;
    const design = currentDesign();
    window.history.replaceState(design, '');
    writtenState = JSON.stringify(design);
});
document.addEventListener('DOMContentLoaded', () => {
    const isShareLink = new URLSearchParams(window.location.search).has('c');
    if (!family.isAddress(networkInput.value) || !family.isPrefix(sizeInput.value)) {
        networkInput.value = networkInput.defaultValue;
        sizeInput.value = sizeInput.defaultValue;
    }
    const [navigation] = performance.getEntriesByType('navigation');
    let restored = false;
    if (navigation?.type === 'back_forward' && window.history.state) {
        try {
            importDesign(window.history.state);
            restored = true;
        }
        catch (error) {
            console.error('Could not restore the design:', error);
        }
    }
    if (!restored) {
        reset();
        window.history.replaceState(currentDesign(), '', window.location.pathname);
    }
    writtenState = undefined;
    if (isShareLink) {
        showWarning('<div>This version of the calculator does not open share links. Ask the sender for the text from Tools, Import / Export instead.</div>');
    }
});
const requestsArea = byId('subnetRequests', HTMLTextAreaElement);
const allocationResults = byId('allocation_results');
const alertBox = (kind, html) => `<div class="alert alert-${kind}">${html}</div>`;
const alertList = (kind, heading, items) => alertBox(kind, `${heading}<ul class="mb-0">${items.map(item => `<li>${item}</li>`).join('')}</ul>`);
function moveLine(step) {
    const start = requestsArea.selectionStart;
    const text = requestsArea.value;
    const lines = text.split('\n');
    let current = 0;
    let charCount = 0;
    for (const [index, line] of lines.entries()) {
        if (charCount + line.length >= start) {
            current = index;
            break;
        }
        charCount += line.length + 1;
    }
    const line = lines[current];
    const neighbour = lines[current + step];
    if (line === undefined || neighbour === undefined)
        return;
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
byId('btn_auto_allocate').addEventListener('click', () => {
    const typedNetwork = networkInput.value;
    const padding = parseSubnetSize(inputById('reserveSpace').value);
    const alignTo = parseSubnetSize(inputById('futureSubnetSize').value);
    if (padding === 'invalid') {
        allocationResults.innerHTML = alertBox('danger', 'Invalid padding size. Use empty, 0, /0, or /9 through /32');
        return;
    }
    if (alignTo === 'invalid') {
        allocationResults.innerHTML = alertBox('danger', 'Invalid alignment size. Use empty, 0, /0, or /9 through /32');
        return;
    }
    const parsed = parseSubnetRequests(requestsArea.value, byId('sortOrder', HTMLSelectElement).value);
    if (!parsed.ok) {
        allocationResults.innerHTML = alertList('danger', '<strong>Subnet Requirements Errors:</strong>', parsed.errors.map(escapeHtml));
        return;
    }
    if (parsed.requests.length === 0) {
        allocationResults.innerHTML = alertBox('warning', 'Please enter subnet requirements');
        return;
    }
    if (!validateForm()) {
        showWarning('<div>Please correct the errors in the form!</div>');
        return;
    }
    byId('input_form').classList.add('was-validated');
    app.tree = {};
    reset();
    try {
        const basePrefix = typedPrefix();
        const base = toCidr(family.networkOf(typedNetwork, basePrefix), basePrefix);
        const { allocations, errors } = planAllocation(base, parsed.requests, {
            padding,
            alignTo,
            alignLargeOnly: inputById('alignLargeOnly').checked,
        });
        let html = '';
        if (allocations.length > 0) {
            html += alertList('success', '<h6>Allocated Subnets:</h6>', allocations.map(alloc => `<strong>${escapeHtml(alloc.name)}:</strong> ${alloc.cidr}`));
            const holders = [];
            let splitting = true;
            for (const [index, alloc] of allocations.entries()) {
                let holder = app.tree;
                for (let prefix = basePrefix; prefix <= alloc.size; prefix++) {
                    const cidr = prefix === alloc.size ? alloc.cidr : toCidr(family.networkOf(alloc.network, prefix), prefix);
                    const node = holder[cidr];
                    if (node === undefined)
                        break;
                    if (prefix === alloc.size) {
                        holders[index] = holder;
                        break;
                    }
                    if (!hasChildren(node)) {
                        if (!splitting)
                            break;
                        if (!splitIn(holder, cidr)) {
                            splitting = false;
                            break;
                        }
                    }
                    holder = node;
                }
            }
            for (const [index, alloc] of allocations.entries()) {
                const holder = holders[index];
                if (holder !== undefined)
                    setProperty(holder, alloc.cidr, 'note', alloc.name);
            }
            renderTable();
        }
        if (errors.length > 0)
            html += alertList('danger', '<h6>Errors:</h6>', errors.map(escapeHtml));
        allocationResults.innerHTML = html;
        updateBrowserHistory();
    }
    catch (error) {
        console.error('Auto-allocation error:', error);
        allocationResults.innerHTML = alertBox('danger', `An error occurred during allocation: ${escapeHtml(error instanceof Error ? error.message : String(error))}`);
    }
});
byId('btn_validate_alignment').addEventListener('click', () => {
    const analysis = analyzeNetwork(app.tree, app.basePrefix);
    let html = alertBox('info', '<h6>Network Analysis:</h6><ul class="mb-0">' +
        `<li><strong>Total Subnets:</strong> ${analysis.totalSubnets}</li>` +
        `<li><strong>Total Allocated:</strong> ${analysis.totalAllocated} addresses (${analysis.utilizationPercent}%)</li>` +
        `<li><strong>Total Available:</strong> ${analysis.totalAvailable} addresses</li>` +
        '</ul>');
    if (analysis.issues.length === 0 && analysis.warnings.length === 0) {
        html += alertBox('success', 'All subnets are properly aligned with no gaps!');
    }
    if (analysis.issues.length > 0)
        html += alertList('danger', '<h6>Issues Found:</h6>', analysis.issues.map(escapeHtml));
    if (analysis.warnings.length > 0)
        html += alertList('warning', '<h6>Gaps Detected:</h6>', analysis.warnings.map(escapeHtml));
    allocationResults.innerHTML = html;
});
