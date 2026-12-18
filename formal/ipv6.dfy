// Formal model of the IPv6 maths in src/ts/net/ipv6.ts.
// See formal/README.md for what is proved, what is assumed, and how the model is tied to the
// TypeScript (formal/vectors.dfy + src/tests/formal-conformance.spec.ts).
//
// Addresses are natural numbers below 2^128 and blocks are (start, prefix length) pairs, as in
// subnet.dfy. The arithmetic helpers come from there; they do not depend on the address width.

include "subnet.dfy"

module Ipv6 {
  import S = Subnet

  const GROUP: nat := 65536
  const TWO64: nat := 18446744073709551616
  const TWO128: nat := 340282366920938463463374607431768211456

  lemma Pow2_16()
    ensures S.Pow2(16) == GROUP
  {
    assert S.Pow2(1) == 2;
    assert S.Pow2(2) == 4;
    S.Pow2Add(2, 2);
    S.Pow2Add(4, 4);
    S.Pow2Add(8, 8);
  }

  lemma Pow2_128()
    ensures S.Pow2(64) == TWO64 && S.Pow2(128) == TWO128
  {
    S.Pow2_32();
    S.Pow2Add(32, 32);
    S.Pow2Add(64, 64);
  }

  type Addr = n: nat | n < TWO128
  type PrefixLen = n: nat | n <= 128

  // Number of addresses in a /len block.
  function BlockSize(len: PrefixLen): nat
  {
    S.Pow2(128 - len)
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
  // 1. The eight 16-bit groups of an address (TS: the loop in parseIpv6, groupsOf)
  // ---------------------------------------------------------------------------

  predicate IsGroups(gs: seq<nat>)
  {
    forall i :: 0 <= i < |gs| ==> gs[i] < GROUP
  }

  // TS: for (const group of groups) value = (value << 16n) | BigInt(group)
  function FromGroups(gs: seq<nat>): nat
  {
    if |gs| == 0 then 0 else FromGroups(gs[..|gs| - 1]) * GROUP + gs[|gs| - 1]
  }

  // TS: groups[index] = address & 0xffff; address >>= 16, from the last group to the first
  function ToGroups(n: nat, k: nat): (gs: seq<nat>)
    ensures |gs| == k
  {
    if k == 0 then [] else ToGroups(n / GROUP, k - 1) + [n % GROUP]
  }

  lemma ToGroupsValid(n: nat, k: nat)
    ensures IsGroups(ToGroups(n, k))
  {
    if k > 0 { ToGroupsValid(n / GROUP, k - 1); }
  }

  lemma GroupsRoundTrip(gs: seq<nat>)
    requires IsGroups(gs)
    ensures ToGroups(FromGroups(gs), |gs|) == gs
  {
    if |gs| > 0 {
      var init := gs[..|gs| - 1];
      var last := gs[|gs| - 1];
      GroupsRoundTrip(init);
      S.DivModUnique(FromGroups(gs), GROUP, FromGroups(init), last);
      assert gs == init + [last];
    }
  }

  lemma FromGroupsBound(gs: seq<nat>)
    requires IsGroups(gs)
    ensures FromGroups(gs) < S.Pow2(16 * |gs|)
  {
    if |gs| > 0 {
      var init := gs[..|gs| - 1];
      FromGroupsBound(init);
      var P := S.Pow2(16 * |init|);
      S.Pow2Add(16 * |init|, 16);
      Pow2_16();
      assert 16 * |gs| == 16 * |init| + 16;
      S.MulLe(FromGroups(init) + 1, P, GROUP);
      assert (FromGroups(init) + 1) * GROUP == FromGroups(init) * GROUP + GROUP;
    }
  }

  lemma IntRoundTrip(n: nat, k: nat)
    requires n < S.Pow2(16 * k)
    ensures FromGroups(ToGroups(n, k)) == n
  {
    if k > 0 {
      var P := S.Pow2(16 * (k - 1));
      S.Pow2Add(16 * (k - 1), 16);
      Pow2_16();
      assert 16 * k == 16 * (k - 1) + 16;
      var q := n / GROUP;
      S.DivModFacts(n, GROUP);
      if q >= P {
        S.MulLe(P, q, GROUP);
        assert false;
      }
      IntRoundTrip(q, k - 1);
      var gs := ToGroups(n, k);
      assert gs[..|gs| - 1] == ToGroups(q, k - 1);
    }
  }

  // Eight groups and one 128-bit address are the same information.
  lemma AddressGroups(n: Addr)
    ensures IsGroups(ToGroups(n, 8))
    ensures FromGroups(ToGroups(n, 8)) == n
  {
    Pow2_128();
    ToGroupsValid(n, 8);
    IntRoundTrip(n, 8);
  }

  lemma GroupsAddress(gs: seq<nat>)
    requires |gs| == 8 && IsGroups(gs)
    ensures FromGroups(gs) < TWO128
    ensures ToGroups(FromGroups(gs), 8) == gs
  {
    Pow2_128();
    FromGroupsBound(gs);
    GroupsRoundTrip(gs);
  }

  // ---------------------------------------------------------------------------
  // 2. One group as hexadecimal text (TS: group.toString(16), parseInt(part, 16))
  // ---------------------------------------------------------------------------

  const HEX: string := "0123456789abcdef"

  function HexDigit(d: nat): char requires d < 16 { HEX[d] }

  function HexVal(c: char): nat
  {
    if '0' <= c <= '9' then (c as int - '0' as int) as nat
    else if 'a' <= c <= 'f' then (c as int - 'a' as int) as nat + 10
    else 0
  }

  function NatToHex(n: nat): string
    decreases n
  {
    if n < 16 then [HexDigit(n)] else NatToHex(n / 16) + [HexDigit(n % 16)]
  }

  function ParseHex(s: string): nat
    decreases |s|
  {
    if |s| == 0 then 0 else ParseHex(s[..|s| - 1]) * 16 + HexVal(s[|s| - 1])
  }

  lemma HexDigitRoundTrip(d: nat)
    requires d < 16
    ensures HexVal(HexDigit(d)) == d
  {}

  // RFC 5952 section 4.1: the text has no leading zeros, and reads back as the same number.
  lemma HexRoundTrip(n: nat)
    ensures |NatToHex(n)| >= 1
    ensures ParseHex(NatToHex(n)) == n
    ensures n > 0 ==> NatToHex(n)[0] != '0'
    decreases n
  {
    if n >= 16 {
      HexRoundTrip(n / 16);
      HexDigitRoundTrip(n % 16);
      var s := NatToHex(n);
      assert s[..|s| - 1] == NatToHex(n / 16);
    } else {
      HexDigitRoundTrip(n);
      var s := NatToHex(n);
      assert s[..|s| - 1] == [];
    }
  }

  lemma GroupHexLength(n: nat)
    requires n < GROUP
    ensures |NatToHex(n)| <= 4
  {
    var a := n / 16;
    var b := a / 16;
    var c := b / 16;
    if n >= 16 {
      assert |NatToHex(n)| == |NatToHex(a)| + 1;
      if a >= 16 {
        assert |NatToHex(a)| == |NatToHex(b)| + 1;
        if b >= 16 {
          assert |NatToHex(b)| == |NatToHex(c)| + 1;
          assert c < 16;
          assert |NatToHex(c)| == 1;
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 3. RFC 5952 section 4.2: which zero groups "::" stands for (TS: formatIpv6, parseIpv6)
  // ---------------------------------------------------------------------------

  // How many groups from position i onwards are zero before the first one that is not.
  function ZeroRun(gs: seq<nat>, i: nat): (r: nat)
    ensures i <= |gs| ==> i + r <= |gs|
    ensures i >= |gs| ==> r == 0
    decreases |gs| - i
  {
    if i < |gs| && gs[i] == 0 then 1 + ZeroRun(gs, i + 1) else 0
  }

  lemma ZeroRunIsZeros(gs: seq<nat>, i: nat)
    ensures forall j: nat :: i <= j < i + ZeroRun(gs, i) ==> j < |gs| && gs[j] == 0
    decreases |gs| - i
  {
    var r := ZeroRun(gs, i);
    if i < |gs| && gs[i] == 0 {
      ZeroRunIsZeros(gs, i + 1);
      assert r == 1 + ZeroRun(gs, i + 1);
      forall j: nat | i <= j < i + r ensures j < |gs| && gs[j] == 0 {
        if j > i { assert i + 1 <= j < i + 1 + ZeroRun(gs, i + 1); }
      }
    } else {
      assert r == 0;
    }
  }

  // (start, length) of the longest zero run that starts at i or later, the first one when
  // several are equally long. (|gs|, 0) when there is none.
  function Best(gs: seq<nat>, i: nat): (nat, nat)
    decreases |gs| - i
  {
    if i >= |gs| then (|gs|, 0)
    else
      var r := ZeroRun(gs, i);
      var rest := Best(gs, i + 1);
      if r > 0 && r >= rest.1 then (i, r) else rest
  }

  // 4.2.1 "shorten as much as possible" and 4.2.3 "the first sequence of zero bits":
  // no run is longer than the chosen one, and every earlier run is strictly shorter.
  lemma BestSpec(gs: seq<nat>, i: nat)
    ensures var (s, l) := Best(gs, i);
      && (l == 0 ==> s == |gs|)
      && (l > 0 ==> i <= s < |gs| && l == ZeroRun(gs, s) && s + l <= |gs|)
      && (forall j: nat :: i <= j ==> ZeroRun(gs, j) <= l)
      && (forall j: nat :: i <= j < s && l > 0 ==> ZeroRun(gs, j) < l)
    decreases |gs| - i
  {
    if i < |gs| { BestSpec(gs, i + 1); }
  }

  // The text without its punctuation: all the groups, or the groups either side of "::".
  datatype Text = Full(groups: seq<nat>) | Short(head: seq<nat>, tail: seq<nat>)

  // TS: formatIpv6. 4.2.2: "::" is not used for a single zero group.
  function Compress(gs: seq<nat>): Text
  {
    var (s, l) := Best(gs, 0);
    BestSpec(gs, 0);
    if l < 2 then Full(gs) else Short(gs[..s], gs[s + l..])
  }

  function Zeros(k: nat): seq<nat> { seq(k, _ => 0) }

  // What parseIpv6 accepts: eight groups, or at most seven around a "::".
  predicate Readable(t: Text)
  {
    match t
    case Full(g) => |g| == 8
    case Short(h, tl) => |h| + |tl| <= 7
  }

  // TS: parseIpv6 fills the "::" with zero groups up to eight.
  function Expand(t: Text): seq<nat>
    requires Readable(t)
  {
    match t
    case Full(g) => g
    case Short(h, tl) => h + Zeros(8 - |h| - |tl|) + tl
  }

  // What formatIpv6 writes, parseIpv6 accepts and reads back as the same eight groups.
  lemma CompressRoundTrip(gs: seq<nat>)
    requires |gs| == 8
    ensures Readable(Compress(gs))
    ensures Expand(Compress(gs)) == gs
    ensures Compress(gs).Short? ==> |Compress(gs).head| + |Compress(gs).tail| <= 6
  {
    var (s, l) := Best(gs, 0);
    BestSpec(gs, 0);
    if l >= 2 {
      ZeroRunIsZeros(gs, s);
      assert gs[s..s + l] == Zeros(l);
      assert gs == gs[..s] + gs[s..s + l] + gs[s + l..];
    }
  }

  // The groups left in the text hold no run that the rules say should have been shortened instead.
  lemma CompressIsLongestFirst(gs: seq<nat>)
    requires |gs| == 8
    ensures var (s, l) := Best(gs, 0);
      && (Compress(gs).Full? <==> forall j: nat :: ZeroRun(gs, j) < 2)
      && (Compress(gs).Short? ==> forall j: nat :: ZeroRun(gs, j) <= l)
      && (Compress(gs).Short? ==> forall j: nat :: j < s ==> ZeroRun(gs, j) < l)
  {
    BestSpec(gs, 0);
  }

  // ---------------------------------------------------------------------------
  // 4. Network and last address of a block (TS: networkOf, lastAddress)
  // ---------------------------------------------------------------------------

  function NetworkOf(ip: nat, len: PrefixLen): nat
  {
    S.DivModFacts(ip, BlockSize(len));
    ip - ip % BlockSize(len)
  }

  function LastAddress(net: nat, len: PrefixLen): nat
  {
    net + BlockSize(len) - 1
  }

  // The network address is aligned, contains ip, is the largest aligned address not
  // above ip, and is the unique aligned block containing ip.
  lemma NetworkOfSpec(ip: nat, len: PrefixLen)
    ensures Aligned(NetworkOf(ip, len), len)
    ensures NetworkOf(ip, len) <= ip <= LastAddress(NetworkOf(ip, len), len)
    ensures forall x: nat :: Aligned(x, len) && x <= ip ==> x <= NetworkOf(ip, len)
    ensures forall x: nat :: Aligned(x, len) && x <= ip < x + BlockSize(len) ==> x == NetworkOf(ip, len)
  {
    var B := BlockSize(len);
    var q := ip / B;
    S.DivModFacts(ip, B);
    assert NetworkOf(ip, len) == q * B;
    S.MulMod(B, q);
    forall x: nat | Aligned(x, len) && x <= ip
      ensures x <= NetworkOf(ip, len)
    {
      var k := x / B;
      S.DivModFacts(x, B);
      if k > q {
        S.MulLe(q + 1, k, B);
        assert (q + 1) * B == q * B + B;
        assert false;
      }
      S.MulLe(k, q, B);
    }
    forall x: nat | Aligned(x, len) && x <= ip < x + B
      ensures x == NetworkOf(ip, len)
    {
      var k := x / B;
      S.DivModFacts(x, B);
      if k < q {
        S.MulLe(k + 1, q, B);
        assert (k + 1) * B == k * B + B;
        assert false;
      }
    }
  }

  lemma NetworkOfIdempotent(ip: nat, len: PrefixLen)
    ensures NetworkOf(NetworkOf(ip, len), len) == NetworkOf(ip, len)
  {
    NetworkOfSpec(ip, len);
    NetworkOfSpec(NetworkOf(ip, len), len);
  }

  // A block is a whole number of smaller blocks.
  lemma BlockMultiple(coarse: PrefixLen, fine: PrefixLen)
    requires coarse <= fine
    ensures BlockSize(coarse) == S.Pow2(fine - coarse) * BlockSize(fine)
    ensures BlockSize(coarse) % BlockSize(fine) == 0
  {
    S.Pow2Add(fine - coarse, 128 - fine);
    assert 128 - coarse == (fine - coarse) + (128 - fine);
    S.MulMod(BlockSize(fine), S.Pow2(fine - coarse));
  }

  lemma AlignedCoarser(x: nat, coarse: PrefixLen, fine: PrefixLen)
    requires coarse <= fine
    requires Aligned(x, coarse)
    ensures Aligned(x, fine)
  {
    var Bf := BlockSize(fine);
    var Bc := BlockSize(coarse);
    var m := S.Pow2(fine - coarse);
    BlockMultiple(coarse, fine);
    var k := x / Bc;
    S.DivModFacts(x, Bc);
    assert x == k * Bc;
    S.MulAssoc(k, m, Bf);
    assert x == (k * m) * Bf;
    S.MulMod(Bf, k * m);
  }

  lemma NetworkOfNested(ip: nat, fine: PrefixLen, coarse: PrefixLen)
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

  // The block an address is in never runs past the end of the address space.
  lemma NetworkInSpace(ip: Addr, len: PrefixLen)
    ensures LastAddress(NetworkOf(ip, len), len) < TWO128
  {
    var B := BlockSize(len);
    var q := ip / B;
    S.DivModFacts(ip, B);
    Pow2_128();
    S.Pow2Add(len, 128 - len);
    var P := S.Pow2(len);
    assert TWO128 == P * B;
    if q >= P {
      S.MulLe(P, q, B);
      assert false;
    }
    S.MulLe(q + 1, P, B);
    assert (q + 1) * B == q * B + B;
  }

  // ---------------------------------------------------------------------------
  // 5. Multiples of a block size
  // ---------------------------------------------------------------------------

  lemma MultiplesStep(x: nat, y: nat, B: nat)
    requires B >= 1 && x % B == 0 && y % B == 0 && x < y
    ensures x + B <= y
  {
    var a := x / B;
    var b := y / B;
    S.DivModFacts(x, B);
    S.DivModFacts(y, B);
    if b <= a {
      S.MulLe(b, a, B);
      assert false;
    }
    S.MulLe(a + 1, b, B);
    assert (a + 1) * B == a * B + B;
  }

  lemma MultipleSum(x: nat, y: nat, B: nat)
    requires B >= 1 && x % B == 0 && y % B == 0
    ensures (x + y) % B == 0
    ensures x >= y ==> (x - y) % B == 0
  {
    var a := x / B;
    var b := y / B;
    S.DivModFacts(x, B);
    S.DivModFacts(y, B);
    assert x + y == (a + b) * B;
    S.MulMod(B, a + b);
    if x >= y {
      if a < b {
        S.MulLe(a + 1, b, B);
        assert (a + 1) * B == a * B + B;
        assert false;
      }
      assert x - y == (a - b) * B;
      S.MulMod(B, a - b);
    }
  }

  // ---------------------------------------------------------------------------
  // 6. Whether one block is inside another (TS: ipv6.contains)
  // ---------------------------------------------------------------------------

  // TS: outerPrefix <= innerPrefix && target >= start && target <= lastAddress(start, outerPrefix)
  predicate Contains(outer: nat, outerLen: PrefixLen, inner: nat, innerLen: PrefixLen)
  {
    outerLen <= innerLen && outer <= inner <= LastAddress(outer, outerLen)
  }

  // The code only looks at where the inner block starts. For aligned blocks that is enough:
  // the whole inner block is then inside the outer one.
  lemma ContainsSpec(outer: nat, outerLen: PrefixLen, inner: nat, innerLen: PrefixLen)
    requires Aligned(outer, outerLen) && Aligned(inner, innerLen)
    ensures Contains(outer, outerLen, inner, innerLen) <==>
      outerLen <= innerLen && Within(inner, innerLen, outer, outerLen)
  {
    if outerLen <= innerLen && outer <= inner <= LastAddress(outer, outerLen) {
      var B := BlockSize(innerLen);
      AlignedCoarser(outer, outerLen, innerLen);
      BlockMultiple(outerLen, innerLen);
      MultipleSum(outer, BlockSize(outerLen), B);
      MultiplesStep(inner, outer + BlockSize(outerLen), B);
    }
  }

  // Two aligned blocks never partly overlap: the smaller is inside the larger, or they are apart.
  lemma NestedOrDisjoint(a: nat, aLen: PrefixLen, b: nat, bLen: PrefixLen)
    requires Aligned(a, aLen) && Aligned(b, bLen) && aLen <= bLen
    ensures Within(b, bLen, a, aLen) || b + BlockSize(bLen) <= a || a + BlockSize(aLen) <= b
  {
    if a <= b < a + BlockSize(aLen) {
      ContainsSpec(a, aLen, b, bLen);
    } else if b < a {
      AlignedCoarser(a, aLen, bLen);
      MultiplesStep(b, a, BlockSize(bLen));
    }
  }

  // ---------------------------------------------------------------------------
  // 7. Splitting a block into halves (TS: ipv6.split)
  // ---------------------------------------------------------------------------

  function SplitLo(net: nat, len: PrefixLen): nat requires len < 128 { net }
  function SplitHi(net: nat, len: PrefixLen): nat requires len < 128 { net + S.Pow2(128 - len - 1) }

  lemma SplitSpec(net: nat, len: PrefixLen)
    requires len < 128 && Aligned(net, len)
    ensures Aligned(SplitLo(net, len), len + 1) && Aligned(SplitHi(net, len), len + 1)
    ensures SplitLo(net, len) + BlockSize(len + 1) == SplitHi(net, len)
    ensures SplitHi(net, len) + BlockSize(len + 1) == net + BlockSize(len)
  {
    var h := S.Pow2(128 - len - 1);
    assert BlockSize(len) == 2 * h;
    assert BlockSize(len + 1) == h;
    AlignedCoarser(net, len, len + 1);
    var k := net / (2 * h);
    S.DivModFacts(net, 2 * h);
    assert net == k * (2 * h);
    assert net + h == (2 * k + 1) * h;
    S.MulMod(h, 2 * k + 1);
  }

  // The two halves partition the parent exactly.
  lemma SplitPartition(net: nat, len: PrefixLen, x: nat)
    requires len < 128 && Aligned(net, len)
    ensures net <= x < net + BlockSize(len) <==>
      (SplitLo(net, len) <= x < SplitLo(net, len) + BlockSize(len + 1)) !=
      (SplitHi(net, len) <= x < SplitHi(net, len) + BlockSize(len + 1))
  {
    SplitSpec(net, len);
  }

  // Joining either half gives the parent back.
  lemma SplitJoin(net: nat, len: PrefixLen)
    requires len < 128 && Aligned(net, len)
    ensures NetworkOf(SplitLo(net, len), len) == net
    ensures NetworkOf(SplitHi(net, len), len) == net
  {
    SplitSpec(net, len);
    NetworkOfSpec(SplitLo(net, len), len);
    NetworkOfSpec(SplitHi(net, len), len);
  }

  // ---------------------------------------------------------------------------
  // 8. Moving a design to another base network (TS: ipv6.rebase)
  // ---------------------------------------------------------------------------

  // TS: read(address) - read(from) + read(to)
  function Rebase(sub: nat, from: nat, to: nat): nat
    requires from <= sub
  {
    sub - from + to
  }

  // A subnet of the old base lands, still aligned and at the same offset, inside the new base.
  lemma RebaseSpec(sub: nat, subLen: PrefixLen, from: nat, to: nat, baseLen: PrefixLen)
    requires baseLen <= subLen
    requires Aligned(from, baseLen) && Aligned(to, baseLen) && Aligned(sub, subLen)
    requires Within(sub, subLen, from, baseLen)
    ensures Aligned(Rebase(sub, from, to), subLen)
    ensures Within(Rebase(sub, from, to), subLen, to, baseLen)
    ensures Rebase(sub, from, to) - to == sub - from
  {
    var B := BlockSize(subLen);
    AlignedCoarser(from, baseLen, subLen);
    AlignedCoarser(to, baseLen, subLen);
    MultipleSum(sub, from, B);
    MultipleSum(sub - from, to, B);
  }

  // Different subnets stay different, and moving there and back changes nothing.
  lemma RebaseInjective(s1: nat, s2: nat, from: nat, to: nat)
    requires from <= s1 && from <= s2
    ensures Rebase(s1, from, to) == Rebase(s2, from, to) ==> s1 == s2
    ensures Rebase(Rebase(s1, from, to), to, from) == s1
  {}

  // Splitting then moving is the same as moving then splitting, so the whole tree moves intact.
  lemma RebaseSplit(sub: nat, subLen: PrefixLen, from: nat, to: nat)
    requires subLen < 128 && from <= sub
    ensures SplitLo(Rebase(sub, from, to), subLen) == Rebase(SplitLo(sub, subLen), from, to)
    ensures SplitHi(Rebase(sub, from, to), subLen) == Rebase(SplitHi(sub, subLen), from, to)
  {}

  // ---------------------------------------------------------------------------
  // 9. Counting (TS: count64s, addressCountText)
  // ---------------------------------------------------------------------------

  // RFC 4291 section 2.5.1: interface identifiers are 64 bits, so networks are counted in /64s.
  function Count64(len: PrefixLen): nat
    requires len <= 64
  {
    S.Pow2(64 - len)
  }

  lemma Count64Spec(len: PrefixLen)
    requires len <= 64
    ensures Count64(len) * BlockSize(64) == BlockSize(len)
    ensures BlockSize(64) == TWO64
  {
    S.Pow2Add(64 - len, 64);
    Pow2_128();
  }

  // ---------------------------------------------------------------------------
  // 10. Address types (TS: SPECIAL_RANGES, addressType)
  // ---------------------------------------------------------------------------

  datatype Kind =
    | Unspecified | Loopback | Ipv4Mapped | Nat64 | Benchmarking | Documentation | SixToFour
    | UniqueLocal | LinkLocal | Multicast | Global | Reserved | Mixed

  datatype Range = Range(kind: Kind, start: nat, len: PrefixLen)

  // The same blocks in the same order as SPECIAL_RANGES, then 2000::/3.
  const Ranges: seq<Range> := [
    Range(Unspecified,   0x0000_0000_0000_0000_0000_0000_0000_0000, 128), // ::/128
    Range(Loopback,      0x0000_0000_0000_0000_0000_0000_0000_0001, 128), // ::1/128
    Range(Ipv4Mapped,    0x0000_0000_0000_0000_0000_ffff_0000_0000, 96),  // ::ffff:0:0/96
    Range(Nat64,         0x0064_ff9b_0000_0000_0000_0000_0000_0000, 96),  // 64:ff9b::/96
    Range(Benchmarking,  0x2001_0002_0000_0000_0000_0000_0000_0000, 48),  // 2001:2::/48
    Range(Documentation, 0x2001_0db8_0000_0000_0000_0000_0000_0000, 32),  // 2001:db8::/32
    Range(Documentation, 0x3fff_0000_0000_0000_0000_0000_0000_0000, 20),  // 3fff::/20
    Range(SixToFour,     0x2002_0000_0000_0000_0000_0000_0000_0000, 16),  // 2002::/16
    Range(UniqueLocal,   0xfc00_0000_0000_0000_0000_0000_0000_0000, 7),   // fc00::/7
    Range(LinkLocal,     0xfe80_0000_0000_0000_0000_0000_0000_0000, 10),  // fe80::/10
    Range(Multicast,     0xff00_0000_0000_0000_0000_0000_0000_0000, 8),   // ff00::/8
    Range(Global,        0x2000_0000_0000_0000_0000_0000_0000_0000, 3)    // 2000::/3
  ]

  predicate Overlaps(a: nat, aLen: PrefixLen, b: nat, bLen: PrefixLen)
  {
    a <= LastAddress(b, bLen) && b <= LastAddress(a, aLen)
  }

  // TS: the first range the subnet touches decides. Inside it: that type. Partly inside: mixed.
  function Classify(rs: seq<Range>, net: nat, len: PrefixLen): Kind
  {
    if |rs| == 0 then Reserved
    else if Within(net, len, rs[0].start, rs[0].len) then rs[0].kind
    else if Overlaps(net, len, rs[0].start, rs[0].len) then Mixed
    else Classify(rs[1..], net, len)
  }

  predicate WellFormed(rs: seq<Range>)
  {
    forall j :: 0 <= j < |rs| ==> Aligned(rs[j].start, rs[j].len) && rs[j].kind != Mixed && rs[j].kind != Reserved
  }

  // A named type means the whole subnet is inside a range of that type.
  lemma NamedMeansInside(rs: seq<Range>, net: nat, len: PrefixLen)
    requires WellFormed(rs)
    requires Classify(rs, net, len) != Mixed && Classify(rs, net, len) != Reserved
    ensures exists j :: 0 <= j < |rs| && rs[j].kind == Classify(rs, net, len) && Within(net, len, rs[j].start, rs[j].len)
  {
    if Within(net, len, rs[0].start, rs[0].len) {
    } else {
      NamedMeansInside(rs[1..], net, len);
      var j :| 0 <= j < |rs[1..]| && rs[1..][j].kind == Classify(rs[1..], net, len) && Within(net, len, rs[1..][j].start, rs[1..][j].len);
      assert rs[1..][j] == rs[j + 1];
    }
  }

  // "Mixed" is never a partial overlap in the loose sense: aligned blocks cannot straddle one
  // another, so a mixed subnet is one that holds a whole special range and more besides.
  lemma MixedMeansContains(rs: seq<Range>, net: nat, len: PrefixLen)
    requires WellFormed(rs) && Aligned(net, len)
    requires Classify(rs, net, len) == Mixed
    ensures exists j :: 0 <= j < |rs| && rs[j].len > len && Within(rs[j].start, rs[j].len, net, len)
  {
    var r := rs[0];
    if Within(net, len, r.start, r.len) {
    } else if Overlaps(net, len, r.start, r.len) {
      if r.len <= len {
        NestedOrDisjoint(r.start, r.len, net, len);
        assert false;
      }
      NestedOrDisjoint(net, len, r.start, r.len);
    } else {
      MixedMeansContains(rs[1..], net, len);
      var j :| 0 <= j < |rs[1..]| && rs[1..][j].len > len && Within(rs[1..][j].start, rs[1..][j].len, net, len);
      assert rs[1..][j] == rs[j + 1];
    }
  }

  // "Reserved" means the subnet touches none of the ranges.
  lemma ReservedMeansApart(rs: seq<Range>, net: nat, len: PrefixLen)
    requires Classify(rs, net, len) == Reserved
    requires forall j :: 0 <= j < |rs| ==> rs[j].kind != Reserved
    ensures forall j :: 0 <= j < |rs| ==> !Overlaps(net, len, rs[j].start, rs[j].len)
  {
    if |rs| > 0 {
      ReservedMeansApart(rs[1..], net, len);
      forall j | 1 <= j < |rs| ensures !Overlaps(net, len, rs[j].start, rs[j].len) {
        assert rs[j] == rs[1..][j - 1];
      }
    }
  }
}
