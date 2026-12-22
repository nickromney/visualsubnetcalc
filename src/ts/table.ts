// Draws the subnet table. Rendering walks the tree once, then changes only the rows that differ from the
// previous render. Code that edits a row in place (note typing, colour clicks) must call forgetRow() on
// it, so that the next render rebuilds the row from the design.
//
// A large design is drawn a window at a time: the rows on screen and some either side, with one empty row
// above and one below standing in for the rest. Column widths come from the whole design, so they do not
// change as the window moves.
//
// On a narrow screen the table is drawn as a list (main.css, "A phone"): each row is a block with its own
// Split button and one Join button, which joins the subnet the row is in. The rows have the same cells, apart
// from the Join cells, so the rest of the page finds them the same way.

import { byId, escapeHtml, inputById } from './dom.js';
import { cidrParts, type Cidr, type OperatingMode, type SubnetFacts } from './net/family.js';
import { hasChildren, isSubnetKey, type SubnetNode, type SubnetTree } from './design.js';
import { app, family } from './state.js';

/** A split subnet above a row. Its Join cell spans every row beneath it. */
interface Ancestor {
    cidr: Cidr;
    prefix: number;
    /** The split subnet this one is inside. */
    parent: Ancestor | null;
    firstRow: number;
    leafCount: number;
}

/** An unsplit subnet: one row of the table, drawn or not. */
export interface TableRow {
    cidr: Cidr;
    network: string;
    prefix: number;
    depth: number;
    /** The nearest split subnet above this row. */
    parent: Ancestor | null;
    note: string;
    color: string;
    vlan: string;
}

/** A Join cell on a drawn row. */
interface JoinCell {
    cidr: Cidr;
    prefix: number;
    /** How many drawn rows the cell covers. */
    span: number;
    /** True when the subnet starts on a row above the drawn ones, so its cell is carried down to the first of them. */
    carried: boolean;
}

interface PlacedRow extends TableRow {
    joins: JoinCell[];
    colspan: number;
    /** The note, colour and VLAN ID: what the row's HTML depends on that patchRow cannot change in place. */
    signature: string;
    /** Which subnets have a Join cell on the row. patchRow changes how far a cell spans, not which cells there are. */
    joinKey: string;
    tr?: HTMLTableRowElement;
}

/** What a drawn row was built from, so the next render can tell whether it is still right. */
interface RowMemo {
    cidr: Cidr;
    /** null once the row has been edited in place: it then shows the design, or text still being typed, but not as rowHtml would write it. */
    signature: string | null;
    joinKey: string;
    colspan: number;
    joinSpans: number[];
    /** Whether the five additional cells were drawn. */
    additionalColumns: boolean;
    /** Whether the row was drawn for the list a narrow screen shows. */
    compact: boolean;
    /** How deep the row is in the design, which the list marks. */
    depth: number;
    /** The usable range and host count depend on the mode. */
    mode: OperatingMode;
}

const memos = new WeakMap<Element, RowMemo>();

/** Names for the palette in main.css, shown on hover so that nobody has to tell the colours apart by eye. */
const COLOUR_NAMES: Record<string, string> = {
    // Light theme
    '#ffadad': 'Red',
    '#ffd6a5': 'Orange',
    '#fdffb6': 'Yellow',
    '#caffbf': 'Green',
    '#9bf6ff': 'Cyan',
    '#a0c4ff': 'Blue',
    '#bdb2ff': 'Purple',
    '#ffc6ff': 'Pink',
    '#e6e6e6': 'Light grey',
    '#ffffff': 'White',
    // Dark theme
    '#8b3a3a': 'Dark red',
    '#8b5a2b': 'Brown',
    '#8b7500': 'Gold',
    '#2e7d32': 'Dark green',
    '#006064': 'Teal',
    '#1565c0': 'Dark blue',
    '#6a1b9a': 'Dark purple',
    '#880e4f': 'Magenta',
    '#424242': 'Dark grey',
    '#616161': 'Grey',
};

export function colourName(hex: string): string {
    return COLOUR_NAMES[hex.toLowerCase()] ?? hex;
}

/** Colours arrive from imports, so only the hex form that the palette writes is accepted. */
export function safeColor(color: string): string {
    return /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color) ? color : '';
}

export function forgetRow(tr: Element): void {
    const memo = memos.get(tr);
    if (memo) memo.signature = null;
}

function rememberRow(tr: Element, row: PlacedRow, mode: OperatingMode, signature: string | null = row.signature): void {
    memos.set(tr, {
        cidr: row.cidr,
        signature,
        joinKey: row.joinKey,
        colspan: row.colspan,
        joinSpans: row.joins.map(join => join.span),
        additionalColumns: app.additionalColumns,
        compact: drawn.compact,
        depth: row.depth,
        mode,
    });
}

// --- Facts -----------------------------------------------------------------------------------------------

const FACTS_LIMIT = 131072;
const knownFacts = new Map<string, SubnetFacts>();

/** family.facts, remembered: column widths and copying need the facts of every row, drawn or not. */
export function factsFor(network: string, prefix: number, mode: OperatingMode): SubnetFacts {
    const key = `${mode} ${network}/${prefix}`;
    let facts = knownFacts.get(key);
    if (facts === undefined) {
        if (knownFacts.size >= FACTS_LIMIT) knownFacts.clear();
        facts = family.facts(network, prefix, mode);
        knownFacts.set(key, facts);
    }
    return facts;
}

// --- Rows ------------------------------------------------------------------------------------------------

/** Lists the unsplit subnets in table order. */
function collectRows(tree: SubnetTree): { rows: TableRow[]; maxDepth: number } {
    const rows: TableRow[] = [];
    let maxDepth = 0;
    const walk = (level: SubnetTree | SubnetNode, depth: number, parent: Ancestor | null): void => {
        for (const cidr in level) {
            if (!isSubnetKey(cidr)) continue;
            maxDepth = Math.max(maxDepth, depth + 1);
            const node = level[cidr] as SubnetNode;
            const [network, prefix] = cidrParts(cidr);
            if (hasChildren(node)) {
                const ancestor: Ancestor = { cidr, prefix, parent, firstRow: rows.length, leafCount: 0 };
                walk(node, depth + 1, ancestor);
                ancestor.leafCount = rows.length - ancestor.firstRow;
            } else {
                rows.push({
                    cidr,
                    network,
                    prefix,
                    depth,
                    parent,
                    note: node._note ?? '',
                    color: safeColor(node._color ?? ''),
                    vlan: node._vlan ?? '',
                });
            }
        }
    };
    walk(tree, 0, null);
    return { rows, maxDepth };
}

/** Every row of the design, in table order, whether or not it is drawn. */
export function listRows(): readonly TableRow[] {
    return collectRows(app.tree).rows;
}

/** The subnet the last Join cell of the whole table belongs to: what Escape joins when no row is chosen. */
export function lastJoin(): Cidr | undefined {
    const { rows } = collectRows(app.tree);
    for (let index = rows.length - 1; index >= 0; index--) {
        const joins = joinCells(rows[index] as TableRow, index, 0, rows.length, false);
        const last = joins.at(-1);
        if (last) return last.cidr;
    }
    return undefined;
}

/**
 * The Join cells that sit on a row, nearest subnet first. A split subnet's cell sits on its first row. When
 * that row is above the drawn ones, the first drawn row carries the cell instead, shortened to the drawn rows.
 * In the list a narrow screen shows, every row has one cell of its own, for the subnet it is in.
 */
function joinCells(row: TableRow, index: number, start: number, end: number, compact: boolean): JoinCell[] {
    const joins: JoinCell[] = [];
    if (row.prefix <= app.basePrefix) return joins;
    if (compact) {
        if (row.parent) joins.push({ cidr: row.parent.cidr, prefix: row.parent.prefix, span: 1, carried: false });
        return joins;
    }
    for (let ancestor = row.parent; ancestor !== null; ancestor = ancestor.parent) {
        const carried = ancestor.firstRow < index;
        if (carried && index !== start) break;
        joins.push({
            cidr: ancestor.cidr,
            prefix: ancestor.prefix,
            span: Math.min(ancestor.firstRow + ancestor.leafCount, end) - index,
            carried,
        });
    }
    return joins;
}

/** Sets a property only when it would change, so that the browser has nothing to lay out again. */
function update<T extends object, K extends keyof T>(target: T, key: K, value: T[K]): void {
    if (target[key] !== value) target[key] = value;
}

/**
 * Changes the text of a cell that holds only text. Changing the text node keeps its layout object, where
 * setting textContent would replace the node and make the browser build a new one.
 */
function setText(cell: Element | null, text: string): void {
    if (!cell || cell.textContent === text) return;
    const node = cell.firstChild;
    if (node instanceof Text && node === cell.lastChild && text !== '') {
        node.data = text;
    } else {
        cell.textContent = text;
    }
}

const rowIdFor = (row: TableRow): string => `row_${escapeHtml(row.network).replace('.', '-')}_${row.prefix}`;

/** IP, CIDR, Mask, Type and VLAN. They are drawn only while the additional columns show. */
function additionalCellsHtml(row: TableRow, facts: SubnetFacts): string {
    const rowId = rowIdFor(row);
    const network = escapeHtml(row.network);
    const cidr = `${network}/${row.prefix}`;
    const cell = (header: string, className: string, text: string): string =>
        `<td data-subnet="${cidr}" aria-labelledby="${rowId} ${header}" class="${className} additional-column">${text}</td>`;
    return (
        cell('ipHeader', 'row_ip', network) +
        cell('cidrHeader', 'row_cidr', `/${row.prefix}`) +
        cell('maskHeader', 'row_mask', facts.mask) +
        cell('typeHeader', 'row_type', facts.typeLabel) +
        `<td class="row_vlan additional-column"><label><input aria-labelledby="${rowId} vlanHeader" type="text" inputmode="numeric" maxlength="4" class="form-control shadow-none p-0" value="${escapeHtml(row.vlan)}"></label></td>`
    );
}

/** The row's colour and its name, and in the list how deep the row is in the design. */
function rowStyle(row: TableRow, compact: boolean): string {
    const style = [row.color && `background-color: ${row.color}`, compact && `--depth: ${row.depth}`].filter(Boolean).join('; ');
    const title = row.color && ` title="Colour: ${escapeHtml(colourName(row.color))}"`;
    return (style && ` style="${style}"`) + title;
}

function rowHtml(row: PlacedRow, mode: OperatingMode): string {
    const facts = factsFor(row.network, row.prefix, mode);
    const network = escapeHtml(row.network);
    const prefix = row.prefix;
    const rowId = rowIdFor(row);
    const cidr = `${network}/${prefix}`;
    const rowClass = facts.rowClass && ` class="${facts.rowClass}"`;
    const compact = drawn.compact;
    const style = rowStyle(row, compact);
    // Opens the CIDR page in this tab. Back returns to the design.
    const address = `<a href="cidr#${cidr}" class="text-decoration-underline" data-tooltip="Explain this block">${cidr}</a>`;
    const cell = (header: string, className: string, text: string): string =>
        `<td data-subnet="${cidr}" aria-labelledby="${rowId} ${header}" class="${className}">${text}</td>`;

    let html =
        `<tr id="${rowId}"${style}${rowClass}  aria-label="${cidr}">` +
        cell('subnetHeader', 'row_address', address) +
        (app.additionalColumns ? additionalCellsHtml(row, facts) : '') +
        cell('rangeHeader', 'row_range', facts.range) +
        cell('useableHeader', 'row_usable', facts.usable) +
        cell('hostsHeader', 'row_hosts', facts.hosts) +
        `<td class="note"><label><input aria-labelledby="${rowId} noteHeader" type="text" class="form-control shadow-none p-0"${compact ? ' placeholder="Note"' : ''} data-subnet="${cidr}" value="${escapeHtml(row.note)}"></label></td>` +
        `<td data-subnet="${cidr}" aria-labelledby="${rowId} splitHeader" rowspan="1" colspan="${row.colspan}" class="split rotate" data-mutate-verb="split"><span>/${prefix}</span></td>`;
    for (const join of row.joins) {
        const joinCidr = escapeHtml(join.cidr);
        html += `<td aria-label="${joinCidr} Join" rowspan="${join.span}" colspan="1" class="join rotate${join.carried ? ' carried' : ''}" data-subnet="${joinCidr}" data-mutate-verb="join"><span>/${join.prefix}</span></td>`;
    }
    return `${html}</tr>`;
}

/**
 * A kept row can still need new spans, because they depend on the rest of the tree, and new cells for
 * the mode and the additional columns. It ends up as the HTML rowHtml would write.
 */
function patchRow(tr: HTMLTableRowElement, row: PlacedRow, known: RowMemo, mode: OperatingMode): void {
    if (known.additionalColumns !== app.additionalColumns) showAdditionalCells(tr, row, mode);
    if (known.mode !== mode) {
        // Of the facts rowHtml draws, only these two take the mode into account
        const facts = factsFor(row.network, row.prefix, mode);
        setText(tr.querySelector('td.row_usable'), facts.usable);
        setText(tr.querySelector('td.row_hosts'), facts.hosts);
    }
    // The same subnet under another base network
    if (known.depth !== row.depth && known.compact) tr.style.setProperty('--depth', String(row.depth));
    if (known.colspan !== row.colspan) {
        const split = tr.querySelector<HTMLTableCellElement>('td.split');
        if (split) split.colSpan = row.colspan;
    }
    if (row.joins.some((join, index) => join.span !== known.joinSpans[index])) {
        tr.querySelectorAll<HTMLTableCellElement>('td.join').forEach((cell, index) => {
            cell.rowSpan = row.joins[index]?.span ?? cell.rowSpan;
        });
    }
    // A row that was edited in place stays marked, so that the next change to the design draws it again
    rememberRow(tr, row, mode, known.signature);
}

function showAdditionalCells(tr: HTMLTableRowElement, row: PlacedRow, mode: OperatingMode): void {
    for (const cell of tr.querySelectorAll('td.additional-column')) cell.remove();
    if (app.additionalColumns) {
        tr.querySelector('td.row_address')?.insertAdjacentHTML(
            'afterend',
            additionalCellsHtml(row, factsFor(row.network, row.prefix, mode)),
        );
    }
}

// --- Columns ---------------------------------------------------------------------------------------------
// The table's columns have set widths (table-layout: fixed in main.css), worked out here from the text of
// every row. The browser then has no need to measure each cell to lay the table out, and the widths stay
// the same when only some rows are drawn. The table is in a monospace font, so text is measured in ch.

/** A deep tree has many Join columns, so the Note column gives up width to them. */
const NOTE_SHARES = [
    [20, 10],
    [15, 15],
    [10, 20],
    [5, 25],
] as const;

/** The Note column's share of the table, in percent: deeper than the first number, the second. */
const notesShare = (maxDepth: number): number => NOTE_SHARES.find(([depth]) => maxDepth > depth)?.[1] ?? 30;

const longestWord = (text: string): number => Math.max(0, ...text.split(/\s+/).map(word => word.length));

/** The width in rem of a Split or Join column. */
const MUTATE_COLUMN_REM = 2.3;
/** The least width in rem of the Note column. Narrower than this, the table is wider than the page. */
const NOTE_MIN_REM = 6;

let drawnColumns = '';

/** The width in pixels that the page gives the table, once the browser has reported it. */
let roomForTable: number | null = null;

/** The longest text of each column, in characters, over every row of the design. */
interface TextWidths {
    address: number;
    ip: number;
    prefix: number;
    mask: number;
    type: number;
    hosts: number;
    rangeFull: number;
    rangeWord: number;
    usableFull: number;
    usableWord: number;
    usableWraps: boolean;
}

function measureText(rows: readonly TableRow[], mode: OperatingMode): TextWidths {
    const widths: TextWidths = {
        address: 0,
        ip: 0,
        prefix: 0,
        mask: 0,
        type: 0,
        hosts: 0,
        rangeFull: 0,
        rangeWord: 0,
        usableFull: 0,
        usableWord: 0,
        usableWraps: false,
    };
    for (const row of rows) {
        const facts = factsFor(row.network, row.prefix, mode);
        widths.address = Math.max(widths.address, row.cidr.length);
        widths.ip = Math.max(widths.ip, row.network.length);
        widths.prefix = Math.max(widths.prefix, row.prefix);
        widths.mask = Math.max(widths.mask, facts.mask.length);
        widths.type = Math.max(widths.type, facts.typeLabel.length);
        widths.hosts = Math.max(widths.hosts, facts.hosts.length);
        widths.rangeFull = Math.max(widths.rangeFull, facts.range.length);
        widths.usableFull = Math.max(widths.usableFull, facts.usable.length);
        // Text no longer than the longest word so far cannot hold a longer one
        if (facts.range.length > widths.rangeWord) widths.rangeWord = Math.max(widths.rangeWord, longestWord(facts.range));
        if (facts.usable.length > widths.usableWord) {
            widths.usableWord = Math.max(widths.usableWord, longestWord(facts.usable));
            widths.usableWraps ||= facts.usable.includes(' ');
        }
    }
    return widths;
}

/** A column's characters of text and rem of padding. A column that stretches takes a share of the room left over. */
interface Column {
    ch: number;
    rem: number;
    stretch: boolean;
}

function columnsFor(widths: TextWidths, oneLine: boolean): Column[] {
    const columns: Column[] = [];
    const add = (ch: number, heading: string, rem: number, stretch = false): void => {
        columns.push({ ch: Math.max(ch, longestWord(heading)), rem, stretch });
    };
    add(widths.address, 'Network Address', 1);
    if (app.additionalColumns) {
        add(widths.ip, 'IP', 0.5);
        add(String(widths.prefix).length + 1, 'CIDR', 0.5);
        add(widths.mask, family.columns.mask, 0.5);
        add(widths.type, 'Type', 0.5);
        add(4, 'VLAN', 1);
    }
    // Range takes the room left over. Usable shares it when its text is of a similar length, as in IPv4.
    add(oneLine ? widths.rangeFull : widths.rangeWord, 'Range of Addresses', 1, true);
    const usableStretches = widths.usableWraps && widths.usableFull * 2 >= widths.rangeFull;
    // The heading names the cloud mode, as in "Usable IPs (Azure)"
    add(usableStretches && !oneLine ? widths.usableWord : widths.usableFull, `${family.columns.usable} (Azure)`, 1, usableStretches);
    add(widths.hosts, family.columns.hosts, 1);
    return columns;
}

/** Writes the column widths and the table's least width, when they differ from the last ones written. */
function writeColumns(table: HTMLElement, html: string, minWidth: string): void {
    const layout = `${minWidth}|${html}`;
    if (layout === drawnColumns) return;
    let group = table.querySelector('colgroup');
    if (!group) {
        group = document.createElement('colgroup');
        table.prepend(group);
    }
    group.innerHTML = html;
    table.style.minWidth = minWidth;
    drawnColumns = layout;
}

/**
 * Sets the column widths, the table's least width and how many columns the Note heading spans.
 * Returns how many columns the table shows.
 */
function layOutColumns(rows: readonly TableRow[], maxDepth: number, mode: OperatingMode, oneLine: boolean): number {
    const table = byId('calc');
    table.classList.toggle('compact', drawn.compact);
    table.classList.toggle('one-line', oneLine);
    update(table.dataset, 'mode', mode);
    if (drawn.compact) {
        // The list has no columns to size: main.css lays each row out
        if (drawnColumns !== 'compact') {
            table.querySelector('colgroup')?.replaceChildren();
            table.style.minWidth = '';
            drawnColumns = 'compact';
        }
        return 1;
    }
    const mutateColumns = table.classList.contains('split-join-hidden') ? 0 : maxDepth;
    const columns = columnsFor(measureText(rows, mode), oneLine);

    let ch = 0;
    let rem = mutateColumns * MUTATE_COLUMN_REM;
    let html = '';
    for (const column of columns) {
        ch += column.ch;
        rem += column.rem;
        // 2px for the borders
        html += column.stretch ? '<col>' : `<col style="width: calc(${column.ch}ch + ${column.rem}rem + 2px)">`;
    }
    // The Note column has its share of the room the table has, or what the other columns leave when that is
    // less, and never less than NOTE_MIN_REM. Until the room has been measured it has its share of the table.
    const others = `${ch}ch + ${rem}rem + ${columns.length * 2}px`;
    const share = notesShare(maxDepth);
    const note =
        roomForTable === null
            ? `${share}%`
            : `max(${NOTE_MIN_REM}rem, min(${(roomForTable * share) / 100}px, calc(${roomForTable}px - (${others}))))`;
    html += `<col style="width: ${note}">` + `<col style="width: ${MUTATE_COLUMN_REM}rem">`.repeat(mutateColumns);
    writeColumns(table, html, `calc(${others} + ${NOTE_MIN_REM}rem)`);
    update(byId('noteHeader', HTMLTableCellElement), 'colSpan', 1 + mutateColumns);
    return columns.length + 1 + mutateColumns;
}

/** The printed page carries the network as its title and the address it was printed from. */
function updatePrintAttributes(): void {
    const network = inputById('network').value;
    const prefix = inputById('netsize').value;
    const { dataset } = document.body;
    if (network && prefix) update(dataset, 'printTitle', `${network}/${prefix}`);
    update(dataset, 'printUrl', window.location.href);

    let footer = document.querySelector('.print-footer');
    if (!footer) {
        footer = document.createElement('div');
        footer.className = 'print-footer';
        byId('calc').after(footer);
    }
    update(footer, 'textContent', `URL: ${window.location.href}`);
}

// --- The window of drawn rows ----------------------------------------------------------------------------

/** A design with more rows than this is drawn a window at a time. */
const WINDOW_FROM = 400;
/** How many rows are drawn above and below the ones on screen. */
const WINDOW_MARGIN = 40;

/** The height of one row in pixels, measured from drawn rows. Rows of a windowed table are all one height (main.css). */
let rowPitch: number | null = null;
const ROW_PITCH_GUESS = 44;
/** What the rows looked like when rowPitch was measured. */
let pitchMeasuredFor = '';

/** True while printing, when every row has to be on the page. */
let drawEverything = false;

/** The rows drawn by the last render, and how many the design has. */
let drawn = { start: 0, end: 0, total: 0, windowed: false, compact: false };

/** A screen too narrow for the table's columns. main.css uses the same width. */
const narrowScreen = window.matchMedia('screen and (max-width: 40rem)');

/** The list is for the screen. A printed page has the table. */
const wantCompact = (): boolean => narrowScreen.matches && !drawEverything;

const spacerAbove = makeSpacer();
const spacerBelow = makeSpacer();

function makeSpacer(): HTMLTableRowElement {
    const tr = document.createElement('tr');
    tr.className = 'spacer';
    tr.setAttribute('aria-hidden', 'true');
    tr.append(document.createElement('td'));
    return tr;
}

function sizeSpacer(spacer: HTMLTableRowElement, rowCount: number, columns: number): HTMLTableRowElement {
    const cell = spacer.firstElementChild as HTMLTableCellElement;
    update(cell, 'colSpan', columns);
    update(cell.style, 'height', `${rowCount * (rowPitch ?? ROW_PITCH_GUESS)}px`);
    return spacer;
}

/** The first row on screen and how many fit, going by the scroll position. */
function rowsOnScreen(tbody: HTMLElement): { first: number; count: number } {
    const pitch = rowPitch ?? ROW_PITCH_GUESS;
    return {
        first: Math.floor(-tbody.getBoundingClientRect().top / pitch),
        count: Math.ceil(window.innerHeight / pitch),
    };
}

/** Which rows to draw: all of a small design, or the ones on screen and a margin either side. */
function chooseWindow(tbody: HTMLElement, total: number): { start: number; end: number; windowed: boolean } {
    if (drawEverything || total <= WINDOW_FROM) return { start: 0, end: total, windowed: false };
    const { first, count } = rowsOnScreen(tbody);
    const start = Math.max(0, Math.min(first - WINDOW_MARGIN, total - count - 2 * WINDOW_MARGIN));
    return { start, end: Math.min(total, start + count + 2 * WINDOW_MARGIN), windowed: true };
}

/** The note or VLAN field being typed in, if there is one. */
function fieldInUse(tbody: HTMLElement): HTMLElement | null {
    const field = document.activeElement;
    return field instanceof HTMLElement && tbody.contains(field) ? field : null;
}

/** A field in a row that is about to go is left first, so that what was typed in it is saved the usual way. */
function leaveFieldIn(tbody: HTMLElement, staying: ReadonlySet<Element>): void {
    const field = fieldInUse(tbody);
    const tr = field?.closest('tr');
    if (field && tr && !staying.has(tr)) field.blur();
}

/** Draws the design. Call this after any change to it. */
export function renderTable(): void {
    app.focusedRow = null;
    draw(true);
}

/**
 * `designChanged` is false when only the view has: a scroll, a resize or printing. The rows already drawn are
 * then right as they are, including one edited in place, which a render after a change would draw again.
 */
function draw(designChanged: boolean): void {
    const tbody = byId('calcbody');
    const mode = app.mode;
    // Text still being typed is saved first, the way leaving the field saves it, so that a row drawn below has it
    if (!designChanged) fieldInUse(tbody)?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    const { rows, maxDepth } = collectRows(app.tree);
    const compact = wantCompact();
    // The rows of the table and of the list are different heights, and a row of the list grows with the additional columns
    const heights = `${compact} ${app.additionalColumns}`;
    if (heights !== pitchMeasuredFor) {
        rowPitch = null;
        pitchMeasuredFor = heights;
    }
    drawn.compact = compact;
    const { start, end, windowed } = chooseWindow(tbody, rows.length);
    const columns = layOutColumns(rows, maxDepth, mode, windowed);
    const placed = placeRows(tbody, rows, start, end, maxDepth, designChanged);

    spacerAbove.remove();
    spacerBelow.remove();
    // Mostly new rows, so one parse of the whole body is cheapest
    const rebuild = placed.filter(row => row.tr).length * 2 < placed.length;
    (rebuild ? rebuildRows : patchRows)(tbody, placed, mode);

    drawn = { start, end, total: rows.length, windowed, compact };
    if (windowed) {
        rowPitch ??= measurePitch(tbody, end - start);
        // A spacer spans the columns that show. Counting a row's cells would count hidden Split and Join cells too.
        if (start > 0) tbody.prepend(sizeSpacer(spacerAbove, start, columns));
        if (end < rows.length) tbody.append(sizeSpacer(spacerBelow, rows.length - end, columns));
    }
    updatePrintAttributes();
}

/** The rows to draw, each marked with the row already drawn for it when that row can stay. */
function placeRows(
    tbody: HTMLElement,
    rows: readonly TableRow[],
    start: number,
    end: number,
    maxDepth: number,
    designChanged: boolean,
): PlacedRow[] {
    const { compact } = drawn;
    const previous = new Map<Cidr, HTMLTableRowElement>();
    for (const tr of tbody.children) {
        const memo = memos.get(tr);
        if (memo) previous.set(memo.cidr, tr as HTMLTableRowElement);
    }
    const placed: PlacedRow[] = [];
    for (let index = start; index < end; index++) {
        const row = rows[index] as TableRow;
        const joins = joinCells(row, index, start, end, compact);
        const next: PlacedRow = {
            ...row,
            joins,
            colspan: compact ? 1 : maxDepth - row.depth,
            signature: JSON.stringify([row.note, row.color, row.vlan]),
            joinKey: joins.map(join => join.cidr).join(' '),
        };
        const tr = previous.get(row.cidr);
        if (tr && canKeep(memos.get(tr), next, designChanged)) next.tr = tr;
        placed.push(next);
    }
    return placed;
}

/** A drawn row can stay when it has the same cells and shows the same note, colour and VLAN ID. */
function canKeep(known: RowMemo | undefined, row: PlacedRow, designChanged: boolean): boolean {
    return (
        known !== undefined &&
        known.compact === drawn.compact &&
        known.joinKey === row.joinKey &&
        (known.signature === row.signature || (known.signature === null && !designChanged))
    );
}

function rebuildRows(tbody: HTMLElement, placed: readonly PlacedRow[], mode: OperatingMode): void {
    leaveFieldIn(tbody, new Set());
    tbody.innerHTML = placed.map(row => rowHtml(row, mode)).join('');
    placed.forEach((row, index) => {
        rememberRow(tbody.children[index] as Element, row, mode);
    });
}

/** Keeps the rows that can stay, changing them in place, and puts new rows between them. */
function patchRows(tbody: HTMLElement, placed: readonly PlacedRow[], mode: OperatingMode): void {
    const kept = new Set<Element>(placed.flatMap(row => (row.tr ? [row.tr] : [])));
    leaveFieldIn(tbody, kept);
    for (const tr of [...tbody.children]) {
        if (!kept.has(tr)) tr.remove();
    }
    let cursor = tbody.firstElementChild;
    for (const row of placed) {
        const tr = row.tr ? keepRow(row.tr, row, mode) : newRow(row, mode);
        if (tr === cursor) {
            cursor = cursor.nextElementSibling;
        } else {
            tbody.insertBefore(tr, cursor);
        }
    }
}

function keepRow(tr: HTMLTableRowElement, row: PlacedRow, mode: OperatingMode): HTMLTableRowElement {
    patchRow(tr, row, memos.get(tr) as RowMemo, mode);
    return tr;
}

function newRow(row: PlacedRow, mode: OperatingMode): HTMLTableRowElement {
    const holder = document.createElement('tbody');
    holder.innerHTML = rowHtml(row, mode);
    const tr = holder.firstElementChild as HTMLTableRowElement;
    rememberRow(tr, row, mode);
    return tr;
}

/** The height of one drawn row, or null when no rows are drawn. */
function measurePitch(tbody: HTMLElement, count: number): number | null {
    const first = tbody.firstElementChild;
    const last = tbody.lastElementChild;
    if (!first || !last || count <= 0) return null;
    return (last.getBoundingClientRect().bottom - first.getBoundingClientRect().top) / count;
}

let moveScheduled = false;

/** Draws again when scrolling or resizing has brought the edge of the drawn rows near the screen. */
function followViewport(): void {
    if (!drawn.windowed || moveScheduled) return;
    const { first, count } = rowsOnScreen(byId('calcbody'));
    const nearStart = drawn.start > 0 && first < drawn.start + WINDOW_MARGIN / 2;
    const nearEnd = drawn.end < drawn.total && first + count > drawn.end - WINDOW_MARGIN / 2;
    if (!nearStart && !nearEnd) return;
    moveScheduled = true;
    requestAnimationFrame(() => {
        moveScheduled = false;
        draw(false);
    });
}

window.addEventListener('scroll', followViewport, { passive: true });
window.addEventListener('resize', () => {
    rowPitch = null;
    if (drawn.windowed) draw(false);
});
// Turning a phone, or narrowing the window, swaps the table and the list
narrowScreen.addEventListener('change', () => {
    if (drawn.total > 0 && wantCompact() !== drawn.compact) draw(false);
});

// The Note column's width depends on the room the table has, which changes with the window and when a
// scrollbar comes or goes. The browser reports it once at the start as well.
const tableHolder = byId('calc').parentElement;
if (tableHolder) {
    new ResizeObserver(entries => {
        const width = entries.at(-1)?.contentRect.width;
        if (width === undefined || width === roomForTable) return;
        roomForTable = width;
        if (drawn.total > 0) draw(false);
    }).observe(tableHolder);
}

/** A printed page needs every row. */
function drawForPrint(printing: boolean): void {
    if (drawEverything === printing) return;
    drawEverything = printing;
    if (wantCompact() !== drawn.compact || (printing ? drawn.windowed : drawn.total > WINDOW_FROM)) draw(false);
}

window.addEventListener('beforeprint', () => drawForPrint(true));
window.addEventListener('afterprint', () => drawForPrint(false));
window.matchMedia('print').addEventListener('change', event => drawForPrint(event.matches));
