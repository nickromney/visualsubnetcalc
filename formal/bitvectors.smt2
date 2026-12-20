; The JavaScript 32-bit operators in src/ts/net/ipv4.ts against the arithmetic of formal/subnet.dfy.
; Each case asserts the opposite of a claim, so every answer must be unsat. scripts/verify-proofs.sh runs
; this file with z3 and fails on any other answer. JavaScript's & << >> >>> work on 32-bit values, and a
; shift count is taken modulo 32, which is what the cases for /0 spell out.
(set-logic QF_BV)
(declare-const a (_ BitVec 32))
(declare-const d (_ BitVec 32))
(declare-const t (_ BitVec 32))

; networkOf /0: a & prefixMask(0) = 0
(push 1)
(assert (not (= (bvand a (_ bv0 32)) (_ bv0 32))))
(check-sat)
(pop 1)

; networkOf /1: a & (0xffffffff << 31) = a - a mod 2^31
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv31 32))) (bvsub a (bvurem a (_ bv2147483648 32))))))
(check-sat)
(pop 1)

; networkOf /2: a & (0xffffffff << 30) = a - a mod 2^30
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv30 32))) (bvsub a (bvurem a (_ bv1073741824 32))))))
(check-sat)
(pop 1)

; networkOf /3: a & (0xffffffff << 29) = a - a mod 2^29
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv29 32))) (bvsub a (bvurem a (_ bv536870912 32))))))
(check-sat)
(pop 1)

; networkOf /4: a & (0xffffffff << 28) = a - a mod 2^28
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv28 32))) (bvsub a (bvurem a (_ bv268435456 32))))))
(check-sat)
(pop 1)

; networkOf /5: a & (0xffffffff << 27) = a - a mod 2^27
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv27 32))) (bvsub a (bvurem a (_ bv134217728 32))))))
(check-sat)
(pop 1)

; networkOf /6: a & (0xffffffff << 26) = a - a mod 2^26
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv26 32))) (bvsub a (bvurem a (_ bv67108864 32))))))
(check-sat)
(pop 1)

; networkOf /7: a & (0xffffffff << 25) = a - a mod 2^25
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv25 32))) (bvsub a (bvurem a (_ bv33554432 32))))))
(check-sat)
(pop 1)

; networkOf /8: a & (0xffffffff << 24) = a - a mod 2^24
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv24 32))) (bvsub a (bvurem a (_ bv16777216 32))))))
(check-sat)
(pop 1)

; networkOf /9: a & (0xffffffff << 23) = a - a mod 2^23
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv23 32))) (bvsub a (bvurem a (_ bv8388608 32))))))
(check-sat)
(pop 1)

; networkOf /10: a & (0xffffffff << 22) = a - a mod 2^22
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv22 32))) (bvsub a (bvurem a (_ bv4194304 32))))))
(check-sat)
(pop 1)

; networkOf /11: a & (0xffffffff << 21) = a - a mod 2^21
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv21 32))) (bvsub a (bvurem a (_ bv2097152 32))))))
(check-sat)
(pop 1)

; networkOf /12: a & (0xffffffff << 20) = a - a mod 2^20
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv20 32))) (bvsub a (bvurem a (_ bv1048576 32))))))
(check-sat)
(pop 1)

; networkOf /13: a & (0xffffffff << 19) = a - a mod 2^19
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv19 32))) (bvsub a (bvurem a (_ bv524288 32))))))
(check-sat)
(pop 1)

; networkOf /14: a & (0xffffffff << 18) = a - a mod 2^18
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv18 32))) (bvsub a (bvurem a (_ bv262144 32))))))
(check-sat)
(pop 1)

; networkOf /15: a & (0xffffffff << 17) = a - a mod 2^17
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv17 32))) (bvsub a (bvurem a (_ bv131072 32))))))
(check-sat)
(pop 1)

; networkOf /16: a & (0xffffffff << 16) = a - a mod 2^16
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv16 32))) (bvsub a (bvurem a (_ bv65536 32))))))
(check-sat)
(pop 1)

; networkOf /17: a & (0xffffffff << 15) = a - a mod 2^15
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv15 32))) (bvsub a (bvurem a (_ bv32768 32))))))
(check-sat)
(pop 1)

; networkOf /18: a & (0xffffffff << 14) = a - a mod 2^14
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv14 32))) (bvsub a (bvurem a (_ bv16384 32))))))
(check-sat)
(pop 1)

; networkOf /19: a & (0xffffffff << 13) = a - a mod 2^13
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv13 32))) (bvsub a (bvurem a (_ bv8192 32))))))
(check-sat)
(pop 1)

; networkOf /20: a & (0xffffffff << 12) = a - a mod 2^12
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv12 32))) (bvsub a (bvurem a (_ bv4096 32))))))
(check-sat)
(pop 1)

; networkOf /21: a & (0xffffffff << 11) = a - a mod 2^11
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv11 32))) (bvsub a (bvurem a (_ bv2048 32))))))
(check-sat)
(pop 1)

; networkOf /22: a & (0xffffffff << 10) = a - a mod 2^10
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv10 32))) (bvsub a (bvurem a (_ bv1024 32))))))
(check-sat)
(pop 1)

; networkOf /23: a & (0xffffffff << 9) = a - a mod 2^9
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv9 32))) (bvsub a (bvurem a (_ bv512 32))))))
(check-sat)
(pop 1)

; networkOf /24: a & (0xffffffff << 8) = a - a mod 2^8
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv8 32))) (bvsub a (bvurem a (_ bv256 32))))))
(check-sat)
(pop 1)

; networkOf /25: a & (0xffffffff << 7) = a - a mod 2^7
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv7 32))) (bvsub a (bvurem a (_ bv128 32))))))
(check-sat)
(pop 1)

; networkOf /26: a & (0xffffffff << 6) = a - a mod 2^6
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv6 32))) (bvsub a (bvurem a (_ bv64 32))))))
(check-sat)
(pop 1)

; networkOf /27: a & (0xffffffff << 5) = a - a mod 2^5
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv5 32))) (bvsub a (bvurem a (_ bv32 32))))))
(check-sat)
(pop 1)

; networkOf /28: a & (0xffffffff << 4) = a - a mod 2^4
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv4 32))) (bvsub a (bvurem a (_ bv16 32))))))
(check-sat)
(pop 1)

; networkOf /29: a & (0xffffffff << 3) = a - a mod 2^3
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv3 32))) (bvsub a (bvurem a (_ bv8 32))))))
(check-sat)
(pop 1)

; networkOf /30: a & (0xffffffff << 2) = a - a mod 2^2
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv2 32))) (bvsub a (bvurem a (_ bv4 32))))))
(check-sat)
(pop 1)

; networkOf /31: a & (0xffffffff << 1) = a - a mod 2^1
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv1 32))) (bvsub a (bvurem a (_ bv2 32))))))
(check-sat)
(pop 1)

; networkOf /32: a & (0xffffffff << 0) = a - a mod 2^0
(push 1)
(assert (not (= (bvand a (bvshl #xffffffff (_ bv0 32))) (bvsub a (bvurem a (_ bv1 32))))))
(check-sat)
(pop 1)

; readIpv4(formatIpv4(a)) = a, and every printed octet is 0..255
(push 1)
(assert (not (and (= (bvadd (bvshl (bvadd (bvshl (bvadd (bvshl (bvadd (bvshl (_ bv0 32) (_ bv8 32)) (bvlshr a (_ bv24 32))) (_ bv8 32)) (bvand (bvashr a (_ bv16 32)) (_ bv255 32))) (_ bv8 32)) (bvand (bvashr a (_ bv8 32)) (_ bv255 32))) (_ bv8 32)) (bvand a (_ bv255 32))) a) (bvule (bvlshr a (_ bv24 32)) (_ bv255 32)) (bvule (bvand (bvashr a (_ bv16 32)) (_ bv255 32)) (_ bv255 32)) (bvule (bvand (bvashr a (_ bv8 32)) (_ bv255 32)) (_ bv255 32)) (bvule (bvand a (_ bv255 32)) (_ bv255 32)))))
(check-sat)
(pop 1)

; rebase /0: to + (((sub - from) >>> 0) << 0) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= a d))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv0 32)) (_ bv0 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /1: to + (((sub - from) >>> 31) << 31) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv2147483648 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv31 32)) (_ bv31 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /2: to + (((sub - from) >>> 30) << 30) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv1073741824 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv30 32)) (_ bv30 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /3: to + (((sub - from) >>> 29) << 29) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv536870912 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv29 32)) (_ bv29 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /4: to + (((sub - from) >>> 28) << 28) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv268435456 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv28 32)) (_ bv28 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /5: to + (((sub - from) >>> 27) << 27) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv134217728 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv27 32)) (_ bv27 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /6: to + (((sub - from) >>> 26) << 26) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv67108864 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv26 32)) (_ bv26 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /7: to + (((sub - from) >>> 25) << 25) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv33554432 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv25 32)) (_ bv25 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /8: to + (((sub - from) >>> 24) << 24) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv16777216 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv24 32)) (_ bv24 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /9: to + (((sub - from) >>> 23) << 23) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv8388608 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv23 32)) (_ bv23 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /10: to + (((sub - from) >>> 22) << 22) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv4194304 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv22 32)) (_ bv22 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /11: to + (((sub - from) >>> 21) << 21) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv2097152 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv21 32)) (_ bv21 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /12: to + (((sub - from) >>> 20) << 20) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv1048576 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv20 32)) (_ bv20 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /13: to + (((sub - from) >>> 19) << 19) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv524288 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv19 32)) (_ bv19 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /14: to + (((sub - from) >>> 18) << 18) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv262144 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv18 32)) (_ bv18 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /15: to + (((sub - from) >>> 17) << 17) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv131072 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv17 32)) (_ bv17 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /16: to + (((sub - from) >>> 16) << 16) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv65536 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv16 32)) (_ bv16 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /17: to + (((sub - from) >>> 15) << 15) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv32768 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv15 32)) (_ bv15 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /18: to + (((sub - from) >>> 14) << 14) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv16384 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv14 32)) (_ bv14 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /19: to + (((sub - from) >>> 13) << 13) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv8192 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv13 32)) (_ bv13 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /20: to + (((sub - from) >>> 12) << 12) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv4096 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv12 32)) (_ bv12 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /21: to + (((sub - from) >>> 11) << 11) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv2048 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv11 32)) (_ bv11 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /22: to + (((sub - from) >>> 10) << 10) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv1024 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv10 32)) (_ bv10 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /23: to + (((sub - from) >>> 9) << 9) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv512 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv9 32)) (_ bv9 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /24: to + (((sub - from) >>> 8) << 8) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv256 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv8 32)) (_ bv8 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /25: to + (((sub - from) >>> 7) << 7) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv128 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv7 32)) (_ bv7 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /26: to + (((sub - from) >>> 6) << 6) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv64 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv6 32)) (_ bv6 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /27: to + (((sub - from) >>> 5) << 5) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv32 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv5 32)) (_ bv5 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /28: to + (((sub - from) >>> 4) << 4) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv16 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv4 32)) (_ bv4 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /29: to + (((sub - from) >>> 3) << 3) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv8 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv3 32)) (_ bv3 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /30: to + (((sub - from) >>> 2) << 2) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv4 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv2 32)) (_ bv2 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /31: to + (((sub - from) >>> 1) << 1) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv2 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv1 32)) (_ bv1 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; rebase /32: to + (((sub - from) >>> 0) << 0) = sub - from + to, for sub - from a multiple of the block
(push 1)
(assert (= (bvurem (bvsub a d) (_ bv1 32)) (_ bv0 32)))
(assert (not (= (bvadd t (bvshl (bvlshr (bvsub a d) (_ bv0 32)) (_ bv0 32))) (bvadd (bvsub a d) t))))
(check-sat)
(pop 1)

; split /0: for an aligned network, + 2^31 (IPv4 code) = | 2^31 (IPv6 code)
(push 1)
(assert (= a (_ bv0 32)))
(assert (not (= (bvadd a (_ bv2147483648 32)) (bvor a (_ bv2147483648 32)))))
(check-sat)
(pop 1)

; split /1: for an aligned network, + 2^30 (IPv4 code) = | 2^30 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv2147483648 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv1073741824 32)) (bvor a (_ bv1073741824 32)))))
(check-sat)
(pop 1)

; split /2: for an aligned network, + 2^29 (IPv4 code) = | 2^29 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv1073741824 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv536870912 32)) (bvor a (_ bv536870912 32)))))
(check-sat)
(pop 1)

; split /3: for an aligned network, + 2^28 (IPv4 code) = | 2^28 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv536870912 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv268435456 32)) (bvor a (_ bv268435456 32)))))
(check-sat)
(pop 1)

; split /4: for an aligned network, + 2^27 (IPv4 code) = | 2^27 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv268435456 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv134217728 32)) (bvor a (_ bv134217728 32)))))
(check-sat)
(pop 1)

; split /5: for an aligned network, + 2^26 (IPv4 code) = | 2^26 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv134217728 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv67108864 32)) (bvor a (_ bv67108864 32)))))
(check-sat)
(pop 1)

; split /6: for an aligned network, + 2^25 (IPv4 code) = | 2^25 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv67108864 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv33554432 32)) (bvor a (_ bv33554432 32)))))
(check-sat)
(pop 1)

; split /7: for an aligned network, + 2^24 (IPv4 code) = | 2^24 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv33554432 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv16777216 32)) (bvor a (_ bv16777216 32)))))
(check-sat)
(pop 1)

; split /8: for an aligned network, + 2^23 (IPv4 code) = | 2^23 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv16777216 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv8388608 32)) (bvor a (_ bv8388608 32)))))
(check-sat)
(pop 1)

; split /9: for an aligned network, + 2^22 (IPv4 code) = | 2^22 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv8388608 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv4194304 32)) (bvor a (_ bv4194304 32)))))
(check-sat)
(pop 1)

; split /10: for an aligned network, + 2^21 (IPv4 code) = | 2^21 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv4194304 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv2097152 32)) (bvor a (_ bv2097152 32)))))
(check-sat)
(pop 1)

; split /11: for an aligned network, + 2^20 (IPv4 code) = | 2^20 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv2097152 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv1048576 32)) (bvor a (_ bv1048576 32)))))
(check-sat)
(pop 1)

; split /12: for an aligned network, + 2^19 (IPv4 code) = | 2^19 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv1048576 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv524288 32)) (bvor a (_ bv524288 32)))))
(check-sat)
(pop 1)

; split /13: for an aligned network, + 2^18 (IPv4 code) = | 2^18 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv524288 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv262144 32)) (bvor a (_ bv262144 32)))))
(check-sat)
(pop 1)

; split /14: for an aligned network, + 2^17 (IPv4 code) = | 2^17 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv262144 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv131072 32)) (bvor a (_ bv131072 32)))))
(check-sat)
(pop 1)

; split /15: for an aligned network, + 2^16 (IPv4 code) = | 2^16 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv131072 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv65536 32)) (bvor a (_ bv65536 32)))))
(check-sat)
(pop 1)

; split /16: for an aligned network, + 2^15 (IPv4 code) = | 2^15 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv65536 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv32768 32)) (bvor a (_ bv32768 32)))))
(check-sat)
(pop 1)

; split /17: for an aligned network, + 2^14 (IPv4 code) = | 2^14 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv32768 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv16384 32)) (bvor a (_ bv16384 32)))))
(check-sat)
(pop 1)

; split /18: for an aligned network, + 2^13 (IPv4 code) = | 2^13 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv16384 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv8192 32)) (bvor a (_ bv8192 32)))))
(check-sat)
(pop 1)

; split /19: for an aligned network, + 2^12 (IPv4 code) = | 2^12 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv8192 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv4096 32)) (bvor a (_ bv4096 32)))))
(check-sat)
(pop 1)

; split /20: for an aligned network, + 2^11 (IPv4 code) = | 2^11 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv4096 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv2048 32)) (bvor a (_ bv2048 32)))))
(check-sat)
(pop 1)

; split /21: for an aligned network, + 2^10 (IPv4 code) = | 2^10 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv2048 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv1024 32)) (bvor a (_ bv1024 32)))))
(check-sat)
(pop 1)

; split /22: for an aligned network, + 2^9 (IPv4 code) = | 2^9 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv1024 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv512 32)) (bvor a (_ bv512 32)))))
(check-sat)
(pop 1)

; split /23: for an aligned network, + 2^8 (IPv4 code) = | 2^8 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv512 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv256 32)) (bvor a (_ bv256 32)))))
(check-sat)
(pop 1)

; split /24: for an aligned network, + 2^7 (IPv4 code) = | 2^7 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv256 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv128 32)) (bvor a (_ bv128 32)))))
(check-sat)
(pop 1)

; split /25: for an aligned network, + 2^6 (IPv4 code) = | 2^6 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv128 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv64 32)) (bvor a (_ bv64 32)))))
(check-sat)
(pop 1)

; split /26: for an aligned network, + 2^5 (IPv4 code) = | 2^5 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv64 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv32 32)) (bvor a (_ bv32 32)))))
(check-sat)
(pop 1)

; split /27: for an aligned network, + 2^4 (IPv4 code) = | 2^4 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv32 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv16 32)) (bvor a (_ bv16 32)))))
(check-sat)
(pop 1)

; split /28: for an aligned network, + 2^3 (IPv4 code) = | 2^3 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv16 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv8 32)) (bvor a (_ bv8 32)))))
(check-sat)
(pop 1)

; split /29: for an aligned network, + 2^2 (IPv4 code) = | 2^2 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv8 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv4 32)) (bvor a (_ bv4 32)))))
(check-sat)
(pop 1)

; split /30: for an aligned network, + 2^1 (IPv4 code) = | 2^1 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv4 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv2 32)) (bvor a (_ bv2 32)))))
(check-sat)
(pop 1)

; split /31: for an aligned network, + 2^0 (IPv4 code) = | 2^0 (IPv6 code)
(push 1)
(assert (= (bvurem a (_ bv2 32)) (_ bv0 32)))
(assert (not (= (bvadd a (_ bv1 32)) (bvor a (_ bv1 32)))))
(check-sat)
(pop 1)
