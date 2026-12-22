// What the page needs from an address family. The page works in text, because the design format is text;
// each family keeps its own number type (IPv4: number, IPv6: bigint) inside its module.

export type FamilyId = 'ipv4' | 'ipv6';

export type OperatingMode = 'Standard' | 'AWS' | 'AZURE' | 'GCP' | 'OCI';

/** A network and its prefix length, such as 10.0.0.0/8 or 2001:db8::/32. */
export type Cidr = `${string}/${number}`;

/** The text of one table row's computed cells. */
export interface SubnetFacts {
    /** First and last address. */
    range: string;
    /** IPv4: usable addresses. IPv6: how many /64 networks fit. */
    usable: string;
    /** IPv4: usable host count. IPv6: address count. */
    hosts: string;
    /** IPv4: dotted mask. IPv6: the network address written in full. */
    mask: string;
    /** Shown in the Type column. */
    typeLabel: string;
    /** CSS class for the row, or '' for none. */
    rowClass: string;
}

/** Column headings that differ between families. */
export interface ColumnLabels {
    usable: string;
    hosts: string;
    mask: string;
}

export interface Family {
    readonly id: FamilyId;
    readonly columns: ColumnLabels;
    /** The cloud modes this family has rules for. */
    readonly modes: readonly OperatingMode[];
    /** The longest prefix a subnet may have in a mode. */
    smallestPrefix(mode: OperatingMode): number;

    /** A regular expression for the prefix lengths a mode allows, for the size field's pattern attribute. */
    prefixPattern(mode: OperatingMode): string;

    /** True for a well-formed address. Use this on anything a person or a file supplied. */
    isAddress(text: string): boolean;
    /** True for a prefix length this family has, written without a sign or spaces. */
    isPrefix(text: string): boolean;
    /** The address written the way this family prints it. */
    canonical(address: string): string;

    /** The network that holds `address` at this prefix length. */
    networkOf(address: string, prefix: number): string;
    /** The two halves of a network. */
    split(network: string, prefix: number): [Cidr, Cidr];
    /** True when `inner` lies wholly inside `outer`. */
    contains(outer: Cidr, inner: Cidr): boolean;
    /** Orders addresses by value. */
    compare(a: string, b: string): number;
    /** Moves a subnet from one base network to another of the same size, keeping its position. */
    rebase(subnet: Cidr, from: Cidr, to: Cidr): Cidr;

    facts(network: string, prefix: number, mode: OperatingMode): SubnetFacts;
    /** A network of the same size and type that does not overlap this one, or '' when there is none. */
    suggestMirror(network: string, prefix: number): string;
}

/** Splits "address/prefix" at the slash. The caller has already checked the text is a CIDR. */
export function cidrParts(cidr: string): [address: string, prefix: number] {
    const slash = cidr.indexOf('/');
    return [cidr.slice(0, slash), Number(cidr.slice(slash + 1))];
}

export function toCidr(network: string, prefix: number): Cidr {
    return `${network}/${prefix}`;
}

/** Family.contains, for a family that reads addresses as T and finds the last address of a block. */
export function containsWith<T extends number | bigint>(
    read: (address: string) => T,
    lastAddress: (network: T, prefix: number) => T,
): Family['contains'] {
    return (outer, inner) => {
        const [outerAddress, outerPrefix] = cidrParts(outer);
        const [innerAddress, innerPrefix] = cidrParts(inner);
        const start = read(outerAddress);
        const target = read(innerAddress);
        return outerPrefix <= innerPrefix && target >= start && target <= lastAddress(start, outerPrefix);
    };
}
