// Auto-allocation and network analysis for IPv4. Pure calculation: the page shows the results.

import { cidrParts, toCidr, type Cidr } from './net/family.js';
import { blockSize, formatIpv4, isAligned, nextAligned, readIpv4, spareBlocks, type Allocation } from './net/ipv4.js';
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
export function parseSubnetSize(input: string): number | null | 'invalid' {
    const trimmed = input.trim();
    if (trimmed === '' || trimmed === '0' || trimmed === '/0') return null;
    const digits = trimmed.startsWith('/') ? trimmed.slice(1) : trimmed;
    if (!/^\d+$/.test(digits)) return 'invalid';
    const size = parseInt(digits, 10);
    return size < 9 || size > 32 ? 'invalid' : size;
}

export type ParsedRequests = { ok: true; requests: SubnetRequest[] } | { ok: false; errors: string[] };

/** Reads one request per line, as "name /size" or "name size". */
export function parseSubnetRequests(text: string, sortOrder: SortOrder = 'preserve'): ParsedRequests {
    const requests: SubnetRequest[] = [];
    const errors: string[] = [];

    for (const [index, line] of text.trim().split('\n').entries()) {
        const trimmed = line.trim();
        if (trimmed === '') continue;
        const match = /^(.+?)\s+\/?(\d+)$/.exec(trimmed);
        const [, rawName, rawSize] = match ?? [];
        if (rawName === undefined || rawSize === undefined) {
            errors.push(`Line ${index + 1}: Invalid format "${trimmed}" (use "name /size" or "name size")`);
            continue;
        }
        const name = rawName.trim();
        const size = parseInt(rawSize, 10);
        if (size < 9 || size > 32) {
            errors.push(`${name}: Invalid subnet size /${size} (must be /9 to /32)`);
        } else {
            requests.push({ name, size });
        }
    }
    if (errors.length > 0) return { ok: false, errors };

    if (sortOrder === 'alphabetical') {
        requests.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortOrder === 'optimal') {
        // Largest first packs best, because big blocks have the fewest places they can start
        requests.sort((a, b) => a.size - b.size);
    }
    return { ok: true, requests };
}

export interface AllocationOptions {
    /** A block this size is left free after each subnet. */
    padding: number | null;
    /** Subnets start on a boundary of this size. */
    alignTo: number | null;
    /** Apply `alignTo` only to subnets at least that large. */
    alignLargeOnly: boolean;
}

export interface AllocationPlan {
    /** Requested subnets and the spare blocks between them, in address order. */
    allocations: Allocation[];
    errors: string[];
}

/** Places each request in turn inside the base network, filling every gap with spare blocks. */
export function planAllocation(base: Cidr, requests: readonly SubnetRequest[], options: AllocationOptions): AllocationPlan {
    const [baseNetwork, basePrefix] = cidrParts(base);
    const { padding, alignTo, alignLargeOnly } = options;
    const allocations: Allocation[] = [];
    const errors: string[] = [];
    let current: number = readIpv4(baseNetwork);
    const end = current + blockSize(basePrefix);

    // Natural alignment unless an alignment size applies to this request
    const alignFor = (size: number): number => (alignTo !== null && (!alignLargeOnly || size <= alignTo) ? alignTo : size);
    const alignedFrom = (address: number, size: number): number =>
        isAligned(formatIpv4(address), size) ? address : readIpv4(nextAligned(formatIpv4(address), size, size));

    for (const [index, request] of requests.entries()) {
        const aligned = alignedFrom(current, alignFor(request.size));
        allocations.push(...spareBlocks(current, aligned));
        current = aligned;

        const size = blockSize(request.size);
        if (current + size > end) {
            errors.push(`Not enough space for ${request.name} /${request.size}`);
            continue;
        }
        const network = formatIpv4(current);
        allocations.push({ name: request.name, network, size: request.size, cidr: toCidr(network, request.size) });
        current += size;

        // Leave the padding, then line up for the next request, and mark what was skipped as spare
        const next = requests[index + 1];
        if (next !== undefined) {
            const target = alignedFrom(current + (padding === null ? 0 : blockSize(padding)), alignFor(next.size));
            if (target > current) {
                allocations.push(...spareBlocks(current, target));
                current = target;
            }
        }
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
