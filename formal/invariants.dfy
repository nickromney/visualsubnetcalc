// Invariants the page relies on but does not state: the shape of the design tree, and what the
// auto-allocation loop in src/ts/allocate.ts guarantees. The lemmas named Counterexample... are
// inputs that broke an earlier version of the loop. Built on formal/subnet.dfy.
//
//   dafny verify formal/invariants.dfy

include "subnet.dfy"

module Invariants {
  import opened Subnet

  // ---------------------------------------------------------------------------
  // Arithmetic
  // ---------------------------------------------------------------------------

  lemma MultipleSum(x: nat, y: nat, B: nat)
    requires B >= 1 && x % B == 0 && y % B == 0
    ensures (x + y) % B == 0
  {
    DivModFacts(x, B);
    DivModFacts(y, B);
    assert x + y == (x / B + y / B) * B;
    MulMod(B, x / B + y / B);
  }

  lemma Pow2Small()
    ensures Pow2(8) == 256 && Pow2(12) == 4096 && Pow2(16) == 65536 && Pow2(7) == 128
  {
    assert Pow2(4) == 16;
    Pow2Add(4, 3);
    assert Pow2(3) == 8;
    Pow2Add(4, 4);
    Pow2Add(8, 4);
    Pow2Add(8, 8);
  }

  // ---------------------------------------------------------------------------
  // 1. The design tree (src/ts/design.ts)
  //
  // A design reached through Go, Split and Join is a binary tree: a row, or a subnet
  // split into its two halves. splitSubnet() adds exactly family.split()'s halves and
  // joinSubnet() removes a whole subtree, so this datatype is the set of reachable shapes.
  // ---------------------------------------------------------------------------

  datatype Tree = Row | Halves(lo: Tree, hi: Tree)

  function Height(t: Tree): nat
  {
    match t
    case Row => 0
    case Halves(lo, hi) => 1 + (if Height(lo) > Height(hi) then Height(lo) else Height(hi))
  }

  // The table's rows, top to bottom (JS: collectRows in table.ts, leaves in design.ts).
  function Rows(t: Tree, net: nat, len: PrefixLen): seq<Block>
    requires len + Height(t) <= 32
    decreases t
  {
    match t
    case Row => [Block(net, len)]
    case Halves(lo, hi) =>
      Rows(lo, SplitLo(net, len), len + 1) + Rows(hi, SplitHi(net, len), len + 1)
  }

  lemma TilesAppend(a: seq<Block>, b: seq<Block>, start: nat, mid: nat, end: nat)
    requires Tiles(a, start, mid) && Tiles(b, mid, end)
    ensures Tiles(a + b, start, end)
    decreases |a|
  {
    if |a| == 0 {
      assert a + b == b;
    } else {
      TilesAppend(a[1..], b, start + BlockSize(a[0].len), mid, end);
      assert (a + b)[1..] == a[1..] + b;
    }
  }

  function Total(bs: seq<Block>): nat
  {
    if |bs| == 0 then 0 else BlockSize(bs[0].len) + Total(bs[1..])
  }

  lemma TilesTotal(bs: seq<Block>, start: nat, end: nat)
    requires Tiles(bs, start, end)
    ensures start + Total(bs) == end
    decreases |bs|
  {
    if |bs| > 0 { TilesTotal(bs[1..], start + BlockSize(bs[0].len), end); }
  }

  // T1. The rows of a design exactly tile its base network, in address order. Every row
  // is aligned and is no larger than the base. A split design has no row the size of the
  // base (table.ts: joinCells gives the lone base row no Join cell on that ground).
  lemma RowsTile(t: Tree, net: nat, len: PrefixLen)
    requires len + Height(t) <= 32 && Aligned(net, len)
    ensures Tiles(Rows(t, net, len), net, net + BlockSize(len))
    ensures forall i :: 0 <= i < |Rows(t, net, len)| ==>
      Aligned(Rows(t, net, len)[i].start, Rows(t, net, len)[i].len) &&
      len <= Rows(t, net, len)[i].len <= len + Height(t) &&
      (t.Halves? ==> len < Rows(t, net, len)[i].len)
    decreases t
  {
    match t
    case Row => {}
    case Halves(lo, hi) => {
      SplitSpec(net, len);
      RowsTile(lo, SplitLo(net, len), len + 1);
      RowsTile(hi, SplitHi(net, len), len + 1);
      TilesAppend(Rows(lo, SplitLo(net, len), len + 1), Rows(hi, SplitHi(net, len), len + 1),
        net, SplitHi(net, len), net + BlockSize(len));
    }
  }

  // T2. So analyzeNetwork() can only ever report 100% used, no gap and no overlap for a
  // design made on the page: the sizes add up to the base, and neighbours touch.
  lemma AnalysisIsAlwaysClean(t: Tree, net: nat, len: PrefixLen, i: nat, j: nat)
    requires len + Height(t) <= 32 && Aligned(net, len)
    requires i < j < |Rows(t, net, len)|
    ensures Total(Rows(t, net, len)) == BlockSize(len)
    ensures Rows(t, net, len)[i].start + BlockSize(Rows(t, net, len)[i].len) <= Rows(t, net, len)[j].start
  {
    RowsTile(t, net, len);
    TilesTotal(Rows(t, net, len), net, net + BlockSize(len));
    TilesDisjoint(Rows(t, net, len), net, net + BlockSize(len), i, j);
  }

  // T3. Every subnet a cloud mode forbids is kept out by one check: main.ts splits only
  // while prefix < smallest. Height bounds the longest prefix, so a tree that is only as
  // deep as the mode allows has no row past the mode's minimum.
  lemma RowsWithinMode(t: Tree, net: nat, len: PrefixLen, smallest: PrefixLen)
    requires len + Height(t) <= smallest && Aligned(net, len)
    ensures forall i :: 0 <= i < |Rows(t, net, len)| ==> Rows(t, net, len)[i].len <= smallest
  {
    RowsTile(t, net, len);
  }

  // JS: family.contains(outer, inner), which looks only at where the inner block starts.
  predicate Contains(outer: nat, outerLen: PrefixLen, inner: nat, innerLen: PrefixLen)
  {
    outerLen <= innerLen && outer <= inner < outer + BlockSize(outerLen)
  }

  // T4. findParent() follows "the" child that contains the subnet it is looking for. There
  // is exactly one: a subnet inside a split parent starts in one half and not the other.
  lemma FindParentHasOneWayDown(net: nat, len: PrefixLen, sub: nat, subLen: PrefixLen)
    requires len < subLen && Aligned(net, len) && Contains(net, len, sub, subLen)
    ensures Contains(SplitLo(net, len), len + 1, sub, subLen) != Contains(SplitHi(net, len), len + 1, sub, subLen)
  {
    SplitPartition(net, len, sub);
  }

  // ---------------------------------------------------------------------------
  // 2. Auto-allocation (src/ts/allocate.ts: planAllocation)
  // ---------------------------------------------------------------------------

  // JS: alignedFrom(address, size) with B = blockSize(size).
  function AlignUp(a: nat, B: nat): nat
    requires B >= 1
  {
    if a % B == 0 then a else (a / B + 1) * B
  }

  lemma AlignUpSpec(a: nat, B: nat)
    requires B >= 1
    ensures AlignUp(a, B) % B == 0
    ensures a <= AlignUp(a, B) < a + B
    ensures forall x: nat :: a <= x < AlignUp(a, B) ==> x % B != 0
  {
    DivModFacts(a, B);
    if a % B != 0 {
      MulMod(B, a / B + 1);
      assert (a / B + 1) * B == (a / B) * B + B;
      forall x: nat | a <= x < AlignUp(a, B) ensures x % B != 0 {
        if x % B == 0 {
          DivModFacts(x, B);
          var q := x / B;
          // (a/B)*B < x == q*B < (a/B+1)*B has no whole q
          if q <= a / B { MulLe(q, a / B, B); } else { MulLe(a / B + 1, q, B); }
        }
      }
    }
  }

  // The loop. Each request goes at the first address from `cur + free` that is on its
  // boundary, where `free` is the padding owed after the last placed request and the boundary
  // is `Boundary(...)`: the request's own size, or a coarser alignment size. The gap before
  // it becomes spare blocks. A request that would run past `end` is skipped and leaves no
  // trace, as the code's `continue` does.
  datatype Request = Request(size: PrefixLen, alignTo: PrefixLen)

  // JS: boundaryFor(size) = max(blockSize(size), blockSize(alignTo)), or blockSize(size) alone.
  // `alignTo == size` stands for no alignment size.
  function Boundary(r: Request): PrefixLen
  {
    if r.alignTo < r.size then r.alignTo else r.size
  }

  function Plan(cur: nat, free: nat, padding: nat, end: nat, reqs: seq<Request>): seq<Block>
    decreases |reqs|
  {
    if |reqs| == 0 then []
    else
      var at := AlignUp(cur + free, BlockSize(Boundary(reqs[0])));
      if at + BlockSize(reqs[0].size) > end then Plan(cur, free, padding, end, reqs[1..])
      else SpareBlocks(cur, at) + [Block(at, reqs[0].size)] + Plan(at + BlockSize(reqs[0].size), padding, padding, end, reqs[1..])
  }

  function PlanEnd(cur: nat, free: nat, padding: nat, end: nat, reqs: seq<Request>): nat
    decreases |reqs|
  {
    if |reqs| == 0 then cur
    else
      var at := AlignUp(cur + free, BlockSize(Boundary(reqs[0])));
      if at + BlockSize(reqs[0].size) > end then PlanEnd(cur, free, padding, end, reqs[1..])
      else PlanEnd(at + BlockSize(reqs[0].size), padding, padding, end, reqs[1..])
  }

  predicate AllAligned(bs: seq<Block>)
  {
    forall i :: 0 <= i < |bs| ==> Aligned(bs[i].start, bs[i].len)
  }

  // A1. Whatever the requests, padding and alignment size, the plan is a run of aligned
  // blocks laid end to end from the start of the base, and it stops inside the base: in
  // address order, no overlaps, nothing left out between them, nothing outside. This is
  // what lets main.ts turn the plan into splits. With TilesBounds, every block is inside
  // [cur, end), so below 2^32 when the base is.
  lemma PlanSpec(cur: nat, free: nat, padding: nat, end: nat, reqs: seq<Request>)
    requires cur <= end
    ensures Tiles(Plan(cur, free, padding, end, reqs), cur, PlanEnd(cur, free, padding, end, reqs))
    ensures AllAligned(Plan(cur, free, padding, end, reqs))
    ensures PlanEnd(cur, free, padding, end, reqs) <= end
    decreases |reqs|
  {
    if |reqs| > 0 {
      var r := reqs[0];
      var B := BlockSize(r.size);
      var at := AlignUp(cur + free, BlockSize(Boundary(r)));
      AlignUpSpec(cur + free, BlockSize(Boundary(r)));
      if at + B > end {
        PlanSpec(cur, free, padding, end, reqs[1..]);
      } else {
        AlignedCoarser(at, Boundary(r), r.size);
        var spares := SpareBlocks(cur, at);
        SpareBlocksSpec(cur, at);
        assert AllAligned(spares);
        var rest := Plan(at + B, padding, padding, end, reqs[1..]);
        PlanSpec(at + B, padding, padding, end, reqs[1..]);
        var one := [Block(at, r.size)];
        assert Tiles(one, at, at + B) by { assert one[1..] == []; }
        TilesAppend(spares, one, cur, at, at + B);
        TilesAppend(spares + one, rest, cur, at + B, PlanEnd(cur, free, padding, end, reqs));
      }
    }
  }

  // A2. Largest first ("Optimize space usage") never needs a spare block: after a block,
  // the next address is already aligned for any block of the same size or smaller.
  lemma LargestFirstLeavesNoGap(cur: nat, big: PrefixLen, small: PrefixLen)
    requires big <= small && Aligned(cur, big)
    ensures AlignUp(cur + BlockSize(big), BlockSize(small)) == cur + BlockSize(big)
  {
    AlignedCoarser(cur, big, small);
    assert Aligned(BlockSize(big), big) by { MulMod(BlockSize(big), 1); }
    AlignedCoarser(BlockSize(big), big, small);
    MultipleSum(cur, BlockSize(big), BlockSize(small));
  }

  // A3. An alignment size is safe when it is at least as coarse as the request.
  lemma AlignToCoarserIsSafe(cur: nat, alignTo: PrefixLen, size: PrefixLen)
    requires alignTo <= size
    ensures Aligned(AlignUp(cur, BlockSize(alignTo)), size)
  {
    AlignUpSpec(cur, BlockSize(alignTo));
    AlignedCoarser(AlignUp(cur, BlockSize(alignTo)), alignTo, size);
  }

  // ---------------------------------------------------------------------------
  // Why the loop is written as it is: what an earlier version got wrong
  // ---------------------------------------------------------------------------

  // C1. Lining a request up on the alignment size alone is not enough when the request is
  // larger than it. Base 10.0.0.0/16, "a /24" then "b /20", align to /24: 10.0.1.0 is on
  // a /24 boundary and not on a /20 one. Hence Boundary() takes the coarser of the two.
  lemma CounterexampleAlignToFinerThanRequest()
    ensures !Aligned(AlignUp(167772416, BlockSize(24)), 20)
  {
    Pow2Small();
    assert BlockSize(24) == 256 && BlockSize(20) == 4096;
    assert 167772416 == 655361 * 256;
    MulMod(256, 655361);
    assert AlignUp(167772416, 256) == 167772416;
    assert 167772416 == 40960 * 4096 + 256;
    DivModUnique(167772416, 4096, 40960, 256);
  }

  // C2. A request's boundary can lie past the end of the base. Base 10.0.1.0/24 and one
  // request for a /16: the boundary is 10.1.0.0, the base ends at 10.0.2.0. Hence the
  // spare blocks are laid out only once the request is known to fit.
  lemma CounterexampleBoundaryPastTheBase()
    ensures AlignUp(167772416, BlockSize(16)) == 167837696 > 167772416 + BlockSize(24)
  {
    Pow2Small();
    assert BlockSize(16) == 65536 && BlockSize(24) == 256;
    assert 167772416 == 2560 * 65536 + 256;
    DivModUnique(167772416, 65536, 2560, 256);
  }

  // C3. In a base that ends at 255.255.255.255 the next boundary can be 2^32 itself, which
  // as a dotted quad is 0.0.0.0, and 0 + 256 <= 2^32 looks like room. Base 255.255.255.0/24,
  // "a /25" then "b /24". Hence addresses stay numbers until a block is written down.
  lemma CounterexampleWrapAtTheTop()
    ensures AlignUp(TWO32 - 128, BlockSize(24)) == TWO32
    ensures TWO32 % TWO32 == 0 && 0 + BlockSize(24) <= TWO32
  {
    Pow2Small();
    assert BlockSize(24) == 256;
    assert TWO32 - 128 == 16777215 * 256 + 128;
    DivModUnique(TWO32 - 128, 256, 16777215, 128);
  }
}
