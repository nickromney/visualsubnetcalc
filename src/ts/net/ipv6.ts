// IPv6 and prefix maths on bigint.
// RFC 4291 section 2.2 defines the text forms this reads. RFC 5952 section 4 defines the one form it writes.

import { cidrParts, toCidr, type Cidr, type Family, type SubnetFacts } from './family.js';

declare const brand: unique symbol;

/** RFC 4291: an address is an unsigned 128-bit integer. Plain bigints do not qualify. */
export type Ipv6 = bigint & { readonly [brand]: 'Ipv6' };

const BITS = 128;
const ALL_ONES = (1n << 128n) - 1n;

// --- Text ------------------------------------------------------------------------------------------

const GROUP = /^[0-9a-f]{1,4}$/i;
const DOTTED_TAIL =
    /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

/** One side of a "::", as 16-bit groups. A dotted IPv4 tail counts as two groups and is allowed last only. */
function readGroups(text: string, mayEndDotted: boolean): number[] | null {
    if (text === '') return [];
    const parts = text.split(':');
    const groups: number[] = [];
    for (const [index, part] of parts.entries()) {
        if (GROUP.test(part)) {
            groups.push(parseInt(part, 16));
            continue;
        }
        const dotted = mayEndDotted && index === parts.length - 1 ? DOTTED_TAIL.exec(part) : null;
        if (dotted === null) return null;
        groups.push((Number(dotted[1]) << 8) | Number(dotted[2]), (Number(dotted[3]) << 8) | Number(dotted[4]));
    }
    return groups;
}

/**
 * Reads any RFC 4291 text form: eight groups, one "::" standing for one or more zero groups, and an
 * optional dotted IPv4 tail. Zone ids such as %eth0 are not addresses and are rejected.
 */
export function parseIpv6(text: string): Ipv6 | null {
    const known = PARSED.get(text);
    if (known !== undefined) return known;
    const address = readIpv6(text);
    // Past this many texts the table starts again: typed text and a big design must not grow it for ever
    if (PARSED.size >= PARSED_LIMIT) PARSED.clear();
    PARSED.set(text, address);
    return address;
}

/** What parseIpv6 answered before, malformed text included. The same address is read many times: to check it, to sort it, to draw it. */
const PARSED = new Map<string, Ipv6 | null>();
const PARSED_LIMIT = 32768;

function readIpv6(text: string): Ipv6 | null {
    const gap = text.indexOf('::');
    let groups: number[];
    if (gap === -1) {
        const all = readGroups(text, true);
        if (all === null || all.length !== 8) return null;
        groups = all;
    } else {
        if (text.indexOf('::', gap + 1) !== -1) return null;
        const head = readGroups(text.slice(0, gap), false);
        const tail = readGroups(text.slice(gap + 2), true);
        if (head === null || tail === null || head.length + tail.length > 7) return null;
        groups = [...head, ...new Array<number>(8 - head.length - tail.length).fill(0), ...tail];
    }
    let value = 0n;
    for (const group of groups) value = (value << 16n) | BigInt(group);
    return value as Ipv6;
}

function groupsOf(address: bigint): number[] {
    const groups = new Array<number>(8);
    for (let index = 7; index >= 0; index--) {
        groups[index] = Number(address & 0xffffn);
        address >>= 16n;
    }
    return groups;
}

const hex = (group: number): string => group.toString(16);

/**
 * RFC 5952 section 4: lower case, no leading zeros, and "::" for the longest run of two or more zero
 * groups, the first such run when two are equally long.
 */
export function formatIpv6(address: bigint): string {
    const groups = groupsOf(address);
    let bestStart = -1;
    let bestLength = 0;
    let runStart = -1;
    for (let index = 0; index <= 8; index++) {
        if (index < 8 && groups[index] === 0) {
            if (runStart === -1) runStart = index;
        } else if (runStart !== -1) {
            if (index - runStart > bestLength) {
                bestStart = runStart;
                bestLength = index - runStart;
            }
            runStart = -1;
        }
    }
    if (bestLength < 2) return groups.map(hex).join(':');
    return `${groups.slice(0, bestStart).map(hex).join(':')}::${groups
        .slice(bestStart + bestLength)
        .map(hex)
        .join(':')}`;
}

/** All eight groups with their leading zeros, for reading bit boundaries off the text. */
export function expandIpv6(address: bigint): string {
    return groupsOf(address)
        .map(group => hex(group).padStart(4, '0'))
        .join(':');
}

// --- Subnets -----------------------------------------------------------------------------------------

function hostMask(prefix: number): bigint {
    return (1n << BigInt(BITS - prefix)) - 1n;
}

export function networkOf(address: Ipv6, prefix: number): Ipv6 {
    return (address & (ALL_ONES ^ hostMask(prefix))) as Ipv6;
}

export function lastAddress(network: Ipv6, prefix: number): Ipv6 {
    return (network | hostMask(prefix)) as Ipv6;
}

/** RFC 4291 section 2.5.1: interface identifiers are 64 bits, so a /64 is the unit networks are counted in. */
export function count64s(prefix: number): bigint | null {
    return prefix <= 64 ? 1n << BigInt(64 - prefix) : null;
}

/** Thousands separators. Written out here because starting the browser's number formatter slows the page's first load. */
function grouped(value: number | bigint): string {
    return value.toString().replace(/\B(?=(\d{3})+$)/g, ',');
}

/** Exact up to 2^53, then as a power of two, because the full number would not fit the column. */
export function addressCountText(prefix: number): string {
    const exponent = BITS - prefix;
    return exponent <= 53 ? grouped(2 ** exponent) : `2^${exponent}`;
}

// --- Address types -------------------------------------------------------------------------------------

export type Ipv6AddressType =
    | 'unspecified'
    | 'loopback'
    | 'ipv4-mapped'
    | 'nat64'
    | 'documentation'
    | 'benchmarking'
    | 'six-to-four'
    | 'unique-local'
    | 'link-local'
    | 'multicast'
    | 'global'
    | 'reserved'
    | 'mixed';

interface Ipv6Block {
    first: Ipv6;
    last: Ipv6;
}

function block(cidr: Cidr): Ipv6Block {
    const [address, prefix] = cidrParts(cidr);
    const first = parseIpv6(address);
    if (first === null || networkOf(first, prefix) !== first) throw new RangeError(`${cidr} is not an IPv6 network`);
    return { first, last: lastAddress(first, prefix) };
}

/** The IANA special-purpose blocks a network designer meets, narrowest first. */
const SPECIAL_RANGES: readonly (readonly [Ipv6AddressType, Ipv6Block])[] = [
    ['unspecified', block('::/128')], // RFC 4291
    ['loopback', block('::1/128')], // RFC 4291
    ['ipv4-mapped', block('::ffff:0:0/96')], // RFC 4291
    ['nat64', block('64:ff9b::/96')], // RFC 6052
    ['benchmarking', block('2001:2::/48')], // RFC 5180, as 198.18.0.0/15 is for IPv4
    ['documentation', block('2001:db8::/32')], // RFC 3849
    ['documentation', block('3fff::/20')], // RFC 9637
    ['six-to-four', block('2002::/16')], // RFC 3056
    ['unique-local', block('fc00::/7')], // RFC 4193
    ['link-local', block('fe80::/10')], // RFC 4291
    ['multicast', block('ff00::/8')], // RFC 4291
];

/** RFC 4291 section 2.4: everything IANA hands out for the public internet is inside 2000::/3. */
const GLOBAL_UNICAST = block('2000::/3');

/** A subnet that is only partly inside a special range, such as fc00::/6, is 'mixed'. */
export function addressType(network: Ipv6, prefix: number): Ipv6AddressType {
    const last = lastAddress(network, prefix);
    for (const [type, range] of [...SPECIAL_RANGES, ['global', GLOBAL_UNICAST] as const]) {
        if (network >= range.first && last <= range.last) return type;
        if (network <= range.last && last >= range.first) return 'mixed';
    }
    return 'reserved';
}

const ADDRESS_TYPE_LABELS: Record<Ipv6AddressType, string> = {
    unspecified: 'Unspecified',
    loopback: 'Loopback',
    'ipv4-mapped': 'IPv4-mapped',
    nat64: 'NAT64',
    documentation: 'Documentation',
    benchmarking: 'Benchmarking',
    'six-to-four': '6to4',
    'unique-local': 'Unique local',
    'link-local': 'Link-local',
    multicast: 'Multicast',
    global: 'Global',
    reserved: 'Reserved',
    mixed: 'Mixed',
};

// --- The family the page uses ----------------------------------------------------------------------------

/** For text that is already known to be an address, such as a key in the design. */
function read(text: string): Ipv6 {
    const address = parseIpv6(text);
    if (address === null) throw new RangeError(`${text} is not an IPv6 address`);
    return address;
}

function facts(network: string, prefix: number): SubnetFacts {
    const first = read(network);
    const last = lastAddress(first, prefix);
    const type = addressType(first, prefix);
    const networks = count64s(prefix);
    return {
        range: prefix >= BITS ? formatIpv6(first) : `${formatIpv6(first)} - ${formatIpv6(last)}`,
        usable: networks === null ? 'Part of a /64' : grouped(networks),
        hosts: addressCountText(prefix),
        mask: expandIpv6(first),
        typeLabel: ADDRESS_TYPE_LABELS[type],
        rowClass: type === 'global' ? '' : `${type}-row`,
    };
}

/** The next block of the same size, or the one before it, when it has the same type. */
function suggestMirror(network: string, prefix: number): string {
    const source = read(network);
    const size = hostMask(prefix) + 1n;
    const type = addressType(source, prefix);
    for (const candidate of [source + size, source - size]) {
        const inRange = candidate >= 0n && candidate + size - 1n <= ALL_ONES;
        if (inRange && addressType(candidate as Ipv6, prefix) === type) return formatIpv6(candidate);
    }
    return '';
}

const PREFIX_PATTERN = /^([1-9]?[0-9]|1[01][0-9]|12[0-8])$/;

export const ipv6: Family = {
    id: 'ipv6',
    columns: { usable: '/64 Networks', hosts: 'Addresses', mask: 'Expanded' },
    // No cloud rules yet: providers hand out fixed /64 subnets and reserve differently from IPv4
    modes: ['Standard'],
    smallestPrefix: () => BITS,
    prefixPattern: () => PREFIX_PATTERN.source,
    isAddress: text => parseIpv6(text) !== null,
    isPrefix: text => PREFIX_PATTERN.test(text),
    canonical: address => formatIpv6(read(address)),
    networkOf: (address, prefix) => formatIpv6(networkOf(read(address), prefix)),
    split(network, prefix) {
        const lower = read(network);
        const upper = lower | (1n << BigInt(BITS - prefix - 1));
        return [toCidr(formatIpv6(lower), prefix + 1), toCidr(formatIpv6(upper), prefix + 1)];
    },
    contains(outer, inner) {
        const [outerAddress, outerPrefix] = cidrParts(outer);
        const [innerAddress, innerPrefix] = cidrParts(inner);
        const start = read(outerAddress);
        const target = read(innerAddress);
        return outerPrefix <= innerPrefix && target >= start && target <= lastAddress(start, outerPrefix);
    },
    compare(a, b) {
        const left = read(a);
        const right = read(b);
        return left < right ? -1 : left > right ? 1 : 0;
    },
    rebase(subnet, from, to) {
        const [address, prefix] = cidrParts(subnet);
        return toCidr(formatIpv6(read(address) - read(cidrParts(from)[0]) + read(cidrParts(to)[0])), prefix);
    },
    facts,
    suggestMirror,
};
