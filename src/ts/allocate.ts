// Auto-allocation and network analysis for IPv4. Pure calculation: the page shows the results.

import { cidrParts, toCidr, type Cidr } from './net/family.js';
import { blockSize, formatIpv4, isAligned, readIpv4, spareBlocks, type Allocation } from './net/ipv4.js';
import { childKeys, hasChildren, type SubnetNode, type SubnetTree } from './design.js';

export type SortOrder = 'preserve' | 'alphabetical' | 'optimal';

export interface SubnetRequest {
    name: string;
    size: number;
}

/**
 * Reads a padding or alignment size. Accepts empty, "0", "/0", "9" to "32" and "/9" to "/32".
 * Returns null for none and 'invalid' for anything else.
 */
/** Auto-allocation places subnets from /9 to /32. */
const isAllocatableSize = (size: number): boolean => size >= 9 && size <= 32;

export function parseSubnetSize(input: string): number | null | 'invalid' {
    const trimmed = input.trim();
    if (/^(\/?0)?$/.test(trimmed)) return null;
    const size = Number(/^\/?(\d+)$/.exec(trimmed)?.[1]);
    return isAllocatableSize(size) ? size : 'invalid';
}

export type ParsedRequests = { ok: true; requests: SubnetRequest[] } | { ok: false; errors: string[] };

/** One line of requests: the request, an error, or null for a blank line. */
function parseRequestLine(line: string, index: number): SubnetRequest | string | null {
    const trimmed = line.trim();
    if (trimmed === '') return null;
    const [, rawName, rawSize] = /^(.+?)\s+\/?(\d+)$/.exec(trimmed) ?? [];
    if (rawName === undefined || rawSize === undefined) {
        return `Line ${index + 1}: Invalid format "${trimmed}" (use "name /size" or "name size")`;
    }
    const name = rawName.trim();
    const size = parseInt(rawSize, 10);
    return isAllocatableSize(size) ? { name, size } : `${name}: Invalid subnet size /${size} (must be /9 to /32)`;
}

const REQUEST_ORDER: Record<SortOrder, ((a: SubnetRequest, b: SubnetRequest) => number) | null> = {
    preserve: null,
    alphabetical: (a, b) => a.name.localeCompare(b.name),
    // Largest first packs best, because big blocks have the fewest places they can start
    optimal: (a, b) => a.size - b.size,
};

/** Reads one request per line, as "name /size" or "name size". */
export function parseSubnetRequests(text: string, sortOrder: SortOrder = 'preserve'): ParsedRequests {
    const lines = text
        .trim()
        .split('\n')
        .map(parseRequestLine)
        .filter(line => line !== null);
    const errors = lines.filter(line => typeof line === 'string');
    if (errors.length > 0) return { ok: false, errors };
    const requests = lines.filter(line => typeof line !== 'string');
    const order = REQUEST_ORDER[sortOrder];
    if (order) requests.sort(order);
    return { ok: true, requests };
}

export interface AllocationOptions {
    /** A block this size is left free after each subnet. */
    padding: number | null;
    /** Subnets start on a boundary of this size, or on their own when that is coarser. */
    alignTo: number | null;
}

export interface AllocationPlan {
    /** Requested subnets and the spare blocks between them, in address order. */
    allocations: Allocation[];
    errors: string[];
}

/**
 * Places each request in turn inside the base network, filling the gap before it with spare blocks.
 * Addresses stay numbers until a block is written down, so the top of the address space, 2^32, is a place
 * like any other and not 0.0.0.0. formal/invariants.dfy proves the plan is aligned blocks laid end to end.
 */
export function planAllocation(base: Cidr, requests: readonly SubnetRequest[], options: AllocationOptions): AllocationPlan {
    const [baseNetwork, basePrefix] = cidrParts(base);
    const { padding, alignTo } = options;
    const allocations: Allocation[] = [];
    const errors: string[] = [];
    let current: number = readIpv4(baseNetwork);
    const end = current + blockSize(basePrefix);

    // A subnet always starts on its own boundary. An alignment size can only make that boundary coarser.
    const boundaryFor = (size: number): number => (alignTo === null ? blockSize(size) : Math.max(blockSize(size), blockSize(alignTo)));
    const paddingSize = padding === null ? 0 : blockSize(padding);
    // Nothing is left free before the first subnet that is placed
    let leaveFree = 0;

    for (const request of requests) {
        const boundary = boundaryFor(request.size);
        const start = Math.ceil((current + leaveFree) / boundary) * boundary;
        const size = blockSize(request.size);
        // A request that does not fit leaves no trace, so a smaller one after it can still take the room
        if (start + size > end) {
            errors.push(`Not enough space for ${request.name} /${request.size}`);
            continue;
        }
        allocations.push(...spareBlocks(current, start));
        const network = formatIpv4(start);
        allocations.push({ name: request.name, network, size: request.size, cidr: toCidr(network, request.size) });
        current = start + size;
        leaveFree = paddingSize;
    }
    return { allocations, errors };
}

export interface NetworkAnalysis {
    totalSubnets: number;
    totalAllocated: number;
    totalAvailable: number;
    utilizationPercent: string;
    /** Misaligned or overlapping subnets. */
    issues: string[];
    /** Gaps between subnets. */
    warnings: string[];
}

/** Checks every unsplit subnet for alignment, overlaps and gaps, and adds up how much of the base is used. */
export function analyzeNetwork(tree: SubnetTree, basePrefix: number): NetworkAnalysis {
    const issues: string[] = [];
    const warnings: string[] = [];
    const ranges: { start: number; end: number; cidr: Cidr }[] = [];
    let totalAllocated = 0;

    const visit = (level: SubnetTree | SubnetNode): void => {
        for (const key of childKeys(level)) {
            const node = level[key] as SubnetNode;
            if (hasChildren(node)) {
                visit(node);
                continue;
            }
            const [network, prefix] = cidrParts(key);
            const size = blockSize(prefix);
            totalAllocated += size;
            if (!isAligned(network, prefix)) issues.push(`${key} is not properly aligned - invalid subnet boundary`);
            const start = readIpv4(network);
            ranges.push({ start, end: start + size - 1, cidr: key });
        }
    };
    visit(tree);
    ranges.sort((a, b) => a.start - b.start);

    for (const [index, range] of ranges.entries()) {
        const previous = ranges[index - 1];
        if (previous === undefined) continue;
        if (range.start <= previous.end) {
            issues.push(`Overlap detected: ${previous.cidr} overlaps with ${range.cidr}`);
        } else if (range.start > previous.end + 1) {
            const gap = range.start - previous.end - 1;
            warnings.push(
                `Gap of ${gap} addresses between ${previous.cidr} and ${range.cidr} (${formatIpv4(previous.end + 1)} - ${formatIpv4(range.start - 1)})`,
            );
        }
    }

    const total = blockSize(basePrefix);
    return {
        totalSubnets: ranges.length,
        totalAllocated,
        totalAvailable: total - totalAllocated,
        utilizationPercent: ((totalAllocated / total) * 100).toFixed(1),
        issues,
        warnings,
    };
}
