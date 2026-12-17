// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {StealthRouteVault} from "../src/StealthRouteVault.sol";

interface Vm {
    function addr(uint256 privateKey) external returns (address);
    function prank(address caller) external;
    function deal(address account, uint256 newBalance) external;
    function expectRevert(bytes4 selector) external;
    function chainId(uint256 newChainId) external;
}

contract ReentrantClaimer {
    StealthRouteVault private immutable _vault;
    bytes32 private _commitment;
    bytes32 private _salt;

    constructor(StealthRouteVault vault) {
        _vault = vault;
    }

    function configure(bytes32 commitment, bytes32 salt) external {
        _commitment = commitment;
        _salt = salt;
    }

    receive() external payable {
        // Attempt second claim during receive callback
        _vault.claimToStealth(_commitment, payable(address(this)), _salt, payable(address(0)), 0);
    }
}

contract StealthRouteVaultTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    StealthRouteVault private vault;
    address private alice = address(0xA11CE);
    address payable private stealth1 = payable(address(0x57EA171));
    address payable private stealth2 = payable(address(0x57EA172));
    address payable private relayer = payable(address(0x9E1A7));

    function setUp() public {
        vault = new StealthRouteVault();
        vm.deal(alice, 100 ether);
    }

    function test_RegisterStealthMetaAddress() public {
        bytes memory validMeta = new bytes(66);
        validMeta[0] = 0x02;
        validMeta[33] = 0x03;

        vm.prank(alice);
        vault.registerStealthMetaAddress(validMeta);
        assert(vault.getStealthMetaAddress(alice).length == 66);

        bytes memory shortMeta = new bytes(32);
        vm.expectRevert(StealthRouteVault.InvalidMetaAddressLength.selector);
        vault.registerStealthMetaAddress(shortMeta);
    }

    function test_DepositAndRelayedClaim() public {
        uint256 amount = 1 ether;
        uint256 fee = 0.02 ether;
        bytes32 salt = keccak256("secret-salt-1");
        bytes32 commitment = vault.computeCommitment(stealth1, salt, amount, block.chainid);

        bytes memory ephPub = new bytes(33);
        ephPub[0] = 0x02;

        vm.prank(alice);
        vault.depositShielded{value: amount}(commitment, stealth1, ephPub, hex"ab");

        StealthRouteVault.CommitmentRecord memory rec = vault.getCommitment(commitment);
        assert(rec.exists && !rec.spent && rec.amount == amount);

        uint256 balBeforeRelayer = relayer.balance;
        vault.claimToStealth(commitment, stealth1, salt, relayer, fee);

        assert(stealth1.balance == amount - fee);
        assert(relayer.balance == balBeforeRelayer + fee);
        assert(vault.getCommitment(commitment).spent);
    }

    function test_RevertOnDoubleSpendOrWrongPreimage() public {
        uint256 amount = 0.5 ether;
        bytes32 salt = keccak256("salt-once");
        bytes32 commitment = vault.computeCommitment(stealth1, salt, amount, block.chainid);

        vm.prank(alice);
        vault.depositShielded{value: amount}(commitment, stealth1, hex"02", hex"11");

        // Wrong salt reverts
        vm.expectRevert(StealthRouteVault.InvalidCommitmentPreimage.selector);
        vault.claimToStealth(commitment, stealth1, keccak256("wrong"), payable(address(0)), 0);

        // Wrong recipient reverts
        vm.expectRevert(StealthRouteVault.InvalidCommitmentPreimage.selector);
        vault.claimToStealth(commitment, stealth2, salt, payable(address(0)), 0);

        // Valid claim succeeds
        vault.claimToStealth(commitment, stealth1, salt, payable(address(0)), 0);

        // Second claim reverts
        vm.expectRevert(StealthRouteVault.CommitmentAlreadySpent.selector);
        vault.claimToStealth(commitment, stealth1, salt, payable(address(0)), 0);
    }

    function test_RevertAcrossDifferentChainId() public {
        uint256 amount = 0.4 ether;
        bytes32 salt = keccak256("bsc-chain-bound");
        bytes32 wrongChainCommitment = vault.computeCommitment(stealth1, salt, amount, 97);

        // Deposited on current chainId (e.g. 31337 in Foundry) using chainId=97 commitment cannot claim here
        vm.prank(alice);
        vault.depositShielded{value: amount}(wrongChainCommitment, stealth1, hex"02", hex"22");

        vm.expectRevert(StealthRouteVault.InvalidCommitmentPreimage.selector);
        vault.claimToStealth(wrongChainCommitment, stealth1, salt, payable(address(0)), 0);
    }

    function test_BatchShieldedSplitAtomicAndValueMismatch() public {
        bytes32[] memory commitments = new bytes32[](2);
        uint256[] memory amounts = new uint256[](2);
        address[] memory targets = new address[](2);
        bytes[] memory ephs = new bytes[](2);
        bytes[] memory metas = new bytes[](2);

        bytes32 s1 = keccak256("s1");
        bytes32 s2 = keccak256("s2");
        amounts[0] = 0.25 ether;
        amounts[1] = 0.75 ether;
        targets[0] = stealth1;
        targets[1] = stealth2;
        commitments[0] = vault.computeCommitment(stealth1, s1, amounts[0], block.chainid);
        commitments[1] = vault.computeCommitment(stealth2, s2, amounts[1], block.chainid);
        ephs[0] = hex"02";
        ephs[1] = hex"03";
        metas[0] = hex"aa";
        metas[1] = hex"bb";

        // Value mismatch reverts
        vm.prank(alice);
        vm.expectRevert(StealthRouteVault.BatchValueMismatch.selector);
        vault.batchShieldedSplit{value: 0.9 ether}(commitments, amounts, targets, ephs, metas);

        // Exact value succeeds and both commitments claim independently
        vm.prank(alice);
        vault.batchShieldedSplit{value: 1 ether}(commitments, amounts, targets, ephs, metas);

        vault.claimToStealth(commitments[0], stealth1, s1, payable(address(0)), 0);
        vault.claimToStealth(commitments[1], stealth2, s2, payable(address(0)), 0);
        assert(stealth1.balance == 0.25 ether);
        assert(stealth2.balance == 0.75 ether);
    }

    function test_ReentrancyBlocked() public {
        ReentrantClaimer attacker = new ReentrantClaimer(vault);
        uint256 amount = 1 ether;
        bytes32 salt = keccak256("reenter");
        bytes32 commitment = vault.computeCommitment(payable(address(attacker)), salt, amount, block.chainid);
        attacker.configure(commitment, salt);

        vm.prank(alice);
        vault.depositShielded{value: amount}(commitment, address(attacker), hex"02", hex"ff");

        // Attacker receive() re-enters claimToStealth -> blocked -> TransferFailed bubbles cleanly
        vm.expectRevert(StealthRouteVault.TransferFailed.selector);
        vault.claimToStealth(commitment, payable(address(attacker)), salt, payable(address(0)), 0);
    }

    function testFuzz_DepositAndClaim(uint96 rawAmt, bytes32 salt) public {
        uint256 amount = rawAmt;
        if (amount == 0) amount = 1 wei;
        vm.deal(alice, amount);

        bytes32 commitment = vault.computeCommitment(stealth1, salt, amount, block.chainid);
        vm.prank(alice);
        vault.depositShielded{value: amount}(commitment, stealth1, hex"02", hex"01");

        uint256 before = stealth1.balance;
        vault.claimToStealth(commitment, stealth1, salt, payable(address(0)), 0);
        assert(stealth1.balance == before + amount);
    }
}
