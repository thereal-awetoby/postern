// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {NearSignature} from "./NearSignature.sol";

interface ISanctionsList {
    function isSanctioned(address account) external view returns (bool);
}

/// Moves money out of an address people already know and into one shielded Zcash
/// address its owner chose. The money can only go to a deposit address that NEAR
/// signed for that owner, so whoever triggers a move cannot change where it goes.
contract Postern {
    struct Rule {
        bytes32 destination; // keccak256 of the owner's shielded address
        address keeper; // may trigger moves besides the owner; zero means anyone
        uint16 maxCostBps; // the most a swap may cost, by the dollar values in the quote
        uint32 day;
        uint48 last; // the block of this owner's latest event
        uint128 dailyCap; // tokens that may be pulled in one UTC day
        uint128 pulled;
    }

    /// A quote as NEAR's 1Click service returns it. The text fields are the ones it signs.
    struct Quote {
        address owner;
        address token; // zero for BNB
        address depositAddress;
        uint256 amountIn;
        uint256 minAmountIn;
        uint256 amountOut;
        uint256 minAmountOut;
        uint256 refundFee;
        uint256 withdrawFee;
        uint256 slippage;
        uint256 timeEstimate;
        uint256 waitMs; // zero if the quote was requested without a waiting time
        string swapType;
        string referral;
        string recipient;
        string amountInFormatted;
        string amountInUsd;
        string amountOutFormatted;
        string amountOutUsd;
        string deadline;
        string timeWhenInactive;
        string timestamp;
        bytes32 r;
        bytes32 s;
    }

    uint256 private constant MAX_QUOTE_AGE = 15 minutes;
    uint256 private constant MIN_TIME_LEFT = 10 minutes;
    /// One bit per ASCII code: letters, digits and . : - _
    uint256 private constant PLAIN = 0x7fffffe87fffffe07ff600000000000;

    NearSignature public immutable near;
    ISanctionsList public immutable sanctions;

    mapping(address token => string) public assetId;
    mapping(address owner => Rule) public rules;
    mapping(address depositAddress => bool) public used;

    /// `previous` is the block of the owner's event before this one. Starting from `last`, a site can
    /// read an owner's whole history from any node, with no server that keeps an index.
    event Opened(
        address indexed owner,
        string zcashAddress,
        address keeper,
        uint16 maxCostBps,
        uint128 dailyCap,
        uint256 previous
    );
    event Closed(address indexed owner, uint256 previous);
    event Moved(address indexed owner, address indexed token, uint256 amount, address depositAddress, uint256 previous);

    error Shut();
    error Flagged();
    error NotAllowed();
    error NotShielded();
    error UnknownToken();
    error WrongValue();
    error NotYourAddress();
    error NotSignedByNear();
    error AlreadyUsed();
    error Expired();
    error TooExpensive();
    error OverDailyCap();
    error BadText();
    error TransferFailed();

    /// Everything set here is fixed for good. There is no admin.
    /// Apart from BNB, every token must be a dollar stablecoin with 18 decimals,
    /// because one daily cap covers them all.
    constructor(NearSignature near_, ISanctionsList sanctions_, address[] memory tokens, string[] memory ids) {
        near = near_;
        sanctions = sanctions_;
        for (uint256 i = 0; i < tokens.length; ++i) {
            assetId[tokens[i]] = ids[i];
        }
    }

    /// The Zcash address is passed in full, not as a hash, so owners can read it in their wallet
    /// before they sign. Use it for nothing else. Calling this again points the door somewhere new.
    function open(string calldata zcashAddress, address keeper, uint16 maxCostBps, uint128 dailyCap) external {
        if (!_shielded(bytes(zcashAddress))) revert NotShielded();
        if (maxCostBps > 10_000) revert NotAllowed();
        Rule storage rule = rules[msg.sender];
        rule.destination = keccak256(bytes(zcashAddress));
        rule.keeper = keeper;
        rule.maxCostBps = maxCostBps;
        rule.dailyCap = dailyCap;
        emit Opened(msg.sender, zcashAddress, keeper, maxCostBps, dailyCap, _step(rule));
    }

    function close() external {
        Rule storage rule = rules[msg.sender];
        uint256 previous = _step(rule);
        rule.destination = 0;
        emit Closed(msg.sender, previous);
    }

    /// Tokens are pulled with the owner's approval. BNB is sent along by the owner.
    function move(Quote calldata q) external payable {
        Rule storage rule = rules[q.owner];
        if (rule.destination == 0) revert Shut();
        if (sanctions.isSanctioned(q.owner)) revert Flagged();
        if (msg.sender != q.owner && rule.keeper != address(0) && msg.sender != rule.keeper) revert NotAllowed();
        if (bytes(assetId[q.token]).length == 0) revert UnknownToken();
        if (keccak256(bytes(q.recipient)) != rule.destination) revert NotYourAddress();
        if (used[q.depositAddress]) revert AlreadyUsed();
        if (
            _time(q.timestamp) + MAX_QUOTE_AGE < block.timestamp
                || _time(q.timeWhenInactive) < block.timestamp + MIN_TIME_LEFT
        ) revert Expired();
        // The contract writes the quote out itself, so nothing can hide in it.
        if (!near.valid(sha256(quoteText(q)), q.r, q.s)) revert NotSignedByNear();

        uint256 leastOutUsd = _usd(q.amountOutUsd) * q.minAmountOut / q.amountOut;
        if (leastOutUsd * 10_000 < _usd(q.amountInUsd) * (10_000 - rule.maxCostBps)) revert TooExpensive();

        used[q.depositAddress] = true;
        emit Moved(q.owner, q.token, q.amountIn, q.depositAddress, _step(rule));
        if (q.token == address(0)) {
            if (msg.sender != q.owner || msg.value != q.amountIn) revert WrongValue();
            (bool sent,) = q.depositAddress.call{value: msg.value}("");
            if (!sent) revert TransferFailed();
        } else {
            if (msg.value != 0) revert WrongValue();
            _count(rule, q.amountIn);
            _pull(q.token, q.owner, q.depositAddress, q.amountIn);
        }
    }

    /// The exact text NEAR hashes and signs for a quote with these values: JSON with sorted keys.
    function quoteText(Quote calldata q) public view returns (bytes memory) {
        string memory amount = _num(q.amountIn);
        bytes memory a = bytes.concat(
            abi.encodePacked('{"amount":"', amount, '","amountIn":"', amount),
            abi.encodePacked('","amountInFormatted":"', _plain(q.amountInFormatted)),
            abi.encodePacked('","amountInUsd":"', _plain(q.amountInUsd), '","amountOut":"', _num(q.amountOut)),
            abi.encodePacked('","amountOutFormatted":"', _plain(q.amountOutFormatted)),
            abi.encodePacked('","amountOutUsd":"', _plain(q.amountOutUsd), '","deadline":"', _plain(q.deadline)),
            abi.encodePacked('","depositAddress":"', _address(q.depositAddress), '","depositType":"ORIGIN_CHAIN"')
        );
        bytes memory b = bytes.concat(
            abi.encodePacked(
                ',"destinationAsset":"nep141:zec.omft.near","dry":false,"minAmountIn":"', _num(q.minAmountIn)
            ),
            abi.encodePacked('","minAmountOut":"', _num(q.minAmountOut), '","originAsset":"', assetId[q.token], '"'),
            q.waitMs == 0 ? bytes("") : abi.encodePacked(',"quoteWaitingTimeMs":', _num(q.waitMs)),
            abi.encodePacked(',"recipient":"', _plain(q.recipient), '","recipientType":"DESTINATION_CHAIN"'),
            bytes(q.referral).length == 0 ? bytes("") : abi.encodePacked(',"referral":"', _plain(q.referral), '"')
        );
        bytes memory c = bytes.concat(
            abi.encodePacked(',"refundFee":"', _num(q.refundFee), '","refundTo":"', _address(q.owner)),
            abi.encodePacked('","refundType":"ORIGIN_CHAIN","slippageTolerance":', _num(q.slippage)),
            abi.encodePacked(',"swapType":"', _plain(q.swapType), '","timeEstimate":', _num(q.timeEstimate)),
            abi.encodePacked(
                ',"timeWhenInactive":"', _plain(q.timeWhenInactive), '","timestamp":"', _plain(q.timestamp)
            ),
            abi.encodePacked('","withdrawFee":"', _num(q.withdrawFee), '"}')
        );
        return bytes.concat(a, b, c);
    }

    function _step(Rule storage rule) private returns (uint256 previous) {
        previous = rule.last;
        rule.last = uint48(block.number);
    }

    /// The cap counts tokens, not the quote's dollar values, so it holds even if NEAR's key is stolen.
    function _count(Rule storage rule, uint256 amount) private {
        uint32 today = uint32(block.timestamp / 1 days);
        uint256 total = (rule.day == today ? rule.pulled : 0) + amount;
        if (total > rule.dailyCap) revert OverDailyCap();
        rule.day = today;
        rule.pulled = uint128(total);
    }

    /// Every token here answers true when it has moved. No answer means there is no token at all.
    function _pull(address token, address from, address to, uint256 amount) private {
        // transferFrom(address,address,uint256)
        (bool ok, bytes memory out) = token.call(abi.encodeWithSelector(0x23b872dd, from, to, amount));
        if (!ok || out.length != 32 || !abi.decode(out, (bool))) revert TransferFailed();
    }

    /// True for a unified address: u1…, or utest1… on Zcash's test network. A t-address would leave
    /// the whole trip in public. That the address holds the shielded part NEAR pays is checked
    /// before the owner signs, in app/src/zcash.ts.
    function _shielded(bytes calldata a) private pure returns (bool) {
        return (a.length > 2 && bytes2(a) == "u1") || (a.length > 6 && bytes6(a) == "utest1");
    }

    /// Refuses any character that could close a field early.
    function _plain(string calldata text) private pure returns (string calldata) {
        bytes calldata b = bytes(text);
        for (uint256 i = 0; i < b.length; ++i) {
            if ((PLAIN >> uint8(b[i])) & 1 == 0) revert BadText();
        }
        return text;
    }

    /// "509.51856" to 18 decimals.
    function _usd(string calldata text) private pure returns (uint256 v) {
        bytes calldata b = bytes(text);
        uint256 places;
        bool point;
        for (uint256 i = 0; i < b.length; ++i) {
            if (b[i] == "." && !point) {
                point = true;
                continue;
            }
            uint256 digit = uint8(b[i]);
            if (digit < 48 || digit > 57 || places == 18) revert BadText();
            v = v * 10 + digit - 48;
            if (point) ++places;
        }
        v *= 10 ** (18 - places);
    }

    function _num(uint256 v) private pure returns (string memory) {
        if (v == 0) return "0";
        uint256 n;
        for (uint256 t = v; t != 0; t /= 10) {
            ++n;
        }
        bytes memory out = new bytes(n);
        while (v != 0) {
            out[--n] = bytes1(uint8(48 + v % 10));
            v /= 10;
        }
        return string(out);
    }

    /// Mixed-case checksum form, which is how NEAR writes BNB Chain addresses.
    function _address(address a) private pure returns (string memory) {
        bytes memory out = new bytes(42);
        out[0] = "0";
        out[1] = "x";
        uint256 v = uint160(a);
        for (uint256 i = 41; i > 1; --i) {
            uint256 digit = v & 0xf;
            out[i] = bytes1(uint8(digit < 10 ? 48 + digit : 87 + digit));
            v >>= 4;
        }
        uint256 h;
        assembly ("memory-safe") {
            h := keccak256(add(out, 0x22), 40)
        }
        for (uint256 i = 2; i < 42; ++i) {
            if (uint8(out[i]) > 96 && (h >> (4 * (65 - i))) & 0xf > 7) out[i] = bytes1(uint8(out[i]) - 32);
        }
        return string(out);
    }

    /// "2026-12-23T15:57:06.686Z" to seconds since 1970.
    function _time(string calldata text) private pure returns (uint256) {
        bytes calldata b = bytes(text);
        if (b.length != 24 || b[10] != "T" || b[23] != "Z") revert BadText();
        uint256 y = _two(b, 0) * 100 + _two(b, 2);
        uint256 m = _two(b, 5);
        if (m <= 2) y -= 1;
        uint256 era = y / 400;
        uint256 yearOfEra = y - era * 400;
        uint256 dayOfYear = (153 * (m > 2 ? m - 3 : m + 9) + 2) / 5 + _two(b, 8) - 1;
        uint256 day = era * 146097 + yearOfEra * 365 + yearOfEra / 4 - yearOfEra / 100 + dayOfYear - 719468;
        return day * 1 days + _two(b, 11) * 1 hours + _two(b, 14) * 1 minutes + _two(b, 17);
    }

    function _two(bytes calldata b, uint256 i) private pure returns (uint256) {
        uint256 hi = uint8(b[i]);
        uint256 lo = uint8(b[i + 1]);
        if (hi < 48 || hi > 57 || lo < 48 || lo > 57) revert BadText();
        return (hi - 48) * 10 + lo - 48;
    }
}
