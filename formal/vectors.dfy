// Prints conformance vectors computed by the verified model in subnet.dfy as JSON.
// Regenerate with:  npm run proofs:vectors   (dafny run --target js formal/vectors.dfy)
// src/tests/formal-conformance.spec.ts checks the real src/ts/net/ipv4.ts and ipv6.ts against them.

include "subnet.dfy"
include "ipv6.dfy"

// IPv6 vectors from the model in ipv6.dfy. Addresses are printed as decimal text, because JSON
// numbers cannot hold 128 bits, and as the text the model says RFC 5952 requires.
module Ipv6Vectors {
  import S = Subnet
  import opened Ipv6

  function Next(x: nat): nat { (x * 1664525 + 1013904223) % S.TWO32 }

  // A 128-bit value from four steps of the generator.
  method Rand128(seed: nat) returns (n: nat, next: nat)
  {
    var a := Next(seed);
    var b := Next(a);
    var c := Next(b);
    var d := Next(c);
    n := ((a * S.TWO32 + b) * S.TWO32 + c) * S.TWO32 + d;
    next := d;
  }

  method PrintDec(n: nat) { print "\"", n, "\""; }

  method PrintGroups(gs: seq<nat>, padded: bool)
  {
    var i := 0;
    while i < |gs|
    {
      if i > 0 { print ":"; }
      var h := NatToHex(gs[i]);
      if padded {
        var pad := |h|;
        while pad < 4 { print "0"; pad := pad + 1; }
      }
      print h;
      i := i + 1;
    }
  }

  // The RFC 5952 text of an address, from the model's Compress.
  method PrintText(n: nat)
  {
    print "\"";
    match Compress(ToGroups(n, 8)) {
      case Full(gs) => PrintGroups(gs, false);
      case Short(h, tl) => PrintGroups(h, false); print "::"; PrintGroups(tl, false);
    }
    print "\"";
  }

  method PrintKind(k: Kind)
  {
    match k
    case Unspecified => print "\"Unspecified\"";
    case Loopback => print "\"Loopback\"";
    case Ipv4Mapped => print "\"IPv4-mapped\"";
    case Nat64 => print "\"NAT64\"";
    case Benchmarking => print "\"Benchmarking\"";
    case Documentation => print "\"Documentation\"";
    case SixToFour => print "\"6to4\"";
    case UniqueLocal => print "\"Unique local\"";
    case LinkLocal => print "\"Link-local\"";
    case Multicast => print "\"Multicast\"";
    case Global => print "\"Global\"";
    case Reserved => print "\"Reserved\"";
    case Mixed => print "\"Mixed\"";
  }

  method PrintType(net: nat, len: PrefixLen, first: bool)
  {
    if !first { print ", "; }
    print "["; PrintText(net); print ", ", len, ", "; PrintKind(Classify(Ranges, net, len)); print "]";
  }

  method PrintAll()
  {
    var seed: nat := 20261218;
    // The lemmas about address types assume every range starts on its own boundary. Check it here.
    expect forall j :: 0 <= j < |Ranges| ==> Ranges[j].start % BlockSize(Ranges[j].len) == 0, "a range is not aligned";

    // 1. text: [address, RFC 5952 text, expanded text], for every pattern of zero and non-zero groups
    print "\"ipv6_text\": [";
    var p := 0;
    while p < 256
    {
      var gs: seq<nat> := [];
      var k := 0;
      var bits := p;
      while k < 8
      {
        seed := Next(seed);
        // Non-zero groups of one to four hex digits, so leading zeros are exercised
        var limit := if k % 4 == 0 then 65535 else if k % 4 == 1 then 4095 else if k % 4 == 2 then 255 else 15;
        gs := gs + [if bits % 2 == 1 then 0 else 1 + (seed / 7) % limit];
        bits := bits / 2;
        k := k + 1;
      }
      var n := FromGroups(gs);
      if p > 0 { print ", "; }
      print "["; PrintDec(n); print ", "; PrintText(n); print ", \""; PrintGroups(ToGroups(n, 8), true); print "\"]";
      p := p + 1;
    }
    print "],\n";

    // 2. network and last address: [address, len, network, last]
    print "\"ipv6_network\": [";
    var i := 0;
    while i < 258
    {
      var ip;
      ip, seed := Rand128(seed);
      if i == 0 { ip := 0; } else if i == 1 { ip := TWO128 - 1; }
      var len: PrefixLen := i % 129;
      var net := NetworkOf(ip, len);
      if i > 0 { print ", "; }
      print "["; PrintDec(ip); print ", ", len, ", "; PrintDec(net); print ", "; PrintDec(LastAddress(net, len)); print "]";
      i := i + 1;
    }
    print "],\n";

    // 3. split: [network, len, lower half, upper half]
    print "\"ipv6_split\": [";
    i := 0;
    while i < 256
    {
      var r;
      r, seed := Rand128(seed);
      var len: PrefixLen := i % 128;
      var net := NetworkOf(r, len);
      if i > 0 { print ", "; }
      print "["; PrintDec(net); print ", ", len, ", "; PrintDec(SplitLo(net, len)); print ", "; PrintDec(SplitHi(net, len)); print "]";
      i := i + 1;
    }
    print "],\n";

    // 4. contains: [outer, outerLen, inner, innerLen, answer]
    print "\"ipv6_contains\": [";
    i := 0;
    while i < 200
    {
      var r;
      r, seed := Rand128(seed);
      seed := Next(seed);
      var outerLen: PrefixLen := seed % 129;
      var outer := NetworkOf(r, outerLen);
      seed := Next(seed);
      var innerLen: PrefixLen := seed % 129;
      var r2;
      r2, seed := Rand128(seed);
      // Three in four inner blocks start inside the outer one; the rest are anywhere
      var inner := NetworkOf(if i % 4 == 3 then r2 else outer + r2 % BlockSize(outerLen), innerLen);
      if i > 0 { print ", "; }
      print "["; PrintDec(outer); print ", ", outerLen, ", "; PrintDec(inner); print ", ", innerLen, ", ";
      print if Contains(outer, outerLen, inner, innerLen) then "true" else "false", "]";
      i := i + 1;
    }
    print "],\n";

    // 5. rebase: [subnet, subnetLen, from, to, baseLen, moved subnet]
    print "\"ipv6_rebase\": [";
    i := 0;
    var printed := 0;
    while i < 120
    {
      var r;
      r, seed := Rand128(seed);
      seed := Next(seed);
      var baseLen: PrefixLen := if i < 4 then [0, 1, 64, 128][i] else seed % 129;
      var from := NetworkOf(r, baseLen);
      r, seed := Rand128(seed);
      var to := NetworkOf(r, baseLen);
      seed := Next(seed);
      var subLen: PrefixLen := baseLen + seed % (129 - baseLen);
      r, seed := Rand128(seed);
      var sub := NetworkOf(from + r % BlockSize(baseLen), subLen);
      if from <= sub {
        if printed > 0 { print ", "; }
        print "["; PrintDec(sub); print ", ", subLen, ", "; PrintDec(from); print ", "; PrintDec(to); print ", ", baseLen, ", ";
        PrintDec(Rebase(sub, from, to)); print "]";
        printed := printed + 1;
      }
      i := i + 1;
    }
    print "],\n";

    // 6. counts: [len, /64 networks or null, addresses]
    print "\"ipv6_counts\": [";
    i := 0;
    while i <= 128
    {
      var len: PrefixLen := i;
      if i > 0 { print ", "; }
      print "[", len, ", ";
      if len <= 64 { PrintDec(Count64(len)); } else { print "null"; }
      print ", "; PrintDec(BlockSize(len)); print "]";
      i := i + 1;
    }
    print "],\n";

    // 7. address types: [network, len, type], for each range, the block around it, its first half,
    //    and blocks anywhere
    print "\"ipv6_type\": [";
    i := 0;
    while i < |Ranges|
    {
      var range := Ranges[i];
      PrintType(range.start, range.len, i == 0);
      if range.len > 0 { PrintType(NetworkOf(range.start, range.len - 1), range.len - 1, false); }
      if range.len < 128 { PrintType(range.start, range.len + 1, false); }
      i := i + 1;
    }
    i := 0;
    while i < 120
    {
      var r;
      r, seed := Rand128(seed);
      seed := Next(seed);
      // Short prefixes are the ones that can hold a whole range, so use them half the time
      var len: PrefixLen := if i % 2 == 0 then seed % 24 else seed % 129;
      PrintType(NetworkOf(r, len), len, false);
      i := i + 1;
    }
    print "]\n";
  }
}

module Vectors {
  import opened Subnet
  import Ipv6Vectors

  // Deterministic 32-bit LCG (Numerical Recipes constants).
  function Next(x: nat): nat { (x * 1664525 + 1013904223) % TWO32 }

  method PrintQuad(n: Addr)
  {
    var (a, b, c, d) := Octets(n);
    print "\"", a, ".", b, ".", c, ".", d, "\"";
  }

  method PrintModeName(m: Mode)
  {
    match m
    case Standard => print "\"Standard\"";
    case AWS => print "\"AWS\"";
    case Azure => print "\"AZURE\"";
    case GCP => print "\"GCP\"";
    case OCI => print "\"OCI\"";
  }

  method Main()
  {
    var seed: nat := 20261211;
    var edges: seq<Addr> := [0, 1, 255, 256, 65535, 16777215, 16777216, 167772160, 2886729728,
                             3232235520, 2147483647, 2147483648, 4294967294, 4294967295];
    print "{\n";

    // 1. ip2int / int2ip
    print "\"quads\": [";
    var i := 0;
    while i < |edges| + 40
    {
      var n: Addr;
      if i < |edges| { n := edges[i]; } else { seed := Next(seed); n := seed % TWO32; }
      if i > 0 { print ", "; }
      print "[", n, ", "; PrintQuad(n); print "]";
      i := i + 1;
    }
    print "],\n";

    // 2. get_network
    print "\"network\": [";
    i := 0;
    while i < 99
    {
      seed := Next(seed);
      var ip: Addr := if i < |edges| then edges[i] else seed % TWO32;
      var len: PrefixLen := i % 33;
      if i > 0 { print ", "; }
      print "["; PrintQuad(ip); print ", ", len, ", "; PrintQuad(NetworkOf(ip, len)); print "]";
      i := i + 1;
    }
    print "],\n";

    // 3. split_network: [net, len, lo, hi] on aligned nets, len < 32
    print "\"split\": [";
    i := 0;
    while i < 64
    {
      seed := Next(seed);
      var len: PrefixLen := i % 32;
      var net := NetworkOf(seed % TWO32, len);
      var hi := SplitHi(net, len);
      if i > 0 { print ", "; }
      print "["; PrintQuad(net); print ", ", len, ", "; PrintQuad(SplitLo(net, len));
      print ", ";
      if hi < TWO32 { PrintQuad(hi); } else { print "null"; }
      print "]";
      i := i + 1;
    }
    print "],\n";

    // 4. share-URL keys: [baseCidr, subCidr, key]
    print "\"nth\": [";
    i := 0;
    var printed := 0;
    while i < 80
    {
      seed := Next(seed);
      var baseLen: PrefixLen := if i < 8 then [0, 1, 8, 16, 24, 27, 30, 32][i] else seed % 33;
      var base := NetworkOf(seed % TWO32, baseLen);
      seed := Next(seed);
      // i == 0 is the whole-space /0 inside /0 case (JS shifts by 32 there)
      var subLen: PrefixLen := if i == 0 then baseLen else baseLen + seed % (33 - baseLen);
      seed := Next(seed);
      var x := base + seed % BlockSize(baseLen);
      if x < TWO32 && base <= x {
        var sub := NetworkOf(x as Addr, subLen);
        if base <= sub {
          var key := EncodeKey(NthIndex(base, sub, subLen), subLen);
          if printed > 0 { print ", "; }
          print "["; PrintQuad(base); print ", ", baseLen, ", "; PrintQuad(sub); print ", ", subLen, ", \"", key, "\"]";
          printed := printed + 1;
        }
      }
      i := i + 1;
    }
    print "],\n";

    // 5. usable range: [net, len, mode, first, last, hosts]
    print "\"usable\": [";
    i := 0;
    var modes := [Standard, AWS, Azure, OCI, GCP];
    while i < 165
    {
      seed := Next(seed);
      var m := modes[i % 5];
      var len: PrefixLen := (i / 5) % (MinSize(m) + 1);
      var net := NetworkOf(seed % TWO32, len);
      if i > 0 { print ", "; }
      print "[", net, ", ", len, ", "; PrintModeName(m);
      print ", ", UsableFirst(net, len, m), ", ", UsableLast(net, len, m), ", ", Hosts(net, len, m), "]";
      i := i + 1;
    }
    print "],\n";

    // 6. spare blocks: [start, end, [[start, len], ...]]
    print "\"spare\": [";
    i := 0;
    while i < 60
    {
      seed := Next(seed);
      var start := if i < 3 then [0, 1, 4294967040][i] else seed % TWO32;
      seed := Next(seed);
      var span := if i < 3 then [256, 4294967295, 256][i] else 1 + seed % Pow2(1 + i % 24);
      var end := if start + span <= TWO32 then start + span else TWO32;
      var bs := SpareBlocks(start, end);
      if i > 0 { print ", "; }
      print "[", start, ", ", end, ", [";
      var j := 0;
      while j < |bs|
      {
        if j > 0 { print ", "; }
        print "[", bs[j].start, ", ", bs[j].len, "]";
        j := j + 1;
      }
      print "]]";
      i := i + 1;
    }
    print "],\n";

    // 7. sortIPCIDRs ordering: [a, b, sign of CompareOctets]
    print "\"order\": [";
    i := 0;
    while i < 60
    {
      seed := Next(seed);
      var a: Addr := seed % TWO32;
      seed := Next(seed);
      // half the pairs share leading octets so later octets decide
      var b: Addr := if i % 2 == 0 then seed % TWO32 else (a - a % 65536) + seed % 65536;
      var c := CompareOctets(Octets(a), Octets(b));
      if i > 0 { print ", "; }
      print "["; PrintQuad(a); print ", "; PrintQuad(b); print ", ", if c < 0 then -1 else if c > 0 then 1 else 0, "]";
      i := i + 1;
    }
    print "],\n";
    Ipv6Vectors.PrintAll();
    print "}\n";
  }
}
