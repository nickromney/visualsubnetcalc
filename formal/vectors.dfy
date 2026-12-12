// Prints conformance vectors computed by the verified model in subnet.dfy as JSON.
// Regenerate with:  npm run proofs:vectors   (dafny run --target js formal/vectors.dfy)
// src/tests/formal-conformance.spec.ts checks the real src/js/main.js against them.

include "subnet.dfy"

module Vectors {
  import opened Subnet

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
    var modes := [Standard, AWS, Azure, OCI];
    while i < 132
    {
      seed := Next(seed);
      var m := modes[i % 4];
      var len: PrefixLen := (i / 4) % (MinSize(m) + 1);
      var net := NetworkOf(seed % TWO32, len);
      if i > 0 { print ", "; }
      print "[", net, ", ", len, ", "; PrintModeName(m);
      print ", ", UsableFirst(net, len, m), ", ", UsableLast(net, len), ", ", Hosts(net, len, m), "]";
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
    print "]\n}\n";
  }
}
