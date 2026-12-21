# Formal model of the subnet maths

`invariants.dfy` proves what the page takes for granted about a design and about auto-allocation.
`bitvectors.smt2` proves, with z3, that the 32-bit operators in `ipv4.ts` compute what the model's arithmetic says.

`subnet.dfy` is a Dafny model of the pure IPv4/CIDR functions in `src/ts/net/ipv4.ts` and `src/ts/design.ts`, with proofs
of their properties. `ipv6.dfy` does the same for `src/ts/net/ipv6.ts`. `vectors.dfy` prints test vectors computed by
both models, stored as `vectors.json`. `src/tests/formal-conformance.spec.ts` runs the real compiled functions in the
browser against those vectors.

## Run

```bash
npm run verify-proofs                     # dafny verify + check vectors.json is current + z3 on bitvectors.smt2
npm run verify-proofs -- --write-vectors  # regenerate vectors.json after changing the model
dafny verify formal/*.dfy                 # proofs only
node formal/invariants.check.mjs          # after npm run build: the same invariants, tried on the built code
```

This needs Dafny 4.x and `z3` on the PATH; the vector step also needs `python3`. The whole gate takes about
ten seconds. `invariants.check.mjs` takes longer and is not part of it: run it by hand after changing
`design.ts` or `allocate.ts`. The lefthook pre-push `verify-proofs` command skips with a notice when
`dafny` is not installed, and skips the z3 step when `z3` is not on the PATH.

## What is proved

| Function | Model | Lemmas | Guarantee |
|---|---|---|---|
| `readIpv4` / `formatIpv4` | `ToInt` / `Octets` | `QuadRoundTrip`, `IntRoundTrip`, `ToIntInRange` | Each inverts the other on all dotted quads and all 32-bit integers. |
| `networkText` | `NetworkOf` | `NetworkOfSpec`, `NetworkOfIdempotent`, `NetworkOfNested` | The result is aligned, contains the address, is the unique such block and the largest aligned address not above it. Applying it twice changes nothing, and applying a finer prefix first changes nothing. |
| `networkOf` mask | `GetNetworkLoop` (bv32) | `FirstClear`, `LaterClearIsNoOp` | The code computes `address & prefixMask(prefix)`. The model proves that this mask equals the loop `ipInt &= ~ 1 << i` that earlier versions ran, and that the loop's first pass clears every host bit. |
| `splitNetwork` | `SplitLo` / `SplitHi` | `SplitSpec`, `SplitPartition`, `SplitHiNetwork` | Both halves are aligned to `/len+1`, sit next to each other, exactly partition the parent, and the upper half maps back to the parent. |
| `nthSubnetKey` / `subnetFromNthKey` (moving a design to another base network) | `NthIndex`, `FromNth`, `EncodeKey`, `DecodeKey` | `NthRoundTrip`, `DecRoundTrip`, `B36RoundTrip`, `KeyRoundTrip`, `ShareKeyRoundTrip`, `ShareKeyInjective` | Encoding any aligned subnet inside the base and then decoding it gives back the same subnet and prefix. The index is below `2^(subLen-baseLen)`, and distinct subnets get distinct keys, so moving a design to another base network cannot move, merge or resize subnets within it. |
| `spareBlocks` (auto-allocation gap filler) | `SpareBlocks` | `BestSizeSpec`, `SpareBlocksSpec`, `TilesBounds`, `TilesDisjoint` | The spare blocks tile the gap exactly, with no gaps and no overlaps. Each block is aligned and is the largest CIDR block (`/1`..`/32`) that fits at its start. The search always finds a fit, so the `/32` fallback is never needed for a non-empty gap. |
| `usableFirst` / `usableLast` / host count | `UsableFirst`, `UsableLast`, `Hosts` | `UsableRangeSpec` | For every prefix a mode allows (`len <= PROVIDER_RULES[mode].smallest`), the usable range is non-empty and lies inside the subnet. Its size is the block size minus the provider's documented reservation (Standard 2, AWS 5, Azure 5, GCP 4, OCI 3), stated as a separate table rather than copied from the code. `/31` and `/32` reserve nothing. |
| `sortTree` order | `CompareOctets` | `LexOrder`, `CompareMatchesIntOrder` | Comparing octet by octet orders addresses exactly by their integer value. |

### IPv6 (`ipv6.dfy`)

| Function | Model | Lemmas | Guarantee |
|---|---|---|---|
| The eight groups of an address (`parseIpv6`, `groupsOf`) | `FromGroups` / `ToGroups` | `GroupsRoundTrip`, `IntRoundTrip`, `AddressGroups`, `GroupsAddress` | Eight 16-bit groups and one number below 2^128 are the same information: each conversion inverts the other. |
| One group as hex text | `NatToHex` / `ParseHex` | `HexRoundTrip`, `GroupHexLength` | The text has no leading zeros (RFC 5952 4.1), is at most four digits, and reads back as the same number. |
| `formatIpv6` and the `::` in `parseIpv6` | `Best`, `Compress`, `Expand` | `BestSpec`, `CompressIsLongestFirst`, `CompressRoundTrip` | `::` replaces a run of zero groups that no other run is longer than and that every earlier run is shorter than (RFC 5952 4.2.1 and 4.2.3), and never a single group (4.2.2). What is written is something the reader accepts, and it reads back as the same eight groups. |
| `networkOf`, `lastAddress` | `NetworkOf`, `LastAddress` | `NetworkOfSpec`, `NetworkOfIdempotent`, `NetworkOfNested`, `NetworkInSpace` | As for IPv4, and the block never runs past the end of the address space. |
| `ipv6.contains` | `Contains` | `ContainsSpec`, `NestedOrDisjoint` | The code only checks where the inner block starts. For aligned blocks that is the same as the whole inner block being inside. Two aligned blocks never partly overlap. |
| `ipv6.split` | `SplitLo` / `SplitHi` | `SplitSpec`, `SplitPartition`, `SplitJoin` | Both halves are aligned, sit next to each other and exactly partition the parent, and each maps back to the parent. |
| `ipv6.rebase` (Mirror, and Go with a new network) | `Rebase` | `RebaseSpec`, `RebaseInjective`, `RebaseSplit` | A subnet of the old base lands inside the new base, still aligned, at the same offset. Different subnets stay different, and moving commutes with splitting, so the whole tree moves intact. |
| `count64s`, the Addresses column | `Count64`, `BlockSize` | `Count64Spec` | The number of `/64` networks times 2^64 is the block size. |
| `addressType` (Type column) | `Ranges`, `Classify` | `NamedMeansInside`, `MixedMeansContains`, `ReservedMeansApart` | A named type means the whole subnet is inside a range of that type. Mixed means the subnet holds a whole special range and more. Reserved means it touches none. |

### The design and auto-allocation (`invariants.dfy`)

| Code | Model | Lemmas | Guarantee |
|---|---|---|---|
| A design made by Go, Split and Join (`design.ts`, `table.ts`) | `Tree`, `Rows` | `RowsTile`, `AnalysisIsAlwaysClean`, `RowsWithinMode` | The rows tile the base network exactly, in address order, each aligned. So "Analyze Network" can only report 100% used, no gaps and no overlaps for such a design. A design no deeper than the cloud mode allows has no row below the mode's minimum. |
| `findParent` | `Contains` | `FindParentHasOneWayDown` | A subnet inside a split parent is inside exactly one half, so the search has one way down. |
| `planAllocation` | `Plan`, `PlanEnd`, `Boundary`, `AlignUp` | `AlignUpSpec`, `PlanSpec`, `LargestFirstLeavesNoGap`, `AlignToCoarserIsSafe` | For any requests, padding and alignment size, the plan is aligned blocks laid end to end from the start of the base, and it ends inside the base. Largest first needs no spare blocks. |
| Why the loop is written as it is | | `CounterexampleAlignToFinerThanRequest`, `CounterexampleBoundaryPastTheBase`, `CounterexampleWrapAtTheTop` | Three inputs that broke an earlier loop, each as a verified fact of the arithmetic. `src/tests/invariants.spec.ts` runs them against the page. |

`parseDesign` refuses an imported design that is not such a tree, so the model's `Tree` covers imports too.
That check is tested (`src/tests/invariants.spec.ts`), not proved.

### 32-bit operators (`bitvectors.smt2`)

For every prefix length, on all 2^32 addresses: `address & prefixMask(prefix)` is the address minus its
remainder by the block size; reading a printed address gives the address back, with every octet 0 to 255;
`subnetFromNthKey(to, nthSubnetKey(from, subnet))` is `subnet - from + to` modulo 2^32; and the upper half of
a split is the same whether made with `+` (IPv4) or `|` (IPv6, at 32 bits).

`dafny verify formal/*.dfy` reports 0 errors and no warnings. The proofs use no `assume`,
`{:axiom}` or `{:verify false}`. `GetNetworkLoop` uses `{:isolate_assertions}`, which only
changes how the verifier splits the work.

## What is assumed (the trusted gap)

- **IPv6 text is modelled as groups, not characters.** The model covers which groups are written and how
  `::` is filled in again, and each group's hex digits. Splitting the text at the colons, the dotted
  IPv4 tail and the rejection of malformed text are not modelled; `src/tests/ipv6.spec.ts` tests them.
- **IPv6 code uses `bigint` masks, the model uses arithmetic.** `address & mask` and `lower | bit` are
  checked against the model's subtraction and addition on about 1,400 vectors, including every pattern of
  zero and non-zero groups and every prefix length from `/0` to `/128`. That is a test, not a proof.
- **The special ranges are checked when the vectors are made, not proved.** The address type lemmas
  assume each range starts on its own boundary. `vectors.dfy` stops with an error if one does not.
- **JavaScript semantics are not modelled.** The model uses unbounded naturals, but `ipv4.ts`
  uses JS numbers and 32-bit signed bitwise operators (`<<` wraps, `>>> 0` normalises, and
  `x >>> 32` is `x >>> 0`). No proof shows that the JS matches the model. The conformance spec
  checks it on about 550 vectors, including edge cases: `0.0.0.0`, `255.255.255.255`, `/0`
  inside `/0` (where JS shifts by 32), `/31`, `/32`, and share keys whose `nth << size`
  overflows int32. It is a test, not a proof.
- **The bit-level bridge is proved for the operators, not for the text.** `bitvectors.smt2` proves the
  mask, octet and shift identities on 32-bit values. That `parseInt` and template strings turn digits
  into those values and back is checked by the vectors, not proved.
- **The design is modelled as a tree, the code keeps it as nested objects.** That `splitSubnet` and
  `joinSubnet` keep the objects in the model's shape is checked by `invariants.check.mjs` on random
  sequences of changes, not proved.
- **String parsing is modelled only for well-formed keys.** `ParseDec` and `B36Val` model
  `parseInt(s, 10)` and `parseInt(c, 36)` on digit-only input. Malformed URLs are out of scope.
- **Only the pure core is in scope.** DOM rendering, event handlers and browser history are not
  modelled. The Playwright suites still cover them.
- **Provider reservations** come from `AGENTS.md` and the provider docs linked in `main.ts`.
  If a provider changes its rules, the `DocumentedReserved` table must change as well.
