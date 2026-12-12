# Formal model of the subnet maths

`subnet.dfy` is a Dafny model of the pure IPv4/CIDR functions in `src/js/main.js`, with proofs
of their properties. `vectors.dfy` prints test vectors computed by that model, stored as
`vectors.json`. `src/tests/formal-conformance.spec.ts` runs the real `main.js` functions in the
browser against those vectors.

## Run

```bash
npm run verify-proofs                     # dafny verify + check vectors.json is current
npm run verify-proofs -- --write-vectors  # regenerate vectors.json after changing the model
dafny verify formal/*.dfy                 # proofs only
```

This needs Dafny 4.x with z3; the vector step also needs `python3`. The lefthook pre-push
`verify-proofs` command skips with a notice when `dafny` is not installed.

## What is proved

| JS function | Model | Lemmas | Guarantee |
|---|---|---|---|
| `ip2int` / `int2ip` | `ToInt` / `Octets` | `QuadRoundTrip`, `IntRoundTrip`, `ToIntInRange` | Each inverts the other on all dotted quads and all 32-bit integers. |
| `get_network` | `NetworkOf` | `NetworkOfSpec`, `NetworkOfIdempotent`, `NetworkOfNested` | The result is aligned, contains the address, is the unique such block and the largest aligned address not above it. Applying it twice changes nothing, and applying a finer prefix first changes nothing. |
| `get_network` loop | `GetNetworkLoop` (bv32) | `FirstClear`, `LaterClearIsNoOp` | The JS loop `ipInt &= ~ 1 << i` equals `ip & HostMask(len)`. JS reads it as `(~1) << i`, so the first pass clears every host bit and the later passes do nothing. |
| `split_network` | `SplitLo` / `SplitHi` | `SplitSpec`, `SplitPartition`, `SplitHiNetwork` | Both halves are aligned to `/len+1`, sit next to each other, exactly partition the parent, and the upper half maps back to the parent. |
| `getNthSubnet` / `getSubnetFromNth` (share URLs) | `NthIndex`, `FromNth`, `EncodeKey`, `DecodeKey` | `NthRoundTrip`, `DecRoundTrip`, `B36RoundTrip`, `KeyRoundTrip`, `ShareKeyRoundTrip`, `ShareKeyInjective` | Encoding any aligned subnet inside the base and then decoding it gives back the same subnet and prefix. The index is below `2^(subLen-baseLen)`, and distinct subnets get distinct keys, so minifying a design for a URL cannot move, merge or resize subnets. |
| `spareBlocks` (auto-allocation gap filler) | `SpareBlocks` | `BestSizeSpec`, `SpareBlocksSpec`, `TilesBounds`, `TilesDisjoint` | The spare blocks tile the gap exactly, with no gaps and no overlaps. Each block is aligned and is the largest CIDR block (`/1`..`/32`) that fits at its start. The search always finds a fit, so the `/32` fallback is never needed for a non-empty gap. |
| `subnet_usable_first` / `subnet_usable_last` / host count | `UsableFirst`, `UsableLast`, `Hosts` | `UsableRangeSpec` | For every prefix a mode allows (`len <= minSubnetSizes[mode]`), the usable range is non-empty and lies inside the subnet. Its size is the block size minus the provider's documented reservation (Standard 2, AWS 5, Azure 5, OCI 3), stated as a separate table rather than copied from the code. `/31` and `/32` reserve nothing. |
| `sortIPCIDRs` comparator | `CompareOctets` | `LexOrder`, `CompareMatchesIntOrder` | Comparing octet by octet orders addresses exactly by their integer value. |

`dafny verify formal/*.dfy` reports 0 errors and no warnings. The proofs use no `assume`,
`{:axiom}` or `{:verify false}`. `GetNetworkLoop` uses `{:isolate_assertions}`, which only
changes how the verifier splits the work.

## What is assumed (the trusted gap)

- **JavaScript semantics are not modelled.** The model uses unbounded naturals, but `main.js`
  uses JS numbers and 32-bit signed bitwise operators (`<<` wraps, `>>> 0` normalises, and
  `x >>> 32` is `x >>> 0`). No proof shows that the JS matches the model. The conformance spec
  checks it on about 550 vectors, including edge cases: `0.0.0.0`, `255.255.255.255`, `/0`
  inside `/0` (where JS shifts by 32), `/31`, `/32`, and share keys whose `nth << size`
  overflows int32. It is a test, not a proof.
- **The bit-level bridge is checked, not proved.** `GetNetworkLoop` shows that the loop equals
  `ip & HostMask(len)` on `bv32`. That this equals the arithmetic `NetworkOf` is checked by the
  `get_network` vectors, not proved.
- **String parsing is modelled only for well-formed keys.** `ParseDec` and `B36Val` model
  `parseInt(s, 10)` and `parseInt(c, 36)` on digit-only input. Malformed URLs are out of scope.
- **Only the pure core is in scope.** DOM rendering, jQuery handlers, the auto-allocation driver
  loop (padding, alignment and the "not enough space" checks) and `mutate_subnet_map` are not
  modelled. The Playwright suites still cover them.
- **Provider reservations** come from `AGENTS.md` and the provider docs linked in `main.js`.
  If a provider changes its rules, the `DocumentedReserved` table must change as well.
