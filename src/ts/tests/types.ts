// Compile-time tests, run by `npm run typecheck` and left out of the build. Each @ts-expect-error fails
// the check if the line below it ever starts to compile.

import type { Cidr, Family, OperatingMode } from '../net/family.js';
import { block, lastAddress, maskText, parseIpv4, PROVIDER_RULES, readIpv4, usableFirst, type Ipv4, type Ipv4Prefix } from '../net/ipv4.js';
import { formatIpv6, networkOf, parseIpv6, type Ipv6 } from '../net/ipv6.js';
import { parseDesign, type Design, type SubnetNode } from '../design.js';
import { parseSubnetRequests } from '../allocate.js';

// Constants: the compiler knows the limits of IPv4
block('198.18.0.0/15');
// @ts-expect-error an octet stops at 255
block('10.0.256.0/24');
// @ts-expect-error a prefix stops at 32
block('10.0.0.0/33');
// @ts-expect-error four octets, not three
block('10.0.0/24');

// An address is not just any number
const address = readIpv4('10.0.0.0');
lastAddress(address, 8);
// @ts-expect-error a plain number has not been checked
lastAddress(167772160, 8);
// @ts-expect-error text from a person might not be an address, so the null must be handled
lastAddress(parseIpv4('10.0.0.0'), 8);

// The two families' numbers cannot be mixed up
const v6 = parseIpv6('2001:db8::');
if (v6 !== null) {
    networkOf(v6, 32);
    formatIpv6(v6);
    // @ts-expect-error an IPv6 address is not an IPv4 address
    lastAddress(v6, 32);
    // @ts-expect-error and an IPv4 address is not an IPv6 address
    networkOf(address, 32);
}
// @ts-expect-error a plain bigint has not been checked
const unchecked: Ipv6 = 1n;
// @ts-expect-error nor has a plain number
const uncheckedV4: Ipv4 = 1;

// The cloud mode cannot be forgotten. Leaving it out once caused wrong AWS host counts.
usableFirst(address, 24, 'AWS');
// @ts-expect-error the mode is required
usableFirst(address, 24);
// @ts-expect-error not a supported mode
usableFirst(address, 24, 'DigitalOcean');
// Every mode has rules, and a rule's smallest subnet is a real prefix length
const smallest: Record<OperatingMode, Ipv4Prefix> = {
    Standard: PROVIDER_RULES.Standard.smallest,
    AWS: PROVIDER_RULES.AWS.smallest,
    AZURE: PROVIDER_RULES.AZURE.smallest,
    GCP: PROVIDER_RULES.GCP.smallest,
    OCI: PROVIDER_RULES.OCI.smallest,
};
maskText(smallest.AWS);

// A design is only a design once parseDesign() has checked it
declare const family: Family;
const design: Design = parseDesign(family, JSON.parse('{}'));
// @ts-expect-error parsed JSON is not a design
const unparsed: Design = JSON.parse('{}') as unknown;
// @ts-expect-error a subnet key is a CIDR, not any text
const notACidr: Cidr = '10.0.0.0';
const node: SubnetNode = { _note: 'web', '10.0.0.0/25': {}, '10.0.0.128/25': {} };
// @ts-expect-error a note is text
const badNote: SubnetNode = { _note: 5 };

// A result that can fail must be checked before its value is used
const requests = parseSubnetRequests('web /24');
// @ts-expect-error errors and requests are on different branches
requests.requests;
if (requests.ok) requests.requests;

export { badNote, design, node, notACidr, unchecked, uncheckedV4, unparsed };
