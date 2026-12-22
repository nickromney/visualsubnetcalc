// The design: a tree of subnets, as it is kept in memory, in browser history and in exported JSON.
// parseDesign() is the one place where text from an import becomes a trusted design.

import { cidrParts, toCidr, type Cidr, type Family, type OperatingMode } from './net/family.js';

/** A subnet with no children is a table row. A split subnet holds its two halves. */
export interface SubnetNode {
    _note?: string;
    _color?: string;
    /** A VLAN ID, 1 to 4094, kept as the text that was typed. */
    _vlan?: string;
    [network: Cidr]: SubnetNode;
}

/** The subnets that share a parent, keyed by CIDR. At the top there is one: the base network. */
export type SubnetTree = { [network: Cidr]: SubnetNode };

export interface Design {
    config_version: '1' | '2';
    operating_mode?: OperatingMode;
    base_network: Cidr;
    subnets: SubnetTree;
}

export type Property = 'note' | 'color' | 'vlan';

/** What a row carries besides its address. */
const DETAILS = ['_note', '_color', '_vlan'] as const;

function copyDetails(from: SubnetNode, to: SubnetNode): void {
    for (const detail of DETAILS) {
        const value = from[detail];
        if (value !== undefined) to[detail] = value;
    }
}

/** IEEE 802.1Q: 0 and 4095 are reserved, so a VLAN ID is 1 to 4094. */
export function isVlanId(text: string): boolean {
    return /^[1-9]\d{0,3}$/.test(text) && Number(text) <= 4094;
}

// --- Reading the tree ----------------------------------------------------------------------------------

/** Keys that start with an underscore hold a subnet's note, colour and VLAN. Every other key is a child. */
export function isSubnetKey(key: string): key is Cidr {
    return key.charCodeAt(0) !== 95;
}

export function childKeys(node: SubnetNode | SubnetTree): Cidr[] {
    return Object.keys(node).filter(isSubnetKey);
}

export function hasChildren(node: SubnetNode): boolean {
    for (const key in node) {
        if (isSubnetKey(key)) return true;
    }
    return false;
}

export function baseNetworkOf(tree: SubnetTree): Cidr | undefined {
    return childKeys(tree)[0];
}

/** The object that directly holds `network` as a key, found by following the subnets that contain it. */
export function findParent(family: Family, tree: SubnetTree, network: Cidr): SubnetTree | null {
    let level: SubnetTree = tree;
    while (!Object.hasOwn(level, network)) {
        const holder = childKeys(level).find(key => key !== network && family.contains(key, network));
        if (holder === undefined) return null;
        level = level[holder] as SubnetNode;
    }
    return level;
}

/** Every unsplit subnet under a node, in the order the keys are stored. */
function leaves(node: SubnetNode): SubnetNode[] {
    return childKeys(node).flatMap(key => {
        const child = node[key] as SubnetNode;
        return hasChildren(child) ? leaves(child) : [child];
    });
}

// --- Changing the tree ---------------------------------------------------------------------------------

/** Both halves take the parent's note, colour and VLAN, so splitting never loses what was written. */
export function splitSubnet(family: Family, parent: SubnetTree, network: Cidr): void {
    const node = parent[network];
    if (node === undefined) return;
    const [address, prefix] = cidrParts(network);
    const inherited: SubnetNode = {};
    copyDetails(node, inherited);
    for (const detail of DETAILS) delete node[detail];
    for (const half of family.split(address, prefix)) node[half] = { ...inherited };
}

/**
 * The note, colour or VLAN for a joined subnet. Blank rows have no say, so one coloured half keeps its colour.
 * Different values cancel out, because choosing between them would be a guess.
 */
function consolidated(node: SubnetNode, property: (typeof DETAILS)[number]): string {
    const values = new Set(
        leaves(node)
            .map(leaf => leaf[property] ?? '')
            .filter(value => value !== ''),
    );
    const [only] = values;
    return values.size === 1 && only !== undefined ? only : '';
}

export function joinSubnet(parent: SubnetTree, network: Cidr): void {
    const node = parent[network];
    if (node === undefined) return;
    const joined: SubnetNode = { _note: consolidated(node, '_note'), _color: consolidated(node, '_color') };
    const vlan = consolidated(node, '_vlan');
    if (vlan !== '') joined._vlan = vlan;
    parent[network] = joined;
}

export function setProperty(parent: SubnetTree, network: Cidr, property: Property, value: string): void {
    const node = parent[network];
    if (node === undefined) return;
    if (value === '') {
        delete node[`_${property}`];
    } else {
        node[`_${property}`] = value;
    }
    // Kept in one order whichever was set first, so the design reads back from history as the same text
    const details: SubnetNode = {};
    copyDetails(node, details);
    for (const detail of DETAILS) delete node[detail];
    copyDetails(details, node);
}

export function removeColors(tree: SubnetTree | SubnetNode): void {
    for (const key of Object.keys(tree)) {
        if (key === '_color') {
            delete (tree as SubnetNode)._color;
        } else if (isSubnetKey(key)) {
            removeColors(tree[key] as SubnetNode);
        }
    }
}

/** True when no subnet has a longer prefix than `smallest`. */
export function fitsSmallestPrefix(tree: SubnetTree | SubnetNode, smallest: number): boolean {
    return childKeys(tree).every(key => cidrParts(key)[1] <= smallest && fitsSmallestPrefix(tree[key] as SubnetNode, smallest));
}

// --- Order -----------------------------------------------------------------------------------------------

/** True when sortTree() would return an identical tree, which is the usual case after a split or join. */
export function isSortedTree(family: Family, tree: SubnetTree | SubnetNode): boolean {
    let previous: string | null = null;
    let seenMetadata = false;
    for (const key in tree) {
        if (!isSubnetKey(key)) {
            seenMetadata = true;
            continue;
        }
        const [address] = cidrParts(key);
        if (seenMetadata || (previous !== null && family.compare(address, previous) <= 0)) return false;
        if (!isSortedTree(family, tree[key] as SubnetNode)) return false;
        previous = address;
    }
    return true;
}

/** Subnets in address order, then the note and colour. */
export function sortTree<T extends SubnetTree | SubnetNode>(family: Family, tree: T): T {
    const node = tree as SubnetNode;
    const sorted: SubnetNode = {};
    const keys = childKeys(node).sort((a, b) => family.compare(cidrParts(a)[0], cidrParts(b)[0]));
    for (const key of keys) sorted[key] = sortTree(family, node[key] as SubnetNode);
    copyDetails(node, sorted);
    return sorted as T;
}

/** The same layout, notes and colours under another base network of the same size. */
export function rebaseTree(family: Family, tree: SubnetTree, to: Cidr): SubnetTree {
    const from = baseNetworkOf(tree);
    if (from === undefined) return {};
    const move = (node: SubnetNode | SubnetTree): SubnetNode => {
        const moved: SubnetNode = {};
        for (const key of childKeys(node)) moved[family.rebase(key, from, to)] = move(node[key] as SubnetNode);
        if (!hasChildren(moved)) copyDetails(node as SubnetNode, moved);
        return moved;
    };
    return move(tree);
}

// --- Import and export -----------------------------------------------------------------------------------

/** A design as it is written out. Standard mode is the default, so it is left out. */
function designOf(version: Design['config_version'], mode: OperatingMode, base: Cidr, subnets: SubnetTree): Design {
    return { config_version: version, ...(mode === 'Standard' ? {} : { operating_mode: mode }), base_network: base, subnets };
}

export function exportDesign(tree: SubnetTree, mode: OperatingMode): Design {
    const base = baseNetworkOf(tree);
    if (base === undefined) throw new Error('There is no network to export');
    return designOf('2', mode, base, tree);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The key as the page writes it, or undefined when it is not a CIDR block of this family. The page compares
 * keys as text, so "2001:0DB8::/32" has to become "2001:db8::/32" on the way in.
 */
function canonicalCidr(family: Family, key: string): Cidr | undefined {
    const [address = '', prefix = '', extra] = key.split('/');
    if (extra !== undefined || !family.isAddress(address) || !family.isPrefix(prefix)) return undefined;
    return toCidr(family.canonical(address), Number(prefix));
}

/** The note, colour and VLAN ID of a subnet. A VLAN that is not a VLAN ID is left out, as the table would refuse it. */
function readDetails(value: Record<string, unknown>): SubnetNode {
    const node: SubnetNode = {};
    for (const detail of DETAILS) {
        if (Object.hasOwn(value, detail)) node[detail] = String(value[detail]);
    }
    if (node._vlan !== undefined && !isVlanId(node._vlan)) delete node._vlan;
    return node;
}

/** The subnets inside a subnet, keyed as the page writes them. Throws when a key is not a CIDR block or is there twice. */
function readChildren(family: Family, value: Record<string, unknown>): Map<Cidr, unknown> {
    const children = new Map<Cidr, unknown>();
    for (const [key, child] of Object.entries(value)) {
        if (!isSubnetKey(key)) continue;
        const childCidr = canonicalCidr(family, key);
        if (childCidr === undefined) throw new Error(`${key} is not a CIDR block`);
        if (children.has(childCidr)) throw new Error(`${childCidr} is in the design twice`);
        children.set(childCidr, child);
    }
    return children;
}

/**
 * A subnet is a row, or is split into exactly its two halves. The page finds, joins and draws subnets on
 * that ground, so a design that puts anything else inside a subnet is refused.
 */
function parseNode(family: Family, cidr: Cidr, value: unknown): SubnetNode {
    if (!isRecord(value)) throw new Error('A subnet in the design is not an object');
    const [address, prefix] = cidrParts(cidr);
    if (family.networkOf(address, prefix) !== address) throw new Error(`${cidr} does not start on a /${prefix} boundary`);
    const node = readDetails(value);
    const children = readChildren(family, value);
    if (children.size === 0) return node;
    const halves = family.split(address, prefix);
    if (children.size !== 2 || !halves.every(half => children.has(half))) {
        throw new Error(`${cidr} is not split into its two halves, ${halves.join(' and ')}`);
    }
    for (const half of halves) node[half] = parseNode(family, half, children.get(half));
    return node;
}

/**
 * Checks everything before the page changes, so that a bad import leaves the current design alone.
 * Throws an Error that says what is wrong.
 */
/** The design's one base network. In version 1, which has no base_network, it is the only top-level subnet. */
function readBase(family: Family, subnets: Record<string, unknown>, written: unknown): Cidr {
    const [root = '', ...others] = Object.keys(subnets);
    const base = canonicalCidr(family, typeof written === 'string' ? written : '');
    if (others.length > 0 || base === undefined || canonicalCidr(family, root) !== base) {
        throw new Error('The design must have one base network, and every subnet must be a CIDR block');
    }
    return base;
}

export function parseDesign(family: Family, value: unknown): Design {
    if (!isRecord(value) || !isRecord(value['subnets'])) throw new Error('This is not a subnet design');
    const subnets = value['subnets'];

    // Version 1 exports have no base_network. Anything else is read as the current format.
    const version = value['config_version'] === '1' ? '1' : '2';

    const mode = (value['operating_mode'] ?? 'Standard') as OperatingMode;
    if (!family.modes.includes(mode)) throw new Error('This design has an unknown cloud mode');

    const [root = ''] = Object.keys(subnets);
    const base = readBase(family, subnets, version === '1' ? root : value['base_network']);
    const tree: SubnetTree = { [base]: parseNode(family, base, subnets[root]) };
    const smallest = family.smallestPrefix(mode);
    if (!fitsSmallestPrefix(tree, smallest)) {
        throw new Error(`This design has a subnet smaller than /${smallest}, the smallest its cloud mode allows`);
    }
    return designOf(version, mode, base, sortTree(family, tree));
}
