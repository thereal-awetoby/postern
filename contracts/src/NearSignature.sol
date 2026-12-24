// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// Checks an Ed25519 signature made by one fixed key over a 32-byte hash that was
/// written in base58 before signing. NEAR's 1Click service signs its quotes this way.
contract NearSignature {
    uint256 private constant P = 0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffed;
    uint256 private constant L = 0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3ed;
    uint256 private constant D = 0x52036cee2b6ffe738cc740797779e89800700a4d4141d8ab75eb4dca135978a3;
    uint256 private constant SQRT_M1 = 0x2b8324804fc1df0b2b4d00993dfbd7a72f431806ad2fe478c4ee1b274a0ea0b0;
    uint256 private constant BX = 0x216936D3CD6E53FEC0A4E231FDD6DC5C692CC7609525A7B2C9562D608F25D51A;
    uint256 private constant BY = 0x6666666666666666666666666666666666666666666666666666666666666658;
    /// 2^256 mod L
    uint256 private constant R256 = 0x0ffffffffffffffffffffffffffffffec6ef5bf4737dcf70d6ec31748d98951d;

    bytes32 public immutable KEY;

    // B, -A and B-A, each stored as (y-x, y+x, 2dxy)
    uint256 private immutable B0;
    uint256 private immutable B1;
    uint256 private immutable B2;
    uint256 private immutable N0;
    uint256 private immutable N1;
    uint256 private immutable N2;
    uint256 private immutable S0;
    uint256 private immutable S1;
    uint256 private immutable S2;

    error BadKey();

    constructor(bytes32 key) {
        KEY = key;
        uint256 y = _reverse(uint256(key));
        uint256 sign = y >> 255;
        y &= (1 << 255) - 1;
        if (y >= P) revert BadKey();

        uint256 yy = mulmod(y, y, P);
        uint256 u = addmod(yy, P - 1, P);
        uint256 v = addmod(mulmod(D, yy, P), 1, P);
        uint256 v3 = mulmod(mulmod(v, v, P), v, P);
        uint256 v7 = mulmod(mulmod(v3, v3, P), v, P);
        uint256 x = mulmod(mulmod(u, v3, P), _pow(mulmod(u, v7, P), (P - 5) / 8), P);
        uint256 vxx = mulmod(v, mulmod(x, x, P), P);
        if (vxx != u) {
            if (vxx != (P - u) % P) revert BadKey();
            x = mulmod(x, SQRT_M1, P);
        }
        if (x == 0) revert BadKey();
        if (x & 1 != sign) x = P - x;
        x = P - x; // work with -A

        (B0, B1, B2) = _entry(BX, BY);
        (N0, N1, N2) = _entry(x, y);
        (uint256 sx, uint256 sy) = _addAffine(BX, BY, x, y);
        (S0, S1, S2) = _entry(sx, sy);
    }

    /// `r` and `s` are the two halves of the signature exactly as NEAR returns them.
    function valid(bytes32 hash, bytes32 r, bytes32 s) public view returns (bool) {
        uint256 si = _reverse(uint256(s));
        if (si >= L) return false;
        uint256 k = _challenge(r, KEY, _base58(uint256(hash)));

        uint256[12] memory t;
        (t[3], t[4], t[5]) = (B0, B1, B2);
        (t[6], t[7], t[8]) = (N0, N1, N2);
        (t[9], t[10], t[11]) = (S0, S1, S2);

        (uint256 x, uint256 y, uint256 z) = _mul(t, si, k);
        uint256 zi = _pow(z, P - 2);
        x = mulmod(x, zi, P);
        y = mulmod(y, zi, P);
        return _reverse(y | ((x & 1) << 255)) == uint256(r);
    }

    /// s*B + k*(-A)
    function _mul(uint256[12] memory table, uint256 s, uint256 k)
        private
        pure
        returns (uint256 x, uint256 y, uint256 z)
    {
        assembly ("memory-safe") {
            let p := P
            let pp := add(p, p)
            y := 1
            z := 1
            for { let i := 253 } gt(i, 0) {} {
                i := sub(i, 1)
                // double
                let a := mulmod(x, x, p)
                let b := mulmod(y, y, p)
                let h := sub(pp, add(a, b))
                let e := add(x, y)
                e := addmod(mulmod(e, e, p), h, p)
                let g := add(b, sub(p, a))
                let f := mulmod(z, z, p)
                f := addmod(g, sub(pp, add(f, f)), p)
                x := mulmod(e, f, p)
                y := mulmod(g, h, p)
                z := mulmod(f, g, p)
                // add the table entry picked by this bit of s and k
                let w := or(and(shr(i, s), 1), shl(1, and(shr(i, k), 1)))
                if w {
                    let q := add(table, mul(w, 0x60))
                    let c := mulmod(mulmod(e, h, p), mload(add(q, 0x40)), p)
                    a := mulmod(add(y, sub(p, x)), mload(q), p)
                    b := mulmod(add(y, x), mload(add(q, 0x20)), p)
                    e := add(b, sub(p, a))
                    h := add(b, a)
                    let dd := add(z, z)
                    f := addmod(dd, sub(p, c), p)
                    g := addmod(dd, c, p)
                    x := mulmod(e, f, p)
                    y := mulmod(g, h, p)
                    z := mulmod(f, g, p)
                }
            }
        }
    }

    /// SHA-512(r || key || text) read as a little-endian number, mod L.
    function _challenge(bytes32 r, bytes32 key, bytes memory text) private pure returns (uint256) {
        bytes memory m = bytes.concat(r, key, text);
        uint256 n = m.length;
        // One SHA-512 block holds up to 111 bytes, and a base58 hash is at most 44.
        m = bytes.concat(m, hex"80", new bytes(111 - n), bytes16(uint128(n * 8)));
        (uint256 hi, uint256 lo) = _sha512(m);
        return addmod(mulmod(_reverse(lo), R256, L), _reverse(hi), L);
    }

    function _sha512(bytes memory block_) private pure returns (uint256 hi, uint256 lo) {
        bytes memory k = hex"428a2f98d728ae227137449123ef65cdb5c0fbcfec4d3b2fe9b5dba58189dbbc"
            hex"3956c25bf348b53859f111f1b605d019923f82a4af194f9bab1c5ed5da6d8118"
            hex"d807aa98a303024212835b0145706fbe243185be4ee4b28c550c7dc3d5ffb4e2"
            hex"72be5d74f27b896f80deb1fe3b1696b19bdc06a725c71235c19bf174cf692694"
            hex"e49b69c19ef14ad2efbe4786384f25e30fc19dc68b8cd5b5240ca1cc77ac9c65"
            hex"2de92c6f592b02754a7484aa6ea6e4835cb0a9dcbd41fbd476f988da831153b5"
            hex"983e5152ee66dfaba831c66d2db43210b00327c898fb213fbf597fc7beef0ee4"
            hex"c6e00bf33da88fc2d5a79147930aa72506ca6351e003826f142929670a0e6e70"
            hex"27b70a8546d22ffc2e1b21385c26c9264d2c6dfc5ac42aed53380d139d95b3df"
            hex"650a73548baf63de766a0abb3c77b2a881c2c92e47edaee692722c851482353b"
            hex"a2bfe8a14cf10364a81a664bbc423001c24b8b70d0f89791c76c51a30654be30"
            hex"d192e819d6ef5218d69906245565a910f40e35855771202a106aa07032bbd1b8"
            hex"19a4c116b8d2d0c81e376c085141ab532748774cdf8eeb9934b0bcb5e19b48a8"
            hex"391c0cb3c5c95a634ed8aa4ae3418acb5b9cca4f7763e373682e6ff3d6b2b8a3"
            hex"748f82ee5defb2fc78a5636f43172f6084c87814a1f0ab728cc702081a6439ec"
            hex"90befffa23631e28a4506cebde82bde9bef9a3f7b2c67915c67178f2e372532b"
            hex"ca273eceea26619cd186b8c721c0c207eada7dd6cde0eb1ef57d4f7fee6ed178"
            hex"06f067aa72176fba0a637dc5a2c898a6113f9804bef90dae1b710b35131c471b"
            hex"28db77f523047d8432caab7b40c724933c9ebe0a15c9bebc431d67c49c100d4c"
            hex"4cc5d4becb3e42b6597f299cfc657e2a5fcb6fab3ad6faec6c44198c4a475817";
        uint256[80] memory w;
        uint256[8] memory v;
        assembly ("memory-safe") {
            function rot(x, n) -> y {
                // x holds the same 64-bit word twice, so one shift is a rotate
                y := shr(n, x)
            }
            let M := 0xffffffffffffffff
            for { let i := 0 } lt(i, 16) { i := add(i, 1) } {
                mstore(add(w, shl(5, i)), shr(192, mload(add(add(block_, 0x20), shl(3, i)))))
            }
            for { let i := 16 } lt(i, 80) { i := add(i, 1) } {
                let q := add(w, shl(5, i))
                let a := mload(sub(q, 480))
                a := or(a, shl(64, a))
                let b := mload(sub(q, 64))
                b := or(b, shl(64, b))
                let s0 := xor(xor(rot(a, 1), rot(a, 8)), shr(7, and(a, M)))
                let s1 := xor(xor(rot(b, 19), rot(b, 61)), shr(6, and(b, M)))
                mstore(q, and(add(add(and(s0, M), mload(sub(q, 512))), add(and(s1, M), mload(sub(q, 224)))), M))
            }
            mstore(v, 0x6a09e667f3bcc908)
            mstore(add(v, 0x20), 0xbb67ae8584caa73b)
            mstore(add(v, 0x40), 0x3c6ef372fe94f82b)
            mstore(add(v, 0x60), 0xa54ff53a5f1d36f1)
            mstore(add(v, 0x80), 0x510e527fade682d1)
            mstore(add(v, 0xa0), 0x9b05688c2b3e6c1f)
            mstore(add(v, 0xc0), 0x1f83d9abfb41bd6b)
            mstore(add(v, 0xe0), 0x5be0cd19137e2179)
            for { let i := 0 } lt(i, 80) { i := add(i, 1) } {
                let e := mload(add(v, 0x80))
                let ee := or(e, shl(64, e))
                let f := mload(add(v, 0xa0))
                let g := mload(add(v, 0xc0))
                let t1 := and(xor(xor(rot(ee, 14), rot(ee, 18)), rot(ee, 41)), M)
                t1 := add(t1, xor(g, and(e, xor(f, g))))
                t1 := add(t1, mload(add(v, 0xe0)))
                t1 := add(t1, shr(192, mload(add(add(k, 0x20), shl(3, i)))))
                t1 := add(t1, mload(add(w, shl(5, i))))
                mstore(add(v, 0xe0), g)
                mstore(add(v, 0xc0), f)
                mstore(add(v, 0xa0), e)
                mstore(add(v, 0x80), and(add(mload(add(v, 0x60)), t1), M))
                let a := mload(v)
                let aa := or(a, shl(64, a))
                let b := mload(add(v, 0x20))
                let c := mload(add(v, 0x40))
                let t2 := and(xor(xor(rot(aa, 28), rot(aa, 34)), rot(aa, 39)), M)
                t2 := add(t2, xor(and(a, xor(b, c)), and(b, c)))
                mstore(add(v, 0x60), c)
                mstore(add(v, 0x40), b)
                mstore(add(v, 0x20), a)
                mstore(v, and(add(t1, t2), M))
            }
            hi := or(
                or(
                    shl(192, and(add(mload(v), 0x6a09e667f3bcc908), M)),
                    shl(128, and(add(mload(add(v, 0x20)), 0xbb67ae8584caa73b), M))
                ),
                or(
                    shl(64, and(add(mload(add(v, 0x40)), 0x3c6ef372fe94f82b), M)),
                    and(add(mload(add(v, 0x60)), 0xa54ff53a5f1d36f1), M)
                )
            )
            lo := or(
                or(
                    shl(192, and(add(mload(add(v, 0x80)), 0x510e527fade682d1), M)),
                    shl(128, and(add(mload(add(v, 0xa0)), 0x9b05688c2b3e6c1f), M))
                ),
                or(
                    shl(64, and(add(mload(add(v, 0xc0)), 0x1f83d9abfb41bd6b), M)),
                    and(add(mload(add(v, 0xe0)), 0x5be0cd19137e2179), M)
                )
            )
        }
    }

    function _base58(uint256 n) private pure returns (bytes memory out) {
        bytes memory abc = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
        bytes memory buf = new bytes(76);
        uint256 i = 76;
        uint256 v = n;
        unchecked {
            while (v != 0) {
                buf[--i] = abc[v % 58];
                v /= 58;
            }
            // every leading zero byte becomes a "1"
            for (uint256 b = 0; b < 32 && (n >> (248 - 8 * b)) & 0xff == 0; ++b) {
                buf[--i] = "1";
            }
            out = new bytes(76 - i);
            for (uint256 j = 0; j < out.length; ++j) {
                out[j] = buf[i + j];
            }
        }
    }

    function _pow(uint256 b, uint256 e) private view returns (uint256 r) {
        assembly ("memory-safe") {
            let m := mload(0x40)
            mstore(m, 0x20)
            mstore(add(m, 0x20), 0x20)
            mstore(add(m, 0x40), 0x20)
            mstore(add(m, 0x60), b)
            mstore(add(m, 0x80), e)
            mstore(add(m, 0xa0), P)
            if iszero(staticcall(gas(), 5, m, 0xc0, m, 0x20)) { revert(0, 0) }
            r := mload(m)
        }
    }

    function _entry(uint256 x, uint256 y) private pure returns (uint256, uint256, uint256) {
        return (addmod(y, P - x, P), addmod(y, x, P), mulmod(addmod(D, D, P), mulmod(x, y, P), P));
    }

    function _addAffine(uint256 x1, uint256 y1, uint256 x2, uint256 y2) private view returns (uint256 x, uint256 y) {
        uint256 e = mulmod(D, mulmod(mulmod(x1, x2, P), mulmod(y1, y2, P), P), P);
        x = mulmod(addmod(mulmod(x1, y2, P), mulmod(x2, y1, P), P), _pow(addmod(1, e, P), P - 2), P);
        y = mulmod(addmod(mulmod(y1, y2, P), mulmod(x1, x2, P), P), _pow(addmod(1, P - e, P), P - 2), P);
    }

    function _reverse(uint256 v) private pure returns (uint256) {
        v = ((v >> 8) & 0x00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF)
            | ((v & 0x00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF) << 8);
        v = ((v >> 16) & 0x0000FFFF0000FFFF0000FFFF0000FFFF0000FFFF0000FFFF0000FFFF0000FFFF)
            | ((v & 0x0000FFFF0000FFFF0000FFFF0000FFFF0000FFFF0000FFFF0000FFFF0000FFFF) << 16);
        v = ((v >> 32) & 0x00000000FFFFFFFF00000000FFFFFFFF00000000FFFFFFFF00000000FFFFFFFF)
            | ((v & 0x00000000FFFFFFFF00000000FFFFFFFF00000000FFFFFFFF00000000FFFFFFFF) << 32);
        v = ((v >> 64) & 0x0000000000000000FFFFFFFFFFFFFFFF0000000000000000FFFFFFFFFFFFFFFF)
            | ((v & 0x0000000000000000FFFFFFFFFFFFFFFF0000000000000000FFFFFFFFFFFFFFFF) << 64);
        return (v >> 128) | (v << 128);
    }
}
