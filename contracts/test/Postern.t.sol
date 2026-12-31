// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {NearSignature} from "../src/NearSignature.sol";
import {ISanctionsList, Postern} from "../src/Postern.sol";

interface Vm {
    function assume(bool ok) external pure;
    function createEd25519Key(bytes32 salt) external pure returns (bytes32 publicKey, bytes32 privateKey);
    function deal(address who, uint256 amount) external;
    function etch(address where, bytes calldata code) external;
    function expectEmit(address emitter) external;
    function expectRevert(bytes4 reason) external;
    function expectRevert(bytes calldata reason) external;
    function prank(address sender) external;
    function startPrank(address sender) external;
    function stopPrank() external;
    function roll(uint256 blockNumber) external;
    function replace(string calldata input, string calldata from, string calldata to)
        external
        pure
        returns (string memory output);
    function signEd25519(bytes calldata namespace, bytes calldata message, bytes32 privateKey)
        external
        pure
        returns (bytes memory signature);
    function toString(address value) external pure returns (string memory);
    function toString(uint256 value) external pure returns (string memory);
    function warp(uint256 time) external;
}

contract Token {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external virtual returns (bool) {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

/// Says no instead of reverting.
contract RefusingToken is Token {
    function transferFrom(address, address, uint256) external pure override returns (bool) {
        return false;
    }
}

contract SanctionsList is ISanctionsList {
    mapping(address => bool) public isSanctioned;

    function add(address account) external {
        isSanctioned[account] = true;
    }
}

abstract contract Signing {
    Vm internal constant vm = Vm(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    /// Signs the way NEAR does: Ed25519 over the hash written in base58.
    function sign(bytes32 hash, bytes32 privateKey) internal pure returns (bytes32 r, bytes32 s) {
        return abi.decode(vm.signEd25519("", base58(hash), privateKey), (bytes32, bytes32));
    }

    /// Long division over the bytes, written separately from the one in the contract.
    function base58(bytes32 hash) internal pure returns (bytes memory out) {
        bytes memory digits = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
        uint256 first;
        while (first < 32 && hash[first] == 0) {
            out = bytes.concat(out, "1");
            ++first;
        }
        bytes memory number = abi.encodePacked(hash);
        bytes memory rest;
        while (first < 32) {
            uint256 left;
            for (uint256 i = first; i < 32; ++i) {
                left = left * 256 + uint8(number[i]);
                number[i] = bytes1(uint8(left / 58));
                left %= 58;
            }
            rest = bytes.concat(digits[left], rest);
            while (first < 32 && number[first] == 0) ++first;
        }
        out = bytes.concat(out, rest);
    }
}

contract NearSignatureTest is Signing {
    // A quote signature NEAR publishes in the tests of its own SDK, made with its staging key.
    // github.com/defuse-protocol/one-click-sdk-typescript, src/__tests__/quote-signature.test.ts
    bytes32 private constant KEY = 0x3fcf2735b7cd0bdc7fe19255f6f314de4e12b36289bf10a95f6d5b74ef386664;
    bytes32 private constant HASH = 0x07cbb749ded3052f71df14a1799f848991f3d196fd27cc05a58718740330efee;
    bytes32 private constant R = 0xca9ad37d8004e30bb6f2073b8c0e48774a7b400b168234aab1b0f3f7afe552fb;
    bytes32 private constant S = 0xac03a67ecd9c87b3670864b7a26fcfbfe21153b3c250f58ca01f138f71fcc608;

    NearSignature private immutable near = new NearSignature(KEY);

    function test_acceptsASignatureMadeByNear() public view {
        require(near.valid(HASH, R, S));
    }

    function testFuzz_refusesOneChangedBit(uint8 bit) public view {
        bytes32 flip = bytes32(uint256(1) << bit);
        require(!near.valid(HASH ^ flip, R, S));
        require(!near.valid(HASH, R ^ flip, S));
        require(!near.valid(HASH, R, S ^ flip));
    }

    function testFuzz_agreesWithFoundry(bytes32 salt, bytes32 hash) public {
        (bytes32 publicKey, bytes32 privateKey) = vm.createEd25519Key(salt);
        (bytes32 r, bytes32 s) = sign(hash, privateKey);
        require(new NearSignature(publicKey).valid(hash, r, s));
        require(!near.valid(hash, r, s), "another key");
    }

    function test_hashesThatStartWithZeros() public {
        (bytes32 publicKey, bytes32 privateKey) = vm.createEd25519Key("zeros");
        NearSignature other = new NearSignature(publicKey);
        for (uint256 zeros = 0; zeros <= 32; ++zeros) {
            bytes32 hash = zeros == 32 ? bytes32(0) : bytes32(type(uint256).max >> (8 * zeros));
            (bytes32 r, bytes32 s) = sign(hash, privateKey);
            require(other.valid(hash, r, s));
        }
    }

    /// Adding the group order to s gives a second signature for the same quote unless it is refused.
    function test_refusesTheSameSignatureWrittenAnotherWay() public view {
        uint256 order = 0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3ed;
        require(!near.valid(HASH, R, reversed(bytes32(uint256(reversed(S)) + order))));
    }

    function reversed(bytes32 v) private pure returns (bytes32 out) {
        for (uint256 i = 0; i < 32; ++i) {
            out |= bytes32(v[i]) >> (8 * (31 - i));
        }
    }
}

contract PosternTest is Signing {
    uint256 private constant NOW = 1_798_104_600; // 2026-12-24 09:30 UTC
    address private constant ALICE = address(0xA11CE);
    address private constant KEEPER = address(0xBEEF);
    address private constant STRANGER = address(0xBAD);
    address private constant MISSING = address(0x404); // no contract is there
    address private constant DEPOSIT = 0x52908400098527886E0F7030069857D2E4169EE7;
    string private constant SHIELDED = "u1madeupforthistest";
    string private constant USDT_ID = "nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near";
    string private constant BNB_ID = "nep245:v2_1.omni.hot.tg:56_11111111111111111111";

    Token private usdt;
    RefusingToken private refusing;
    SanctionsList private list;
    Postern private postern;
    bytes32 private privateKey;
    mapping(address => string) private idOf;

    function setUp() public {
        vm.warp(NOW);
        bytes32 publicKey;
        (publicKey, privateKey) = vm.createEd25519Key("near");
        usdt = new Token();
        refusing = new RefusingToken();
        list = new SanctionsList();

        address[] memory tokens = new address[](4);
        string[] memory ids = new string[](4);
        (tokens[0], ids[0]) = (address(usdt), USDT_ID);
        (tokens[1], ids[1]) = (address(0), BNB_ID);
        (tokens[2], ids[2]) = (address(refusing), "nep141:refusing");
        (tokens[3], ids[3]) = (MISSING, "nep141:missing");
        for (uint256 i = 0; i < 4; ++i) {
            idOf[tokens[i]] = ids[i];
        }
        postern = new Postern(new NearSignature(publicKey), list, tokens, ids);

        usdt.mint(ALICE, 1_000 ether);
        vm.deal(ALICE, 10 ether);
        vm.prank(ALICE);
        usdt.approve(address(postern), type(uint256).max);
        vm.prank(ALICE);
        postern.open(SHIELDED, KEEPER, 300, 60 ether);
    }

    // What NEAR signs

    /// The hash comes from NEAR's own SDK (quoteHash in quote-signature.ts) run on this quote.
    function test_writesTheTextNearSigns() public view {
        Postern.Quote memory q = quote();
        require(sha256(postern.quoteText(q)) == 0x98299e466f7d1532e73f086fb5d46b1c52f8ce06ad0f8d8d637558ccc3957e2c);
        q.waitMs = 0;
        q.referral = "";
        require(sha256(postern.quoteText(q)) == 0x147008f90dd5a88a020075295afb5af4110ce495ab667b1bb7b4fb62d0ad6084);
    }

    function testFuzz_writesTheTextNearSigns(address owner, address deposit, uint256[8] calldata n) public view {
        Postern.Quote memory q = quote();
        (q.owner, q.depositAddress) = (owner, deposit);
        (q.amountIn, q.minAmountIn, q.amountOut, q.minAmountOut) = (n[0], n[1], n[2], n[3]);
        (q.refundFee, q.withdrawFee, q.slippage, q.timeEstimate) = (n[4], n[5], n[6], n[7]);
        require(keccak256(postern.quoteText(q)) == keccak256(text(q)));
    }

    // Moves that go through

    function test_anApprovedTokenGoesToTheAddressNearSigned() public {
        Postern.Quote memory q = signed(quote());
        vm.prank(KEEPER);
        postern.move(q);
        require(usdt.balanceOf(DEPOSIT) == 25 ether);
        require(usdt.balanceOf(ALICE) == 975 ether);
        require(usdt.balanceOf(address(postern)) == 0);
    }

    function test_theOwnerSendsBnb() public {
        Postern.Quote memory q = signed(bnbQuote());
        vm.prank(ALICE);
        postern.move{value: q.amountIn}(q);
        require(DEPOSIT.balance == q.amountIn);
        require(address(postern).balance == 0);
    }

    function test_anyoneMayTriggerWhenThereIsNoKeeper() public {
        vm.prank(ALICE);
        postern.open(SHIELDED, address(0), 300, 60 ether);
        Postern.Quote memory q = signed(quote());
        vm.prank(STRANGER);
        postern.move(q);
        require(usdt.balanceOf(DEPOSIT) == 25 ether);
    }

    function test_openingPublishesTheWholeZcashAddress() public {
        vm.expectEmit(address(postern));
        emit Postern.Opened(STRANGER, SHIELDED, KEEPER, 300, 60 ether, 0);
        vm.prank(STRANGER);
        postern.open(SHIELDED, KEEPER, 300, 60 ether);
    }

    /// Every event names the block of the one before it, so an owner's history can be read backwards.
    function test_eachEventPointsToTheOneBefore() public {
        Postern.Quote memory q = signed(quote());
        vm.roll(70); // setUp opened the door in block 1
        vm.expectEmit(address(postern));
        emit Postern.Moved(ALICE, address(usdt), 25 ether, DEPOSIT, 1);
        vm.prank(KEEPER);
        postern.move(q);

        vm.roll(90);
        vm.expectEmit(address(postern));
        emit Postern.Closed(ALICE, 70);
        vm.prank(ALICE);
        postern.close();

        vm.expectEmit(address(postern));
        emit Postern.Opened(ALICE, SHIELDED, KEEPER, 300, 60 ether, 90);
        vm.prank(ALICE);
        postern.open(SHIELDED, KEEPER, 300, 60 ether);
    }

    /// Closing and opening again on the same day does not start a new daily limit.
    function test_closingDoesNotResetTheDailyCap() public {
        pull(DEPOSIT, NOW);
        pull(address(1), NOW);
        vm.startPrank(ALICE);
        postern.close();
        postern.open(SHIELDED, KEEPER, 300, 60 ether);
        vm.stopPrank();
        Postern.Quote memory q = quote();
        q.depositAddress = STRANGER;
        refuse(signed(q), KEEPER, Postern.OverDailyCap.selector);
    }

    function test_theOwnerCanPointTheDoorAtAnotherZcashWallet() public {
        vm.prank(ALICE);
        postern.open("u1anotherwallet", KEEPER, 300, 60 ether);
        refuse(signed(quote()), KEEPER, Postern.NotYourAddress.selector);
        Postern.Quote memory q = quote();
        q.recipient = "u1anotherwallet";
        q = signed(q);
        vm.prank(KEEPER);
        postern.move(q);
        require(usdt.balanceOf(DEPOSIT) == 25 ether);
    }

    function testFuzz_readsDates(uint32 offset, uint16 millis) public {
        uint256 time = uint256(offset) + 1_704_067_200; // from 2024 to 2160
        vm.warp(time);
        Postern.Quote memory q = quote();
        q.timestamp = date(time, millis % 1000);
        q.timeWhenInactive = date(time + 10 minutes, 0);
        q = signed(q);

        vm.warp(time + 1);
        refuse(q, KEEPER, Postern.Expired.selector); // one second short of ten minutes left
        vm.warp(time);
        vm.prank(KEEPER);
        postern.move(q);
    }

    // Moves that are refused

    function test_refusesAClosedDoor() public {
        Postern.Quote memory q = signed(quote());
        vm.prank(ALICE);
        postern.close();
        refuse(q, KEEPER, Postern.Shut.selector);
        q.owner = STRANGER;
        refuse(signed(q), KEEPER, Postern.Shut.selector);
    }

    function test_refusesAFlaggedWallet() public {
        list.add(ALICE);
        refuse(signed(quote()), KEEPER, Postern.Flagged.selector);
    }

    function test_refusesAStrangerWhenThereIsAKeeper() public {
        refuse(signed(quote()), STRANGER, Postern.NotAllowed.selector);
    }

    function test_refusesATokenItDoesNotKnow() public {
        Postern.Quote memory q = quote();
        q.token = address(new Token());
        refuse(q, KEEPER, Postern.UnknownToken.selector);
    }

    function test_refusesAnotherZcashAddressEvenIfNearSignedIt() public {
        Postern.Quote memory q = quote();
        q.recipient = "u1someoneelse";
        refuse(signed(q), KEEPER, Postern.NotYourAddress.selector);
    }

    function test_refusesAQuoteNearDidNotSign() public {
        refuse(quote(), KEEPER, Postern.NotSignedByNear.selector);
        (, bytes32 otherKey) = vm.createEd25519Key("not near");
        refuse(signedWith(quote(), otherKey), KEEPER, Postern.NotSignedByNear.selector);
    }

    function test_refusesAnythingChangedAfterSigning() public {
        for (uint256 i = 0; i < 16; ++i) {
            Postern.Quote memory q = signed(quote());
            if (i == 0) q.depositAddress = STRANGER;
            if (i == 1) q.amountIn = 26 ether;
            if (i == 2) q.minAmountIn = 1;
            if (i == 3) q.amountOut += 1;
            if (i == 4) q.minAmountOut += 1;
            if (i == 5) q.refundFee += 1;
            if (i == 6) q.withdrawFee += 1;
            if (i == 7) q.slippage += 1;
            if (i == 8) q.timeEstimate += 1;
            if (i == 9) q.waitMs = 0;
            if (i == 10) q.swapType = "FLEX_INPUT";
            if (i == 11) q.referral = "";
            if (i == 12) q.amountInUsd = "24.98";
            if (i == 13) q.amountOutUsd = "24.99";
            if (i == 14) q.deadline = "2027-01-01T00:00:00.000Z";
            if (i == 15) q.timestamp = "2026-12-24T09:30:00.001Z";
            refuse(q, KEEPER, Postern.NotSignedByNear.selector);
        }
    }

    /// NEAR would sign all of these for anyone who asks. The first would let a stranger collect
    /// Alice's refund after a swap that was meant to fail.
    function test_refusesOtherQuotesThatNearSigned() public {
        string memory alice = vm.toString(ALICE);
        string[2][6] memory changes = [
            [string.concat('"refundTo":"', alice), string.concat('"refundTo":"', vm.toString(STRANGER))],
            ['"refundType":"ORIGIN_CHAIN"', '"refundType":"INTENTS"'],
            ['"destinationAsset":"nep141:zec.omft.near"', '"destinationAsset":"nep141:wrap.near"'],
            ['"recipientType":"DESTINATION_CHAIN"', '"recipientType":"INTENTS"'],
            ['"dry":false', '"dry":true'],
            ['{"amount"', '{"customRecipientMsg":"hello","amount"']
        ];
        for (uint256 i = 0; i < changes.length; ++i) {
            Postern.Quote memory q = quote();
            string memory original = string(text(q));
            string memory changed = vm.replace(original, changes[i][0], changes[i][1]);
            require(keccak256(bytes(changed)) != keccak256(bytes(original)), "nothing changed");
            (q.r, q.s) = sign(sha256(bytes(changed)), privateKey);
            refuse(q, KEEPER, Postern.NotSignedByNear.selector);
        }
    }

    function test_refusesCharactersThatCouldHideAnotherField() public {
        string[4] memory bad = ['1","amount":"9', "a\\", "a b", unicode"é"];
        for (uint256 i = 0; i < bad.length; ++i) {
            for (uint256 field = 0; field < 5; ++field) {
                Postern.Quote memory q = quote();
                if (field == 0) q.amountInFormatted = bad[i];
                if (field == 1) q.amountOutFormatted = bad[i];
                if (field == 2) q.swapType = bad[i];
                if (field == 3) q.referral = bad[i];
                if (field == 4) q.deadline = bad[i];
                refuse(signed(q), KEEPER, Postern.BadText.selector);
            }
        }
    }

    function test_refusesTheSameQuoteTwice() public {
        Postern.Quote memory q = signed(quote());
        vm.prank(KEEPER);
        postern.move(q);
        refuse(q, KEEPER, Postern.AlreadyUsed.selector);
    }

    function test_refusesAnOldQuote() public {
        Postern.Quote memory q = signed(quote());
        vm.warp(NOW + 15 minutes + 1);
        refuse(q, KEEPER, Postern.Expired.selector);
        vm.warp(NOW + 15 minutes);
        vm.prank(KEEPER);
        postern.move(q);
    }

    function test_refusesABadPrice() public {
        // 24.99 in, and 3% of it is the most this owner will lose. The least that can come out is 99% of the quote.
        Postern.Quote memory q = quote();
        q.amountOutUsd = "24.48";
        refuse(signed(q), KEEPER, Postern.TooExpensive.selector);
        q.amountOutUsd = "24.49";
        q = signed(q);
        vm.prank(KEEPER);
        postern.move(q);
    }

    function test_stopsAtTheDailyCapUntilTheNextDay() public {
        pull(DEPOSIT, NOW);
        pull(address(1), NOW);
        Postern.Quote memory q = quote();
        q.depositAddress = STRANGER;
        refuse(signed(q), KEEPER, Postern.OverDailyCap.selector); // 75 of 60

        vm.warp(NOW + 1 days);
        pull(address(2), NOW + 1 days);
        require(usdt.balanceOf(ALICE) == 925 ether);
    }

    function test_aStolenNearKeyCannotPassTheDailyCap() public {
        Postern.Quote memory q = quote();
        (q.amountIn, q.minAmountIn) = (1_000 ether, 1_000 ether);
        (q.amountInUsd, q.amountOutUsd) = ("0.01", "0.01");
        refuse(signed(q), KEEPER, Postern.OverDailyCap.selector);
    }

    function test_refusesTheWrongBnb() public {
        Postern.Quote memory q = signed(bnbQuote());
        vm.deal(KEEPER, 1 ether);
        vm.expectRevert(Postern.WrongValue.selector); // only the owner can send BNB
        vm.prank(KEEPER);
        postern.move{value: q.amountIn}(q);
        vm.expectRevert(Postern.WrongValue.selector);
        vm.prank(ALICE);
        postern.move{value: q.amountIn - 1}(q);

        q = signed(quote());
        vm.expectRevert(Postern.WrongValue.selector); // BNB sent along with a token
        vm.prank(ALICE);
        postern.move{value: 1}(q);
    }

    function test_refusesATransferThatFails() public {
        Postern.Quote memory q = quote();
        q.token = address(refusing);
        refuse(signed(q), KEEPER, Postern.TransferFailed.selector);
        q.token = MISSING;
        refuse(signed(q), KEEPER, Postern.TransferFailed.selector);
    }

    function test_refusesAZcashAddressThatIsNotShielded() public {
        string[9] memory bad = [
            "",
            "u1",
            "utest1",
            "utest",
            "ur1abc",
            "tmabc",
            "t1Rv4exT7bqhZqi2j7xz8bUHDMxwosrjADU",
            "t3Vz22vK5z2LcKEdg16Yv4FFneEL1zg9ojd",
            "zs1z7rejlpsa98s2rrrfkwmaxu53e4ue0ulcrw0h4x5g8jl04tak0d3mm47vdtahatqrlkngh9sly"
        ];
        for (uint256 i = 0; i < bad.length; ++i) {
            vm.expectRevert(Postern.NotShielded.selector);
            postern.open(bad[i], KEEPER, 300, 60 ether);
        }
        postern.open("utest1abc", KEEPER, 300, 60 ether);
    }

    function test_refusesACostLimitAboveAll() public {
        vm.expectRevert(Postern.NotAllowed.selector);
        postern.open(SHIELDED, KEEPER, 10_001, 60 ether);
    }

    // Helpers

    function pull(address deposit, uint256 time) private {
        Postern.Quote memory q = quote();
        (q.depositAddress, q.timestamp) = (deposit, date(time, 0));
        q = signed(q);
        vm.prank(KEEPER);
        postern.move(q);
    }

    function refuse(Postern.Quote memory q, address sender, bytes4 reason) private {
        vm.expectRevert(reason);
        vm.prank(sender);
        postern.move(q);
    }

    function quote() private view returns (Postern.Quote memory q) {
        q.owner = ALICE;
        q.token = address(usdt);
        q.depositAddress = DEPOSIT;
        (q.amountIn, q.minAmountIn, q.amountInFormatted, q.amountInUsd) =
        (25 ether, 25 ether, "25.0", "24.990000000000");
        (q.amountOut, q.minAmountOut, q.amountOutFormatted, q.amountOutUsd) =
        (3_600_000, 3_564_000, "0.036", "24.840000000000");
        (q.refundFee, q.withdrawFee) = (0.02 ether, 15_000);
        (q.slippage, q.timeEstimate, q.waitMs) = (100, 150, 3000);
        (q.swapType, q.referral, q.recipient) = ("EXACT_INPUT", "postern", SHIELDED);
        q.deadline = "2026-12-27T11:00:00.000Z";
        q.timeWhenInactive = "2026-12-27T11:00:00.000Z";
        q.timestamp = "2026-12-24T09:30:00.000Z";
    }

    function bnbQuote() private view returns (Postern.Quote memory q) {
        q = quote();
        q.token = address(0);
        (q.amountIn, q.minAmountIn, q.amountInFormatted) = (0.04 ether, 0.04 ether, "0.04");
    }

    function signed(Postern.Quote memory q) private view returns (Postern.Quote memory) {
        return signedWith(q, privateKey);
    }

    function signedWith(Postern.Quote memory q, bytes32 key) private view returns (Postern.Quote memory) {
        (q.r, q.s) = sign(sha256(text(q)), key);
        return q;
    }

    /// The signed text again, written without the contract's own code.
    function text(Postern.Quote memory q) private view returns (bytes memory) {
        string memory a = string.concat(
            '{"amount":"',
            vm.toString(q.amountIn),
            '","amountIn":"',
            vm.toString(q.amountIn),
            '","amountInFormatted":"',
            q.amountInFormatted,
            '","amountInUsd":"',
            q.amountInUsd,
            '","amountOut":"',
            vm.toString(q.amountOut)
        );
        a = string.concat(
            a,
            '","amountOutFormatted":"',
            q.amountOutFormatted,
            '","amountOutUsd":"',
            q.amountOutUsd,
            '","deadline":"',
            q.deadline,
            '","depositAddress":"',
            vm.toString(q.depositAddress),
            '","depositType":"ORIGIN_CHAIN"'
        );
        a = string.concat(
            a,
            ',"destinationAsset":"nep141:zec.omft.near","dry":false,"minAmountIn":"',
            vm.toString(q.minAmountIn),
            '","minAmountOut":"',
            vm.toString(q.minAmountOut),
            '","originAsset":"',
            idOf[q.token],
            '"'
        );
        if (q.waitMs != 0) a = string.concat(a, ',"quoteWaitingTimeMs":', vm.toString(q.waitMs));
        a = string.concat(a, ',"recipient":"', q.recipient, '","recipientType":"DESTINATION_CHAIN"');
        if (bytes(q.referral).length != 0) a = string.concat(a, ',"referral":"', q.referral, '"');
        a = string.concat(
            a,
            ',"refundFee":"',
            vm.toString(q.refundFee),
            '","refundTo":"',
            vm.toString(q.owner),
            '","refundType":"ORIGIN_CHAIN","slippageTolerance":',
            vm.toString(q.slippage),
            ',"swapType":"',
            q.swapType
        );
        a = string.concat(
            a,
            '","timeEstimate":',
            vm.toString(q.timeEstimate),
            ',"timeWhenInactive":"',
            q.timeWhenInactive,
            '","timestamp":"',
            q.timestamp,
            '","withdrawFee":"',
            vm.toString(q.withdrawFee),
            '"}'
        );
        return bytes(a);
    }

    /// Seconds since 1970 to "2026-12-24T09:30:00.000Z", counting whole years and months.
    function date(uint256 time, uint256 millis) private pure returns (string memory) {
        uint256 day = time / 1 days;
        uint256 y = 1970;
        for (; day >= yearLength(y); ++y) {
            day -= yearLength(y);
        }
        uint8[12] memory months = [31, yearLength(y) == 366 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        uint256 m;
        for (; day >= months[m]; ++m) {
            day -= months[m];
        }
        return string.concat(
            string.concat(pad(y, 4), "-", pad(m + 1, 2), "-", pad(day + 1, 2), "T", pad(time / 1 hours % 24, 2), ":"),
            string.concat(pad(time / 1 minutes % 60, 2), ":", pad(time % 60, 2), ".", pad(millis, 3), "Z")
        );
    }

    function yearLength(uint256 y) private pure returns (uint256) {
        return y % 4 == 0 && (y % 100 != 0 || y % 400 == 0) ? 366 : 365;
    }

    function pad(uint256 v, uint256 size) private pure returns (string memory) {
        bytes memory out = new bytes(size);
        for (uint256 i = size; i > 0; v /= 10) {
            out[--i] = bytes1(uint8(48 + v % 10));
        }
        return string(out);
    }
}
