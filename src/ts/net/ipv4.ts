// IPv4 and CIDR maths on plain numbers. formal/subnet.dfy proves these functions, and
// formal-conformance.spec.ts runs this file against the vectors that model prints.

import { cidrParts, toCidr, type Cidr, type Family, type OperatingMode, type SubnetFacts } from './family.js';

declare const brand: unique symbol;
type Brand<T, Name> = T & { readonly [brand]: Name };

/** RFC 4632: an IPv4 prefix has 33 possible lengths, so the type lists them. */
export type Ipv4Prefix =
    | 0
    | 1
    | 2
    | 3
    | 4
    | 5
    | 6
    | 7
    | 8
    | 9
    | 10
    | 11
    | 12
    | 13
    | 14
    | 15
    | 16
    | 17
    | 18
    | 19
    | 20
    | 21
    | 22
    | 23
    | 24
    | 25
    | 26
    | 27
    | 28
    | 29
    | 30
    | 31
    | 32;

/** RFC 791: an address is an unsigned 32-bit integer. Plain numbers do not qualify. */
export type Ipv4 = Brand<number, 'Ipv4'>;

export type DottedQuad = `${number}.${number}.${number}.${number}`;

export type Ipv4AddressType = 'rfc1918' | 'rfc6598' | 'rfc2544' | 'mixed' | 'public';

// --- Literals checked by the compiler ------------------------------------------------------------

type Digit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
type Octet =
    | `${Digit}`
    | `${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}${Digit}`
    | `1${Digit}${Digit}`
    | `2${0 | 1 | 2 | 3 | 4}${Digit}`
    | `25${0 | 1 | 2 | 3 | 4 | 5}`;

/** Resolves to S for a well-formed CIDR literal and to never for anything else. */
type CidrLiteral<S extends string> = S extends `${infer A}.${infer B}.${infer C}.${infer D}/${infer P}`
    ? [A, B, C, D, P] extends [Octet, Octet, Octet, Octet, `${Ipv4Prefix}`]
        ? S
        : never
    : never;

export interface Ipv4Block {
    first: Ipv4;
    last: Ipv4;
    prefix: Ipv4Prefix;
}

/** For constants in source code: the compiler rejects a bad octet or prefix, and startup rejects host bits. */
export function block<const S extends string>(literal: S & CidrLiteral<S>): Ipv4Block {
    const [address, prefix] = cidrParts(literal);
    const first = parseIpv4(address);
    if (first === null || !isIpv4Prefix(prefix) || first % blockSize(prefix) !== 0) {
        throw new RangeError(`${literal} has host bits set`);
    }
    return { first, last: lastAddress(first, prefix), prefix };
}

// --- Text ------------------------------------------------------------------------------------------

export const IPV4_PATTERN =
    /^(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;

export function isIpv4Prefix(value: number): value is Ipv4Prefix {
    return Number.isInteger(value) && value >= 0 && value <= 32;
}

/** For text from a person or a file. */
export function parseIpv4(text: string): Ipv4 | null {
    return IPV4_PATTERN.test(text) ? readIpv4(text) : null;
}

/** For text that is already known to be a dotted quad, such as a key in the design. */
export function readIpv4(ip: string): Ipv4 {
    return toIpv4(ip.split('.').reduce((total, octet) => (total << 8) + parseInt(octet, 10), 0));
}

export function formatIpv4(ip: number): DottedQuad {
    return `${ip >>> 24}.${(ip >> 16) & 255}.${(ip >> 8) & 255}.${ip & 255}`;
}

/** `>>> 0` is what makes a JavaScript number an unsigned 32-bit address. */
function toIpv4(value: number): Ipv4 {
    return (value >>> 0) as Ipv4;
}

// --- Subnets -----------------------------------------------------------------------------------------

/** JavaScript shifts by 32 do nothing, so /0 needs its own case. */
export function prefixMask(prefix: number): Ipv4 {
    return toIpv4(prefix === 0 ? 0 : 0xffffffff << (32 - prefix));
}

export function maskText(prefix: number): DottedQuad {
    return formatIpv4(prefixMask(prefix));
}

export function blockSize(prefix: number): number {
    return 2 ** (32 - prefix);
}

export function lastAddress(network: Ipv4, prefix: number): Ipv4 {
    return (network + blockSize(prefix) - 1) as Ipv4;
}

export function networkOf(address: Ipv4, prefix: number): Ipv4 {
    return toIpv4(address & prefixMask(prefix));
}

/** The network that holds a dotted address, as text. */
export function networkText(ip: string, prefix: number): DottedQuad {
    return formatIpv4(networkOf(readIpv4(ip), prefix));
}

export function splitNetwork(network: string, prefix: number): [Cidr, Cidr] {
    const half = prefix + 1;
    const upper = readIpv4(network) + 2 ** (32 - half);
    return [toCidr(network, half), toCidr(formatIpv4(upper), half)];
}

export function isAligned(network: string, prefix: number): boolean {
    return readIpv4(network) % blockSize(prefix) === 0;
}

/** The first address at or after `current` that can start a subnet of both sizes. */
export function nextAligned(current: string, prefix: number, alignTo: number): DottedQuad {
    const alignment = Math.max(blockSize(prefix), blockSize(alignTo));
    return formatIpv4(Math.ceil(readIpv4(current) / alignment) * alignment);
}

export interface Allocation {
    name: string;
    network: string;
    size: number;
    cidr: Cidr;
}

/** Fills [gapStart, gapEnd) with the largest aligned blocks that fit. */
export function spareBlocks(gapStart: number, gapEnd: number): Allocation[] {
    const spares: Allocation[] = [];
    while (gapStart < gapEnd) {
        let size = 32;
        for (let candidate = 1; candidate <= 32; candidate++) {
            const span = blockSize(candidate);
            if (gapStart % span === 0 && gapStart + span <= gapEnd) {
                size = candidate;
                break;
            }
        }
        const network = formatIpv4(gapStart);
        spares.push({ name: '(spare)', network, size, cidr: toCidr(network, size) });
        gapStart += blockSize(size);
    }
    return spares;
}

// --- Cloud provider rules ------------------------------------------------------------------------------

/** Adding a mode to OperatingMode does not compile until its rules are here. */
export const PROVIDER_RULES = {
    // firstUsable counts from the network address, lastUsable back from the broadcast address
    Standard: { smallest: 32, firstUsable: 1, lastUsable: 1, prefixPattern: '^([12]?[0-9]|3[0-2])$' },
    // Both keep three addresses after the network address: router or gateway, then DNS or future use
    AWS: { smallest: 28, firstUsable: 4, lastUsable: 1, prefixPattern: '^(1?[0-9]|2[0-8])$' },
    AZURE: { smallest: 29, firstUsable: 4, lastUsable: 1, prefixPattern: '^([12]?[0-9])$' },
    // GCP keeps the first two (network, default gateway) and the last two (future use, broadcast)
    GCP: { smallest: 29, firstUsable: 2, lastUsable: 2, prefixPattern: '^([12]?[0-9])$' },
    // OCI keeps one after the network address: the default gateway
    OCI: { smallest: 30, firstUsable: 2, lastUsable: 1, prefixPattern: '^([12]?[0-9]|30)$' },
} as const satisfies Record<OperatingMode, { smallest: Ipv4Prefix; firstUsable: number; lastUsable: number; prefixPattern: string }>;

export function usableFirst(network: Ipv4, prefix: number, mode: OperatingMode): Ipv4 {
    return prefix < 31 ? ((network + PROVIDER_RULES[mode].firstUsable) as Ipv4) : network;
}

export function usableLast(network: Ipv4, prefix: number, mode: OperatingMode): Ipv4 {
    const last = lastAddress(network, prefix);
    return prefix < 31 ? ((last - PROVIDER_RULES[mode].lastUsable) as Ipv4) : last;
}

// --- Address types -------------------------------------------------------------------------------------

const SPECIAL_RANGES: readonly (readonly [Exclude<Ipv4AddressType, 'mixed' | 'public'>, Ipv4Block])[] = [
    ['rfc1918', block('10.0.0.0/8')],
    ['rfc1918', block('172.16.0.0/12')],
    ['rfc1918', block('192.168.0.0/16')],
    ['rfc6598', block('100.64.0.0/10')],
    ['rfc2544', block('198.18.0.0/15')],
];

/** A subnet that is only partly inside a special range, such as 10.0.0.0/7, is 'mixed'. */
export function addressType(ip: string, prefix = 32): Ipv4AddressType {
    const first = readIpv4(ip);
    const last = lastAddress(first, prefix);
    for (const [type, range] of SPECIAL_RANGES) {
        if (first >= range.first && last <= range.last) return type;
        if (first <= range.last && last >= range.first) return 'mixed';
    }
    return 'public';
}

const ADDRESS_TYPE_LABELS: Record<Ipv4AddressType, string> = {
    rfc1918: 'RFC1918',
    rfc6598: 'RFC6598',
    rfc2544: 'RFC2544',
    mixed: 'Mixed',
    public: 'Public',
};

export function addressTypeLabel(ip: string, prefix = 32): string {
    return ADDRESS_TYPE_LABELS[addressType(ip, prefix)];
}

// --- Position keys ---------------------------------------------------------------------------------------

/**
 * A subnet's position among same-sized subnets in a base network, then its prefix length in base 36.
 * In 10.0.0.0/16, "7k" is 10.0.112.0/20: position 7 (from 0) of the /20s. Moving a design to another
 * base network keeps every key and changes only the base.
 */
export function nthSubnetKey(baseNetwork: string, subnet: string): string {
    const [baseIp] = cidrParts(baseNetwork);
    const [ip, prefix] = cidrParts(subnet);
    const position = (readIpv4(ip) - readIpv4(baseIp)) >>> (32 - prefix);
    return `${position}${prefix.toString(36)}`;
}

export function subnetFromNthKey(baseNetwork: string, key: string): Cidr {
    const [baseIp] = cidrParts(baseNetwork);
    const prefix = parseInt(key.slice(-1), 36);
    const position = parseInt(key.slice(0, -1), 10);
    return toCidr(formatIpv4(readIpv4(baseIp) + (position << (32 - prefix))), prefix);
}

// --- The family the page uses ----------------------------------------------------------------------------

function facts(network: string, prefix: number, mode: OperatingMode): SubnetFacts {
    const first = readIpv4(network);
    const last = lastAddress(first, prefix);
    const firstHost = usableFirst(first, prefix, mode);
    const lastHost = usableLast(first, prefix, mode);
    const single = prefix >= 32;
    const type = addressType(network, prefix);
    return {
        range: single ? formatIpv4(first) : `${formatIpv4(first)} - ${formatIpv4(last)}`,
        usable: single ? formatIpv4(firstHost) : `${formatIpv4(firstHost)} - ${formatIpv4(lastHost)}`,
        hosts: String(1 + lastHost - firstHost),
        mask: maskText(prefix),
        typeLabel: ADDRESS_TYPE_LABELS[type],
        rowClass: type === 'public' ? '' : `${type}-row`,
    };
}

/** Tries a hundred second-octets on, then the neighbouring blocks. 10.0.0.0/8 has no candidate of its type. */
function suggestMirror(network: string, prefix: number): string {
    const source = readIpv4(network);
    const size = blockSize(prefix);
    const type = addressType(network, prefix);
    const hundredOctetsOn = networkOf(toIpv4(source + 100 * 2 ** 16), prefix);
    for (const candidate of [hundredOctetsOn, source + size, source - size]) {
        const inRange = candidate >= 0 && candidate + size <= 2 ** 32;
        if (inRange && candidate !== source && addressType(formatIpv4(candidate), prefix) === type) {
            return formatIpv4(candidate);
        }
    }
    return '';
}

export const ipv4: Family = {
    id: 'ipv4',
    columns: { usable: 'Usable IPs', hosts: 'Hosts', mask: 'Mask' },
    modes: ['Standard', 'AZURE', 'AWS', 'GCP', 'OCI'],
    smallestPrefix: mode => PROVIDER_RULES[mode].smallest,
    prefixPattern: mode => PROVIDER_RULES[mode].prefixPattern,
    isAddress: text => IPV4_PATTERN.test(text),
    isPrefix: text => /^([12]?[0-9]|3[0-2])$/.test(text),
    canonical: address => formatIpv4(readIpv4(address)),
    networkOf: networkText,
    split: splitNetwork,
    contains(outer, inner) {
        const [outerIp, outerPrefix] = cidrParts(outer);
        const [innerIp, innerPrefix] = cidrParts(inner);
        const start = readIpv4(outerIp);
        const target = readIpv4(innerIp);
        return outerPrefix <= innerPrefix && target >= start && target <= lastAddress(start, outerPrefix);
    },
    compare: (a, b) => readIpv4(a) - readIpv4(b),
    rebase: (subnet, from, to) => subnetFromNthKey(to, nthSubnetKey(from, subnet)),
    facts,
    suggestMirror,
};
