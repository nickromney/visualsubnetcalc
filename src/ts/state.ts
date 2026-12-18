// What the page is showing. One object, so that every module reads and changes the same design.

import type { Family, OperatingMode } from './net/family.js';
import { ipv4 } from './net/ipv4.js';
import { ipv6 } from './net/ipv6.js';
import type { SubnetTree } from './design.js';

/** ipv6.html sets data-family="ipv6" on its <html> element. Every other page is IPv4. */
export const family: Family = document.documentElement.dataset['family'] === 'ipv6' ? ipv6 : ipv4;

export interface AppState {
    /** The design. Empty only until the first render. */
    tree: SubnetTree;
    /** The base network's prefix length. Rows with a longer prefix can be joined. */
    basePrefix: number;
    mode: OperatingMode;
    /** The IP, CIDR, Mask and Type columns. */
    additionalColumns: boolean;
    /** The row that Enter and Escape act on. */
    focusedRow: HTMLTableRowElement | null;
}

export const app: AppState = {
    tree: {},
    basePrefix: 0,
    mode: 'Standard',
    additionalColumns: false,
    focusedRow: null,
};
