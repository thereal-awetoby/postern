// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {NearSignature} from "../NearSignature.sol";
import {ISanctionsList, Postern} from "../Postern.sol";

/// A dollar anyone can make, for BNB testnet only.
contract TestDollar {
    string public name;
    string public symbol;
    uint8 public constant decimals = 18;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(string memory name_, string memory symbol_) {
        name = name_;
        symbol = symbol_;
    }

    function mint(address to, uint256 value) external {
        require(value <= 100_000 ether, "too many at once");
        totalSupply += value;
        balanceOf[to] += value;
        emit Transfer(address(0), to, value);
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transfer(address to, uint256 value) external returns (bool) {
        _transfer(msg.sender, to, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed != type(uint256).max) allowance[from][msg.sender] = allowed - value;
        _transfer(from, to, value);
        return true;
    }

    function _transfer(address from, address to, uint256 value) private {
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
    }
}

/// Stands in for Chainalysis's list, which is not on BNB testnet. One address is on it, to try.
contract TestSanctions is ISanctionsList {
    address public constant FLAGGED = 0x000000000000000000000000000000000000dEaD;

    function isSanctioned(address account) external pure returns (bool) {
        return account == FLAGGED;
    }
}

/// Everything Postern needs on BNB testnet, deployed in one transaction.
///
/// NEAR Intents has no test network, so there are two doors. `postern` takes quotes from our test
/// desk and moves test dollars. `live` has the settings of BNB Chain itself, so anyone can take a
/// quote from NEAR's live service and see that the contract accepts it. That one gets as far as the
/// transfer and stops there, because the real dollars are not on this network.
contract TestNetwork {
    /// ed25519:reYaWhvwu8Jzo3WUM3zhn6VrhuMEF4eADL17qtRVifc, from NEAR's own SDK
    bytes32 private constant NEAR_KEY = 0x0cb7e949e3871ecf284a50b8e774ab29b3f7b2363e398cef1df2e94457b7e943;

    Postern public immutable postern;
    Postern public immutable live;
    TestDollar public immutable usdt;
    TestDollar public immutable usdc;
    /// where to start reading events
    uint256 public immutable since;
    /// The block a payer paid in, by what it paid for. The test desk keeps no list of its own, so
    /// this is how it knows after a restart, and why it can not pay anyone twice.
    mapping(address payer => mapping(bytes32 what => uint256)) public paidIn;

    constructor(bytes32 deskKey) {
        since = block.number;
        usdt = new TestDollar("Test USDT", "tUSDT");
        usdc = new TestDollar("Test USDC", "tUSDC");
        ISanctionsList list = new TestSanctions();

        address[] memory tokens = new address[](3);
        string[] memory ids = new string[](3);
        (tokens[0], ids[0]) = (address(usdt), "testnet:usdt");
        (tokens[1], ids[1]) = (address(usdc), "testnet:usdc");
        (tokens[2], ids[2]) = (address(0), "testnet:bnb");
        postern = new Postern(new NearSignature(deskKey), list, tokens, ids);

        // NEAR's names for these come from 1click.chaindefuser.com/v0/tokens
        (tokens[0], ids[0]) =
        (0x55d398326f99059fF775485246999027B3197955, "nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near");
        (tokens[1], ids[1]) =
        (0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d, "nep141:bnb-0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d.omdep.near");
        (tokens[2], ids[2]) = (address(0), "nep141:bnb.omdep.near");
        live = new Postern(new NearSignature(NEAR_KEY), list, tokens, ids);
    }

    /// Pays from the caller's own dollars, once for each thing there is to pay for.
    function pay(TestDollar dollar, address to, uint256 value, bytes32 what) external {
        require(paidIn[msg.sender][what] == 0, "paid before");
        paidIn[msg.sender][what] = block.number;
        dollar.transferFrom(msg.sender, to, value);
    }
}
