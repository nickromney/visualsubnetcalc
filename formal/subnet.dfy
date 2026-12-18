// Formal model of the pure IPv4/CIDR core of src/ts/net/ipv4.ts.
// See formal/README.md for what is proved, what is assumed, and how the model is tied
// to the JavaScript implementation (formal/vectors.dfy + src/tests/formal-conformance.spec.ts).

module Subnet {

  // ---------------------------------------------------------------------------
  // Arithmetic helpers
  // ---------------------------------------------------------------------------

  function Pow2(k: nat): (r: nat)
    ensures r >= 1
  {
    if k == 0 then 1 else 2 * Pow2(k - 1)
  }

  lemma Pow2Add(a: nat, b: nat)
    ensures Pow2(a + b) == Pow2(a) * Pow2(b)
  {
    if a > 0 { Pow2Add(a - 1, b); }
  }

  lemma MulLe(a: nat, b: nat, c: nat)
    requires a <= b
    ensures a * c <= b * c
  {}

  // Euclidean division is unique: n == q*B + r with 0 <= r < B fixes q and r.
  lemma DivModUnique(n: nat, B: nat, q: nat, r: nat)
    requires B >= 1 && r < B
    requires n == q * B + r
    ensures n / B == q && n % B == r
  {
    var q' := n / B;
    var r' := n % B;
    assert n == q' * B + r';
    if q' < q {
      MulLe(q' + 1, q, B);
      assert (q' + 1) * B == q' * B + B;
      assert false;
    } else if q' > q {
      MulLe(q + 1, q', B);
      assert (q + 1) * B == q * B + B;
      assert false;
    }
  }

  lemma MulMod(x: nat, y: nat)
    requires x >= 1
    ensures (x * y) % x == 0 && (x * y) / x == y
    ensures (y * x) % x == 0 && (y * x) / x == y
  {
    assert x * y == y * x;
    DivModUnique(y * x, x, y, 0);
  }

  lemma DivNonneg(d: int, B: int)
    requires d >= 0 && B >= 1
    ensures d / B >= 0
  {
    var q := d / B;
    if q < 0 {
      assert B * q <= -B by { assert B * (q + 1) <= 0; }
      assert false;
    }
  }

  lemma DivModFacts(n: nat, B: nat)
    requires B >= 1
    ensures n == (n / B) * B + n % B
    ensures n % B < B && n % B <= n
    ensures n % B == 0 ==> n == (n / B) * B
  {
    assert n == B * (n / B) + n % B;
    assert B * (n / B) == (n / B) * B;
  }

  const TWO32: nat := 4294967296

  lemma Pow2_32()
    ensures Pow2(32) == TWO32
  {
    assert Pow2(1) == 2;
    assert Pow2(2) == 4;
    Pow2Add(2, 2);
    Pow2Add(4, 4);
    Pow2Add(8, 8);
    Pow2Add(16, 16);
  }

  type Addr = n: nat | n < TWO32
  type PrefixLen = n: nat | n <= 32

  // Number of addresses in a /len block (JS: subnet_addresses).
  function BlockSize(len: PrefixLen): nat
  {
    Pow2(32 - len)
  }

  predicate Aligned(a: nat, len: PrefixLen)
  {
    a % BlockSize(len) == 0
  }

  // Block a/aLen lies inside block b/bLen.
  predicate Within(a: nat, aLen: PrefixLen, b: nat, bLen: PrefixLen)
  {
    b <= a && a + BlockSize(aLen) <= b + BlockSize(bLen)
  }

  // ---------------------------------------------------------------------------
  // 1. Dotted-quad codec (JS: ip2int / int2ip)
  // ---------------------------------------------------------------------------

  predicate IsOctet(x: nat) { x < 256 }

  function ToInt(a: nat, b: nat, c: nat, d: nat): nat
    requires IsOctet(a) && IsOctet(b) && IsOctet(c) && IsOctet(d)
  {
    ((a * 256 + b) * 256 + c) * 256 + d
  }

  function Octets(n: Addr): (nat, nat, nat, nat)
  {
    (n / 16777216, (n / 65536) % 256, (n / 256) % 256, n % 256)
  }

  lemma ToIntInRange(a: nat, b: nat, c: nat, d: nat)
    requires IsOctet(a) && IsOctet(b) && IsOctet(c) && IsOctet(d)
    ensures ToInt(a, b, c, d) < TWO32
  {}

  // int2ip(ip2int(q)) == q for every dotted quad of octets.
  lemma QuadRoundTrip(a: nat, b: nat, c: nat, d: nat)
    requires IsOctet(a) && IsOctet(b) && IsOctet(c) && IsOctet(d)
    ensures Octets(ToInt(a, b, c, d) as Addr) == (a, b, c, d)
  {
    var n := ToInt(a, b, c, d);
    var x := (a * 256 + b) * 256 + c;
    DivModUnique(n, 256, x, d);
    DivModUnique(x, 256, a * 256 + b, c);
    DivModUnique(a * 256 + b, 256, a, b);
    assert n / 65536 == (n / 256) / 256;
    assert n / 16777216 == (n / 65536) / 256;
  }

  // ip2int(int2ip(n)) == n for every 32-bit integer.
  lemma IntRoundTrip(n: Addr)
    ensures var (a, b, c, d) := Octets(n);
      IsOctet(a) && IsOctet(b) && IsOctet(c) && IsOctet(d) && ToInt(a, b, c, d) == n
  {
    assert n / 65536 == (n / 256) / 256;
    assert n / 16777216 == (n / 65536) / 256;
  }

  // ---------------------------------------------------------------------------
  // 2. Network address of an address at a prefix length (JS: get_network)
  // ---------------------------------------------------------------------------

  function NetworkOf(ip: Addr, len: PrefixLen): Addr
  {
    DivModFacts(ip, BlockSize(len));
    ip - ip % BlockSize(len)
  }

  // The network address is aligned, contains ip, is the largest aligned address not
  // above ip, and is the unique aligned block containing ip.
  lemma NetworkOfSpec(ip: Addr, len: PrefixLen)
    ensures Aligned(NetworkOf(ip, len), len)
    ensures NetworkOf(ip, len) <= ip < NetworkOf(ip, len) + BlockSize(len)
    ensures forall x: nat :: Aligned(x, len) && x <= ip ==> x <= NetworkOf(ip, len)
    ensures forall x: nat :: Aligned(x, len) && x <= ip < x + BlockSize(len) ==> x == NetworkOf(ip, len)
  {
    var B := BlockSize(len);
    var q := ip / B;
    DivModFacts(ip, B);
    assert NetworkOf(ip, len) == q * B;
    MulMod(B, q);
    forall x: nat | Aligned(x, len) && x <= ip
      ensures x <= NetworkOf(ip, len)
    {
      var k := x / B;
      DivModFacts(x, B);
      if k > q {
        MulLe(q + 1, k, B);
        assert (q + 1) * B == q * B + B;
        assert false;
      }
      MulLe(k, q, B);
    }
    forall x: nat | Aligned(x, len) && x <= ip < x + B
      ensures x == NetworkOf(ip, len)
    {
      var k := x / B;
      DivModFacts(x, B);
      if k < q {
        MulLe(k + 1, q, B);
        assert (k + 1) * B == k * B + B;
        assert false;
      }
    }
  }

  lemma NetworkOfIdempotent(ip: Addr, len: PrefixLen)
    ensures NetworkOf(NetworkOf(ip, len), len) == NetworkOf(ip, len)
  {
    NetworkOfSpec(ip, len);
    NetworkOfSpec(NetworkOf(ip, len), len);
  }

  lemma MulAssoc(a: nat, b: nat, c: nat)
    ensures a * (b * c) == (a * b) * c
  {}

  lemma AlignedCoarser(x: nat, coarse: PrefixLen, fine: PrefixLen)
    requires coarse <= fine
    requires Aligned(x, coarse)
    ensures Aligned(x, fine)
  {
    var Bf := BlockSize(fine);
    var Bc := BlockSize(coarse);
    var m := Pow2(fine - coarse);
    Pow2Add(fine - coarse, 32 - fine);
    assert 32 - coarse == (fine - coarse) + (32 - fine);
    assert Bc == m * Bf;
    var k := x / Bc;
    DivModFacts(x, Bc);
    assert x == k * Bc;
    MulAssoc(k, m, Bf);
    assert x == (k * m) * Bf;
    MulMod(Bf, k * m);
  }

  // Taking the coarser network of a finer network gives the coarser network directly.
  lemma NetworkOfNested(ip: Addr, fine: PrefixLen, coarse: PrefixLen)
    requires coarse <= fine
    ensures NetworkOf(NetworkOf(ip, fine), coarse) == NetworkOf(ip, coarse)
  {
    var nf := NetworkOf(ip, fine);
    var nc := NetworkOf(ip, coarse);
    NetworkOfSpec(ip, fine);
    NetworkOfSpec(ip, coarse);
    NetworkOfSpec(nf, coarse);
    AlignedCoarser(nc, coarse, fine);
    assert nc <= nf;
  }

  // Bit-level model of the JS loop in get_network:
  //   for (let i = 31 - netSize; i >= 0; i--) { ipInt &= ~ 1 << i; }
  // JS parses `~ 1 << i` as `(~1) << i`, which clears bits 0..i (not only bit i).
  // The first iteration therefore applies the whole host mask; later ones are no-ops.
  opaque function HostMask(len: PrefixLen): bv32
  {
    (0xFFFF_FFFF as bv32) << (32 - len)
  }

  opaque function ClearUpTo(i: nat): bv32
    requires i <= 31
  {
    (!(1 as bv32)) << i
  }

  lemma FirstClear(len: PrefixLen)
    requires len <= 31
    ensures ClearUpTo(31 - len) == HostMask(len)
  {
    reveal ClearUpTo();
    reveal HostMask();
  }

  lemma LaterClearIsNoOp(i: nat, len: PrefixLen)
    requires i < 31 - len
    ensures HostMask(len) & ClearUpTo(i) == HostMask(len)
  {
    reveal ClearUpTo();
    reveal HostMask();
  }

  lemma AndAbsorb(a: bv32, m: bv32, x: bv32)
    requires m & x == m
    ensures (a & m) & x == a & m
  {}

  method {:isolate_assertions} GetNetworkLoop(ip: bv32, len: PrefixLen) returns (r: bv32)
    ensures r == ip & HostMask(len)
  {
    r := ip;
    var i: int := 31 - len;
    if i < 0 {
      reveal HostMask();
      assert HostMask(32) == 0xFFFF_FFFF;
      return;
    }
    FirstClear(len);
    r := r & ClearUpTo(i);
    i := i - 1;
    while i >= 0
      invariant -1 <= i <= 30 - len
      invariant r == ip & HostMask(len)
    {
      LaterClearIsNoOp(i, len);
      AndAbsorb(ip, HostMask(len), ClearUpTo(i));
      r := r & ClearUpTo(i);
      i := i - 1;
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Splitting a block into halves (JS: split_network)
  // ---------------------------------------------------------------------------

  function SplitLo(net: nat, len: PrefixLen): nat requires len < 32 { net }
  function SplitHi(net: nat, len: PrefixLen): nat requires len < 32 { net + Pow2(32 - len - 1) }

  lemma SplitSpec(net: nat, len: PrefixLen)
    requires len < 32 && Aligned(net, len)
    ensures Aligned(SplitLo(net, len), len + 1) && Aligned(SplitHi(net, len), len + 1)
    ensures SplitLo(net, len) + BlockSize(len + 1) == SplitHi(net, len)
    ensures SplitHi(net, len) + BlockSize(len + 1) == net + BlockSize(len)
  {
    var h := Pow2(32 - len - 1);
    assert BlockSize(len) == 2 * h;
    assert BlockSize(len + 1) == h;
    AlignedCoarser(net, len, len + 1);
    var k := net / (2 * h);
    DivModFacts(net, 2 * h);
    assert net == k * (2 * h);
    assert net + h == (2 * k + 1) * h;
    MulMod(h, 2 * k + 1);
  }

  // The two halves partition the parent exactly: every address of the parent is in
  // exactly one half, and no address outside the parent is in either.
  lemma SplitPartition(net: nat, len: PrefixLen, x: nat)
    requires len < 32 && Aligned(net, len)
    ensures net <= x < net + BlockSize(len) <==>
      (SplitLo(net, len) <= x < SplitLo(net, len) + BlockSize(len + 1)) !=
      (SplitHi(net, len) <= x < SplitHi(net, len) + BlockSize(len + 1))
  {
    SplitSpec(net, len);
  }

  // The upper half re-joins to the parent block.
  lemma SplitHiNetwork(net: Addr, len: PrefixLen)
    requires len < 32 && Aligned(net, len) && net + BlockSize(len) <= TWO32
    ensures SplitHi(net, len) < TWO32
    ensures NetworkOf(SplitHi(net, len) as Addr, len) == net
  {
    SplitSpec(net, len);
    NetworkOfSpec(SplitHi(net, len) as Addr, len);
  }

  // ---------------------------------------------------------------------------
  // 4. Compact "Nth position" keys in share URLs (JS: getNthSubnet / getSubnetFromNth)
  // ---------------------------------------------------------------------------

  function NthIndex(base: nat, sub: nat, subLen: PrefixLen): nat
    requires base <= sub
  {
    DivNonneg(sub - base, BlockSize(subLen));
    (sub - base) / BlockSize(subLen)
  }

  function FromNth(base: nat, nth: nat, subLen: PrefixLen): nat
  {
    base + nth * BlockSize(subLen)
  }

  // The index is bounded by the number of /subLen blocks in the base, and decoding inverts it.
  lemma NthRoundTrip(base: nat, baseLen: PrefixLen, sub: nat, subLen: PrefixLen)
    requires baseLen <= subLen
    requires Aligned(base, baseLen) && Aligned(sub, subLen)
    requires Within(sub, subLen, base, baseLen)
    ensures NthIndex(base, sub, subLen) < Pow2(subLen - baseLen)
    ensures FromNth(base, NthIndex(base, sub, subLen), subLen) == sub
  {
    var Bs := BlockSize(subLen);
    var Bb := BlockSize(baseLen);
    var c := Pow2(subLen - baseLen);
    Pow2Add(subLen - baseLen, 32 - subLen);
    assert Bb == c * Bs;
    AlignedCoarser(base, baseLen, subLen);
    var kb := base / Bs;
    var ks := sub / Bs;
    DivModFacts(base, Bs);
    DivModFacts(sub, Bs);
    assert base == kb * Bs && sub == ks * Bs;
    if ks < kb {
      MulLe(ks + 1, kb, Bs);
      assert (ks + 1) * Bs == ks * Bs + Bs;
      assert false;
    }
    var n := ks - kb;
    assert sub - base == n * Bs by {
      assert ks * Bs - kb * Bs == (ks - kb) * Bs;
    }
    MulMod(Bs, n);
    assert NthIndex(base, sub, subLen) == n;
    if n >= c {
      MulLe(c, n, Bs);
      assert false;
    }
  }

  // String layer: decimal index followed by one base-36 digit for the prefix length.
  function DecDigit(d: nat): char requires d < 10 { "0123456789"[d] }

  function DecVal(c: char): nat
  {
    if '0' <= c <= '9' then (c as int - '0' as int) as nat else 0
  }

  function NatToDec(n: nat): string
    decreases n
  {
    if n < 10 then [DecDigit(n)] else NatToDec(n / 10) + [DecDigit(n % 10)]
  }

  function ParseDec(s: string): nat
    decreases |s|
  {
    if |s| == 0 then 0 else ParseDec(s[..|s| - 1]) * 10 + DecVal(s[|s| - 1])
  }

  lemma DecRoundTrip(n: nat)
    ensures |NatToDec(n)| >= 1
    ensures ParseDec(NatToDec(n)) == n
    decreases n
  {
    if n >= 10 {
      DecRoundTrip(n / 10);
      var s := NatToDec(n);
      assert s[..|s| - 1] == NatToDec(n / 10);
    }
  }

  const B36: string := "0123456789abcdefghijklmnopqrstuvwxyz"

  function B36Digit(d: nat): char requires d < 36 { B36[d] }

  function B36Val(c: char): nat
  {
    if '0' <= c <= '9' then (c as int - '0' as int) as nat
    else if 'a' <= c <= 'z' then (c as int - 'a' as int + 10) as nat
    else 0
  }

  lemma B36RoundTrip(d: nat)
    requires d < 36
    ensures B36Val(B36Digit(d)) == d
  {}

  function EncodeKey(nth: nat, len: PrefixLen): string
  {
    NatToDec(nth) + [B36Digit(len)]
  }

  function DecodeKey(s: string): (nat, nat)
    requires |s| >= 1
  {
    (ParseDec(s[..|s| - 1]), B36Val(s[|s| - 1]))
  }

  lemma KeyRoundTrip(nth: nat, len: PrefixLen)
    ensures |EncodeKey(nth, len)| >= 2
    ensures DecodeKey(EncodeKey(nth, len)) == (nth, len)
  {
    DecRoundTrip(nth);
    var s := EncodeKey(nth, len);
    assert s[..|s| - 1] == NatToDec(nth);
    B36RoundTrip(len);
  }

  // End to end: a subnet inside the base survives encode -> decode exactly, so the
  // minify/expand step of share URLs cannot move or resize any subnet of a design.
  lemma ShareKeyRoundTrip(base: nat, baseLen: PrefixLen, sub: nat, subLen: PrefixLen)
    requires baseLen <= subLen
    requires Aligned(base, baseLen) && Aligned(sub, subLen)
    requires Within(sub, subLen, base, baseLen)
    ensures var k := EncodeKey(NthIndex(base, sub, subLen), subLen);
      |k| >= 2 && DecodeKey(k).1 == subLen && FromNth(base, DecodeKey(k).0, subLen) == sub
  {
    NthRoundTrip(base, baseLen, sub, subLen);
    KeyRoundTrip(NthIndex(base, sub, subLen), subLen);
  }

  // Distinct subnets of the same base get distinct keys.
  lemma ShareKeyInjective(base: nat, baseLen: PrefixLen, s1: nat, l1: PrefixLen, s2: nat, l2: PrefixLen)
    requires baseLen <= l1 && baseLen <= l2
    requires Aligned(base, baseLen) && Aligned(s1, l1) && Aligned(s2, l2)
    requires Within(s1, l1, base, baseLen) && Within(s2, l2, base, baseLen)
    requires EncodeKey(NthIndex(base, s1, l1), l1) == EncodeKey(NthIndex(base, s2, l2), l2)
    ensures s1 == s2 && l1 == l2
  {
    ShareKeyRoundTrip(base, baseLen, s1, l1);
    ShareKeyRoundTrip(base, baseLen, s2, l2);
  }

  // ---------------------------------------------------------------------------
  // 5. Spare blocks filling an allocation gap (JS: spareBlocks)
  // ---------------------------------------------------------------------------

  predicate Fits(start: nat, end: nat, len: PrefixLen)
  {
    Aligned(start, len) && start + BlockSize(len) <= end
  }

  // First prefix length in t..32 whose block fits (largest block first), else 32.
  function BestFrom(start: nat, end: nat, t: nat): PrefixLen
    requires 1 <= t <= 33
    decreases 33 - t
  {
    if t > 32 then 32
    else if Fits(start, end, t) then t
    else BestFrom(start, end, t + 1)
  }

  function BestSize(start: nat, end: nat): PrefixLen
  {
    BestFrom(start, end, 1)
  }

  lemma BestFromSpec(start: nat, end: nat, t: nat)
    requires start < end
    requires 1 <= t <= 32
    ensures t <= BestFrom(start, end, t)
    ensures Fits(start, end, BestFrom(start, end, t))
    ensures forall u: nat :: t <= u < BestFrom(start, end, t) ==> !Fits(start, end, u)
    decreases 33 - t
  {
    if !Fits(start, end, t) {
      if t == 32 {
        // A /32 always fits a non-empty gap, so the search never falls through.
        assert BlockSize(32) == 1;
        assert false;
      }
      BestFromSpec(start, end, t + 1);
    }
  }

  lemma BestSizeSpec(start: nat, end: nat)
    requires start < end
    ensures 1 <= BestSize(start, end)
    ensures Fits(start, end, BestSize(start, end))
    ensures forall u: nat :: 1 <= u < BestSize(start, end) ==> !Fits(start, end, u)
  {
    BestFromSpec(start, end, 1);
  }

  datatype Block = Block(start: nat, len: PrefixLen)

  function SpareBlocks(start: nat, end: nat): seq<Block>
    decreases end - start
  {
    if start >= end then []
    else
      var len := BestSize(start, end);
      [Block(start, len)] + SpareBlocks(start + BlockSize(len), end)
  }

  // Blocks laid end to end exactly cover [start, end).
  predicate Tiles(bs: seq<Block>, start: nat, end: nat)
    decreases |bs|
  {
    if |bs| == 0 then start == end
    else bs[0].start == start && Tiles(bs[1..], start + BlockSize(bs[0].len), end)
  }

  // Each block is aligned, inside the gap, and the largest CIDR block (/1../32) that fits at its start.
  predicate Maximal(bs: seq<Block>, end: nat)
  {
    forall i :: 0 <= i < |bs| ==>
      1 <= bs[i].len && Fits(bs[i].start, end, bs[i].len) &&
      forall u: nat :: 1 <= u < bs[i].len ==> !Fits(bs[i].start, end, u)
  }

  lemma SpareBlocksSpec(start: nat, end: nat)
    requires start <= end
    ensures Tiles(SpareBlocks(start, end), start, end)
    ensures Maximal(SpareBlocks(start, end), end)
    decreases end - start
  {
    if start < end {
      var len := BestSize(start, end);
      BestSizeSpec(start, end);
      SpareBlocksSpec(start + BlockSize(len), end);
      var bs := SpareBlocks(start, end);
      assert bs[1..] == SpareBlocks(start + BlockSize(len), end);
    }
  }

  lemma TilesBounds(bs: seq<Block>, start: nat, end: nat)
    requires Tiles(bs, start, end)
    ensures start <= end
    ensures forall i :: 0 <= i < |bs| ==> start <= bs[i].start && bs[i].start + BlockSize(bs[i].len) <= end
    decreases |bs|
  {
    if |bs| > 0 {
      var next := start + BlockSize(bs[0].len);
      TilesBounds(bs[1..], next, end);
      forall i | 1 <= i < |bs|
        ensures start <= bs[i].start && bs[i].start + BlockSize(bs[i].len) <= end
      { assert bs[i] == bs[1..][i - 1]; }
    }
  }

  // Block i ends at or before block j starts, for i < j: tiles never overlap.
  lemma TilesDisjoint(bs: seq<Block>, start: nat, end: nat, i: nat, j: nat)
    requires Tiles(bs, start, end)
    requires i < j < |bs|
    ensures bs[i].start + BlockSize(bs[i].len) <= bs[j].start
    decreases |bs|
  {
    var next := start + BlockSize(bs[0].len);
    if i == 0 {
      TilesBounds(bs[1..], next, end);
      assert bs[j] == bs[1..][j - 1];
    } else {
      TilesDisjoint(bs[1..], next, end, i - 1, j - 1);
      assert bs[i] == bs[1..][i - 1];
      assert bs[j] == bs[1..][j - 1];
    }
  }

  // ---------------------------------------------------------------------------
  // 6. Usable range and host counts per cloud mode
  //    (JS: subnet_usable_first / subnet_usable_last / addRow hostCount)
  // ---------------------------------------------------------------------------

  datatype Mode = Standard | AWS | Azure | GCP | OCI

  // Smallest permitted subnet per mode (JS: minSubnetSizes).
  function MinSize(m: Mode): PrefixLen
  {
    match m
    case Standard => 32
    case AWS => 28
    case Azure => 29
    case GCP => 29
    case OCI => 30
  }

  // Reserved addresses per subnet as documented by each provider (AGENTS.md):
  // stated independently of how the implementation computes its offsets.
  function DocumentedReserved(m: Mode): nat
  {
    match m
    case Standard => 2
    case AWS => 5
    case Azure => 5
    case GCP => 4
    case OCI => 3
  }

  function LastAddress(net: nat, len: PrefixLen): nat
  {
    net + BlockSize(len) - 1
  }

  function UsableFirst(net: nat, len: PrefixLen, m: Mode): nat
  {
    if len < 31 then
      match m
      case AWS => net + 4
      case Azure => net + 4
      case GCP => net + 2
      case OCI => net + 2
      case Standard => net + 1
    else net
  }

  // GCP also keeps the address before the broadcast address.
  function UsableLast(net: nat, len: PrefixLen, m: Mode): int
  {
    if len < 31 then LastAddress(net, len) - (if m == GCP then 2 else 1) else LastAddress(net, len)
  }

  function Hosts(net: nat, len: PrefixLen, m: Mode): int
  {
    1 + UsableLast(net, len, m) - UsableFirst(net, len, m)
  }

  // For every subnet size a mode allows, the usable range is non-empty, lies inside
  // the subnet, and holds the block size minus the documented reservation
  // (/31 and /32 reserve nothing, per RFC 3021).
  lemma UsableRangeSpec(net: nat, len: PrefixLen, m: Mode)
    requires len <= MinSize(m)
    ensures net <= UsableFirst(net, len, m) <= UsableLast(net, len, m) <= LastAddress(net, len)
    ensures Hosts(net, len, m) == if len < 31 then BlockSize(len) - DocumentedReserved(m) else BlockSize(len)
    ensures Hosts(net, len, m) >= 1
  {
    assert Pow2(1) == 2;
    assert Pow2(2) == 4;
    if len < 31 {
      var k := 32 - len;
      // the block holds at least 2^(32 - MinSize) addresses (4 for Standard below /31)
      var floor: nat := match m case Standard => 2 case AWS => 4 case Azure => 3 case GCP => 3 case OCI => 2;
      assert floor <= k;
      Pow2Add(floor, k - floor);
      assert Pow2(3) == 8;
      assert Pow2(4) == 16;
      assert BlockSize(len) >= Pow2(floor);
    }
  }

  // ---------------------------------------------------------------------------
  // 7. Address ordering used by sortIPCIDRs
  // ---------------------------------------------------------------------------

  // Octet-by-octet comparator from sortIPCIDRs: the first differing octet decides.
  function CompareOctets(a: (nat, nat, nat, nat), b: (nat, nat, nat, nat)): int
  {
    if a.0 != b.0 then a.0 - b.0
    else if a.1 != b.1 then a.1 - b.1
    else if a.2 != b.2 then a.2 - b.2
    else a.3 - b.3
  }

  lemma LexOrder(a0: nat, a1: nat, a2: nat, a3: nat, b0: nat, b1: nat, b2: nat, b3: nat)
    requires IsOctet(a0) && IsOctet(a1) && IsOctet(a2) && IsOctet(a3)
    requires IsOctet(b0) && IsOctet(b1) && IsOctet(b2) && IsOctet(b3)
    ensures CompareOctets((a0, a1, a2, a3), (b0, b1, b2, b3)) < 0 <==> ToInt(a0, a1, a2, a3) < ToInt(b0, b1, b2, b3)
    ensures CompareOctets((a0, a1, a2, a3), (b0, b1, b2, b3)) == 0 <==> ToInt(a0, a1, a2, a3) == ToInt(b0, b1, b2, b3)
  {
    var ua := a2 * 256 + a3;
    var ub := b2 * 256 + b3;
    var ta := a1 * 65536 + ua;
    var tb := b1 * 65536 + ub;
    assert ToInt(a0, a1, a2, a3) == a0 * 16777216 + ta;
    assert ToInt(b0, b1, b2, b3) == b0 * 16777216 + tb;
    assert ua < 65536 && ub < 65536;
    assert ta < 16777216 && tb < 16777216 by {
      MulLe(a1, 255, 65536);
      MulLe(b1, 255, 65536);
    }
    if a0 < b0 { MulLe(a0 + 1, b0, 16777216); }
    if b0 < a0 { MulLe(b0 + 1, a0, 16777216); }
    if a0 == b0 && a1 < b1 { MulLe(a1 + 1, b1, 65536); }
    if a0 == b0 && b1 < a1 { MulLe(b1 + 1, a1, 65536); }
  }

  // The comparator orders addresses exactly as their integer values.
  lemma CompareMatchesIntOrder(a: Addr, b: Addr)
    ensures CompareOctets(Octets(a), Octets(b)) < 0 <==> a < b
    ensures CompareOctets(Octets(a), Octets(b)) == 0 <==> a == b
  {
    IntRoundTrip(a);
    IntRoundTrip(b);
    var (a0, a1, a2, a3) := Octets(a);
    var (b0, b1, b2, b3) := Octets(b);
    LexOrder(a0, a1, a2, a3, b0, b1, b2, b3);
  }
}
