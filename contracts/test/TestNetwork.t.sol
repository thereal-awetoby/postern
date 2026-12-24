// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Postern} from "../src/Postern.sol";
import {TestDollar, TestNetwork} from "../src/testnet/TestNetwork.sol";
import {Signing} from "./Postern.t.sol";

contract TestNetworkTest is Signing {
    address private constant ALICE = address(0xA11CE);
    address private constant STRANGER = address(0xBAD);
    address private constant DEPOSIT = 0x52908400098527886E0F7030069857D2E4169EE7;

    TestNetwork private network;
    bytes32 private privateKey;

    function setUp() public {
        vm.warp(1_798_104_600); // 2026-12-24 09:30 UTC
        bytes32 publicKey;
        (publicKey, privateKey) = vm.createEd25519Key("desk");
        network = new TestNetwork(publicKey);
    }

    function test_testDollarsGoToTheAddressTheDeskSigned() public {
        TestDollar usdc = network.usdc();
        Postern postern = network.postern();
        Postern.Quote memory q = signed(ALICE, address(usdc));
        vm.startPrank(ALICE);
        usdc.mint(ALICE, 100 ether);
        usdc.approve(address(postern), 60 ether);
        postern.open("utest1madeupforthistest", address(0), 300, 60 ether);
        vm.stopPrank();

        vm.prank(STRANGER);
        postern.move(q);
        require(usdc.balanceOf(DEPOSIT) == 25 ether);
        require(usdc.balanceOf(ALICE) == 75 ether);
        require(usdc.allowance(ALICE, address(postern)) == 35 ether);
    }

    function test_oneAddressIsFlaggedToTry() public {
        Postern postern = network.postern();
        Postern.Quote memory q = signed(0x000000000000000000000000000000000000dEaD, address(network.usdt()));
        vm.prank(q.owner);
        postern.open("utest1madeupforthistest", address(0), 300, 60 ether);
        vm.expectRevert(Postern.Flagged.selector);
        postern.move(q);
    }

    function test_theLiveDoorHasTheSettingsOfBnbChain() public view {
        Postern live = network.live();
        require(live.near().KEY() == 0x0cb7e949e3871ecf284a50b8e774ab29b3f7b2363e398cef1df2e94457b7e943);
        address[2] memory dollars =
            [0x55d398326f99059fF775485246999027B3197955, 0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d];
        for (uint256 i = 0; i < 2; ++i) {
            string memory name = string.concat("nep141:bnb-", lower(dollars[i]), ".omdep.near");
            require(keccak256(bytes(live.assetId(dollars[i]))) == keccak256(bytes(name)));
        }
        require(keccak256(bytes(live.assetId(address(0)))) == keccak256("nep141:bnb.omdep.near"));
        require(bytes(live.assetId(address(network.usdt()))).length == 0);
    }

    function test_aPayerPaysForAThingOnce() public {
        TestDollar usdt = network.usdt();
        for (uint160 i = 0; i < 2; ++i) {
            vm.startPrank(address(uint160(ALICE) + i));
            usdt.mint(address(uint160(ALICE) + i), 50 ether);
            usdt.approve(address(network), type(uint256).max);
            vm.stopPrank();
        }
        vm.roll(900);
        // Someone who saw the mark first can only use it up for themselves.
        vm.prank(address(uint160(ALICE) + 1));
        network.pay(usdt, STRANGER, 1 ether, "a quote");
        vm.startPrank(ALICE);
        network.pay(usdt, STRANGER, 20 ether, "a quote");
        vm.expectRevert(bytes("paid before"));
        network.pay(usdt, STRANGER, 20 ether, "a quote");
        network.pay(usdt, STRANGER, 20 ether, "another quote");
        vm.stopPrank();
        require(usdt.balanceOf(STRANGER) == 41 ether);
        require(network.paidIn(ALICE, "a quote") == 900 && network.paidIn(STRANGER, "a quote") == 0);
    }

    function lower(address a) private pure returns (string memory) {
        bytes memory out = bytes(vm.toString(a));
        for (uint256 i = 2; i < 42; ++i) {
            if (out[i] < "a" && out[i] > "9") out[i] = bytes1(uint8(out[i]) + 32);
        }
        return string(out);
    }

    function signed(address owner, address token) private view returns (Postern.Quote memory q) {
        (q.owner, q.token, q.depositAddress) = (owner, token, DEPOSIT);
        (q.amountIn, q.minAmountIn, q.amountInFormatted, q.amountInUsd) = (25 ether, 25 ether, "25.0", "25.00");
        (q.amountOut, q.minAmountOut, q.amountOutFormatted, q.amountOutUsd) = (3_600_000, 3_564_000, "0.036", "24.84");
        (q.slippage, q.timeEstimate) = (100, 90);
        (q.swapType, q.recipient) = ("EXACT_INPUT", "utest1madeupforthistest");
        q.deadline = "2026-12-27T09:30:00.000Z";
        q.timeWhenInactive = "2026-12-27T09:30:00.000Z";
        q.timestamp = "2026-12-24T09:30:00.000Z";
        (q.r, q.s) = sign(sha256(network.postern().quoteText(q)), privateKey);
    }
}
