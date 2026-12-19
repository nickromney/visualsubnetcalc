// Draws the subnet table. Rendering walks the tree once, then changes only the rows that differ from the
// previous render. Code that edits a row in place (note typing, colour clicks) must call forgetRow() on
// it, so that the next render rebuilds the row from the design.

import { byId, escapeHtml, inputById } from './dom.js';
import { cidrParts, type Cidr, type OperatingMode } from './net/family.js';
import { hasChildren, isSubnetKey, type SubnetNode, type SubnetTree } from './design.js';
import { app, family } from './state.js';

/** A split subnet above a row. Its Join cell spans every row beneath it. */
interface Ancestor {
    cidr: Cidr;
    network: string;
    prefix: number;
    leafCount: number;
}

interface Row {
    cidr: Cidr;
    network: string;
    prefix: number;
    depth: number;
    /** Ancestors that start at this row's address, nearest first: their Join cells begin on this row. */
    joins: Ancestor[];
    note: string;
    color: string;
    vlan: string;
}

interface PlacedRow extends Row {
    colspan: number;
    notesWidth: string;
    /** What the row's HTML depends on that patchRow cannot change in place: everything apart from spans, the mode and the additional columns. */
    signature: string;
    tr?: HTMLTableRowElement;
}

/** What a drawn row was built from, so the next render can tell whether it is still right. */
interface RowMemo {
    cidr: Cidr;
    signature: string;
    colspan: number;
    notesWidth: string;
    joinSpans: number[];
    /** Whether the five additional cells were drawn showing. */
    additionalColumns: boolean;
    /** The usable range and host count depend on the mode. */
    mode: OperatingMode;
}

const memos = new WeakMap<Element, RowMemo>();

/** Names for the palette in main.css, shown on hover so that nobody has to tell the colours apart by eye. */
const COLOUR_NAMES: Record<string, string> = {
    // Light theme
    '#ffadad': 'Red', '#ffd6a5': 'Orange', '#fdffb6': 'Yellow', '#caffbf': 'Green', '#9bf6ff': 'Cyan',
    '#a0c4ff': 'Blue', '#bdb2ff': 'Purple', '#ffc6ff': 'Pink', '#e6e6e6': 'Light grey', '#ffffff': 'White',
    // Dark theme
    '#8b3a3a': 'Dark red', '#8b5a2b': 'Brown', '#8b7500': 'Gold', '#2e7d32': 'Dark green', '#006064': 'Teal',
    '#1565c0': 'Dark blue', '#6a1b9a': 'Dark purple', '#880e4f': 'Magenta', '#424242': 'Dark grey', '#616161': 'Grey',
};

export function colourName(hex: string): string {
    return COLOUR_NAMES[hex.toLowerCase()] ?? hex;
}

/** Colours arrive from imports, so only the hex form that the palette writes is accepted. */
export function safeColor(color: string): string {
    return /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color) ? color : '';
}

/** Five columns always show. IP, CIDR, Mask, Type and VLAN are the five that can be added. */
function infoColumnCount(): number {
    return app.additionalColumns ? 10 : 5;
}

export function forgetRow(tr: Element): void {
    memos.delete(tr);
}

function rememberRow(tr: Element, row: PlacedRow, mode: OperatingMode): void {
    memos.set(tr, {
        cidr: row.cidr,
        signature: row.signature,
        colspan: row.colspan,
        notesWidth: row.notesWidth,
        joinSpans: row.joins.map(join => join.leafCount),
        additionalColumns: app.additionalColumns,
        mode,
    });
}

/**
 * Changes the text of a cell that holds only text. Changing the text node keeps its layout object, where
 * setting textContent would replace the node and make the browser build a new one.
 */
function setText(cell: Element, text: string): void {
    const node = cell.firstChild;
    if (node instanceof Text && node === cell.lastChild && text !== '') {
        node.data = text;
    } else {
        cell.textContent = text;
    }
}

/**
 * A kept row can still need new spans, because they depend on the rest of the tree, and new cells for
 * the mode and the additional columns. It ends up as the HTML rowHtml would write.
 */
function patchRow(tr: HTMLTableRowElement, row: PlacedRow, known: RowMemo, mode: OperatingMode): void {
    if (known.mode !== mode) {
        // Of the facts rowHtml draws, only these two take the mode into account
        const facts = family.facts(row.network, row.prefix, mode);
        const usable = tr.querySelector('td.row_usable');
        if (usable && usable.textContent !== facts.usable) setText(usable, facts.usable);
        const hosts = tr.querySelector('td.row_hosts');
        if (hosts && hosts.textContent !== facts.hosts) setText(hosts, facts.hosts);
        known.mode = mode;
    }
    if (known.additionalColumns !== app.additionalColumns) {
        // The same style attribute rowHtml writes, or none at all
        for (const cell of tr.querySelectorAll('td.additional-column')) {
            if (app.additionalColumns) {
                cell.removeAttribute('style');
            } else {
                cell.setAttribute('style', 'display: none;');
            }
        }
        known.additionalColumns = app.additionalColumns;
    }
    if (known.colspan !== row.colspan) {
        const split = tr.querySelector<HTMLTableCellElement>('td.split');
        if (split) split.colSpan = row.colspan;
        known.colspan = row.colspan;
    }
    if (known.notesWidth !== row.notesWidth) {
        const note = tr.querySelector<HTMLTableCellElement>('td.note');
        if (note) note.style.width = row.notesWidth;
        known.notesWidth = row.notesWidth;
    }
    if (row.joins.some((join, index) => join.leafCount !== known.joinSpans[index])) {
        const cells = tr.querySelectorAll<HTMLTableCellElement>('td.join');
        row.joins.forEach((join, index) => {
            const cell = cells[index];
            if (cell) cell.rowSpan = join.leafCount;
        });
        known.joinSpans = row.joins.map(join => join.leafCount);
    }
}

/** Lists the unsplit subnets in table order. */
function collectRows(tree: SubnetTree): { rows: Row[]; maxDepth: number } {
    const rows: Row[] = [];
    const ancestors: Ancestor[] = [];
    let maxDepth = 0;
    const walk = (level: SubnetTree | SubnetNode, depth: number): void => {
        for (const cidr in level) {
            if (!isSubnetKey(cidr)) continue;
            if (depth + 1 > maxDepth) maxDepth = depth + 1;
            const node = level[cidr] as SubnetNode;
            const [network, prefix] = cidrParts(cidr);
            if (hasChildren(node)) {
                const ancestor: Ancestor = { cidr, network, prefix, leafCount: 0 };
                const firstRow = rows.length;
                ancestors.push(ancestor);
                walk(node, depth + 1);
                ancestors.pop();
                ancestor.leafCount = rows.length - firstRow;
            } else {
                const joins: Ancestor[] = [];
                if (prefix > app.basePrefix) {
                    for (let index = ancestors.length - 1; index >= 0; index--) {
                        const ancestor = ancestors[index] as Ancestor;
                        if (ancestor.network !== network) break;
                        joins.push(ancestor);
                    }
                }
                rows.push({ cidr, network, prefix, depth, joins, note: node._note ?? '', color: safeColor(node._color ?? ''), vlan: node._vlan ?? '' });
            }
        }
    };
    walk(tree, 0);
    return { rows, maxDepth };
}

/** A deep tree has many Join columns, so the Note column gives up width to them. */
function notesWidthFor(maxDepth: number): string {
    if (maxDepth > 20) return '10%';
    if (maxDepth > 15) return '15%';
    if (maxDepth > 10) return '20%';
    if (maxDepth > 5) return '25%';
    return '30%';
}

function rowHtml(row: PlacedRow, mode: OperatingMode): string {
    const facts = family.facts(row.network, row.prefix, mode);
    const network = escapeHtml(row.network);
    const prefix = row.prefix;
    const rowId = `row_${network.replace('.', '-')}_${prefix}`;
    const cidr = `${network}/${prefix}`;
    const rowClass = facts.rowClass === '' ? '' : ` class="${facts.rowClass}"`;
    const style = row.color === '' ? '' : ` style="background-color: ${row.color}" title="Colour: ${escapeHtml(colourName(row.color))}"`;
    const hidden = app.additionalColumns ? '' : ' style="display: none;"';
    // cidr.xyz explains IPv4 blocks only
    const address = family.id === 'ipv4'
        ? `<a href="https://cidr.xyz/#${encodeURIComponent(cidr)}" target="_blank" class="text-decoration-underline" data-tooltip="Look up on cidr.xyz">${cidr}</a>`
        : cidr;
    const cell = (header: string, className: string, text: string, attributes = ''): string =>
        `<td data-subnet="${cidr}" aria-labelledby="${rowId} ${header}" class="${className}"${attributes}>${text}</td>`;

    let html =
        `<tr id="${rowId}"${style}${rowClass}  aria-label="${cidr}">` +
        cell('subnetHeader', 'row_address', address) +
        cell('ipHeader', 'row_ip additional-column', network, hidden) +
        cell('cidrHeader', 'row_cidr additional-column', `/${prefix}`, hidden) +
        cell('maskHeader', 'row_mask additional-column', facts.mask, hidden) +
        cell('typeHeader', 'row_type additional-column', facts.typeLabel, hidden) +
        `<td class="row_vlan additional-column"${hidden}><label><input aria-labelledby="${rowId} vlanHeader" type="text" inputmode="numeric" maxlength="4" class="form-control shadow-none p-0" value="${escapeHtml(row.vlan)}"></label></td>` +
        cell('rangeHeader', 'row_range', facts.range) +
        cell('useableHeader', 'row_usable', facts.usable) +
        cell('hostsHeader', 'row_hosts', facts.hosts) +
        `<td class="note" style="width:${row.notesWidth}"><label><input aria-labelledby="${rowId} noteHeader" type="text" class="form-control shadow-none p-0" data-subnet="${cidr}" value="${escapeHtml(row.note)}"></label></td>` +
        `<td data-subnet="${cidr}" aria-labelledby="${rowId} splitHeader" rowspan="1" colspan="${row.colspan}" class="split rotate" data-mutate-verb="split"><span>/${prefix}</span></td>`;
    for (const join of row.joins) {
        const joinCidr = escapeHtml(join.cidr);
        html += `<td aria-label="${joinCidr} Join" rowspan="${join.leafCount}" colspan="1" class="join rotate" data-subnet="${joinCidr}" data-mutate-verb="join"><span>/${join.prefix}</span></td>`;
    }
    return `${html}</tr>`;
}

function setBodyAttribute(name: string, value: string): void {
    if (document.body.getAttribute(name) !== value) document.body.setAttribute(name, value);
}

/** The printed page carries the network as its title and the address it was printed from. */
function updatePrintAttributes(): void {
    const network = inputById('network').value;
    const prefix = inputById('netsize').value;
    if (network && prefix) setBodyAttribute('data-print-title', `${network}/${prefix}`);
    setBodyAttribute('data-print-url', window.location.href);

    let footer = document.querySelector('.print-footer');
    if (!footer) {
        footer = document.createElement('div');
        footer.className = 'print-footer';
        byId('calc').after(footer);
    }
    const footerText = `URL: ${window.location.href}`;
    if (footer.textContent !== footerText) footer.textContent = footerText;
}

export function renderTable(): void {
    const tbody = byId('calcbody');
    const mode = app.mode;
    const { rows, maxDepth } = collectRows(app.tree);
    const notesWidth = notesWidthFor(maxDepth);
    const columns = infoColumnCount();
    app.focusedRow = null;

    const previous = new Map<Cidr, HTMLTableRowElement>();
    for (const tr of tbody.children) {
        const memo = memos.get(tr);
        if (memo && tr instanceof HTMLTableRowElement) previous.set(memo.cidr, tr);
    }

    let reusable = 0;
    const placed = rows.map((row): PlacedRow => {
        const signature = JSON.stringify([row.note, row.color, row.vlan, row.joins.map(join => join.cidr)]);
        const next: PlacedRow = { ...row, colspan: columns + maxDepth - row.depth, notesWidth, signature };
        const tr = previous.get(row.cidr);
        if (tr && memos.get(tr)?.signature === signature) {
            next.tr = tr;
            reusable++;
        }
        return next;
    });

    if (reusable * 2 < placed.length) {
        // Mostly new rows, so one parse of the whole body is cheapest
        tbody.innerHTML = placed.map(row => rowHtml(row, mode)).join('');
        placed.forEach((row, index) => {
            const tr = tbody.children[index];
            if (tr) rememberRow(tr, row, mode);
        });
    } else {
        const kept = new Set<Element>(placed.flatMap(row => (row.tr ? [row.tr] : [])));
        for (const tr of [...tbody.children]) {
            if (!kept.has(tr)) tr.remove();
        }
        let cursor = tbody.firstElementChild;
        for (const row of placed) {
            let tr = row.tr;
            const known = tr && memos.get(tr);
            if (tr && known) {
                patchRow(tr, row, known, mode);
            } else {
                const holder = document.createElement('tbody');
                holder.innerHTML = rowHtml(row, mode);
                tr = holder.firstElementChild as HTMLTableRowElement;
                rememberRow(tr, row, mode);
            }
            if (tr === cursor) {
                cursor = cursor.nextElementSibling;
            } else {
                tbody.insertBefore(tr, cursor);
            }
        }
    }
    updatePrintAttributes();
}
