// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title StealthRouteVault
/// @notice Non-custodial EIP-5564 stealth announcement registry and commitment split vault
///         for breaking amount/timing correlation on BNB Chain (3-second block finality).
contract StealthRouteVault {
    uint256 public constant SCHEME_SECP256K1_VIEW_TAG = 1;

    struct CommitmentRecord {
        uint256 amount;
        uint64 depositedAtBlock;
        bool exists;
        bool spent;
    }

    uint256 private _locked = 1;

    mapping(address => bytes) private _stealthMetaAddresses;
    mapping(bytes32 => CommitmentRecord) private _commitments;

    event StealthMetaAddressRegistered(address indexed registrant, uint256 indexed schemeId, bytes stealthMetaAddress);

    /// @notice EIP-5564 compatible Announcement event emitted on shielded deposit/split.
    event Announcement(
        uint256 indexed schemeId,
        address indexed stealthTarget,
        address indexed caller,
        bytes ephemeralPubKey,
        bytes metadata
    );

    event ShieldedDeposited(bytes32 indexed commitment, uint256 amount, uint64 blockNumber);
    event ShieldedClaimed(
        bytes32 indexed commitment,
        address indexed stealthRecipient,
        address indexed relayer,
        uint256 netAmount,
        uint256 relayerFee
    );

    error ZeroDeposit();
    error InvalidMetaAddressLength();
    error CommitmentAlreadyExists();
    error CommitmentNotFound();
    error CommitmentAlreadySpent();
    error InvalidCommitmentPreimage();
    error ZeroRecipient();
    error InvalidFee();
    error ArrayLengthMismatch();
    error EmptyBatch();
    error BatchValueMismatch();
    error TransferFailed();
    error ReentrancyBlocked();

    modifier nonReentrant() {
        if (_locked != 1) revert ReentrancyBlocked();
        _locked = 2;
        _;
        _locked = 1;
    }

    /// @notice Publish a 66-byte (compressed spending + viewing secp256k1 pubkeys) EIP-5564 stealth meta-address.
    function registerStealthMetaAddress(bytes calldata stealthMetaAddress) external {
        if (stealthMetaAddress.length != 66) revert InvalidMetaAddressLength();
        _stealthMetaAddresses[msg.sender] = stealthMetaAddress;
        emit StealthMetaAddressRegistered(msg.sender, SCHEME_SECP256K1_VIEW_TAG, stealthMetaAddress);
    }

    function getStealthMetaAddress(address account) external view returns (bytes memory) {
        return _stealthMetaAddresses[account];
    }

    function getCommitment(bytes32 commitment) external view returns (CommitmentRecord memory) {
        return _commitments[commitment];
    }

    /// @notice Derive commitment hash bound to recipient, secret salt, amount, and chainId.
    function computeCommitment(
        address stealthRecipient,
        bytes32 secretSalt,
        uint256 amount,
        uint256 chainId
    ) public pure returns (bytes32) {
        return keccak256(abi.encodePacked(stealthRecipient, secretSalt, amount, chainId));
    }

    /// @notice Deposit BNB into a single verifiable commitment and broadcast EIP-5564 announcement.
    function depositShielded(
        bytes32 commitment,
        address stealthAnnouncementTarget,
        bytes calldata ephemeralPubKey,
        bytes calldata metadata
    ) external payable nonReentrant {
        if (msg.value == 0) revert ZeroDeposit();
        if (stealthAnnouncementTarget == address(0)) revert ZeroRecipient();
        if (_commitments[commitment].exists) revert CommitmentAlreadyExists();

        _commitments[commitment] = CommitmentRecord({
            amount: msg.value,
            depositedAtBlock: uint64(block.number),
            exists: true,
            spent: false
        });

        emit ShieldedDeposited(commitment, msg.value, uint64(block.number));
        emit Announcement(
            SCHEME_SECP256K1_VIEW_TAG,
            stealthAnnouncementTarget,
            msg.sender,
            ephemeralPubKey,
            metadata
        );
    }

    /// @notice Atomically split a single funding tx into standardized denomination commitments to break amount heuristics.
    function batchShieldedSplit(
        bytes32[] calldata commitments,
        uint256[] calldata amounts,
        address[] calldata stealthTargets,
        bytes[] calldata ephemeralPubKeys,
        bytes[] calldata metadatas
    ) external payable nonReentrant {
        uint256 len = commitments.length;
        if (len == 0) revert EmptyBatch();
        if (
            amounts.length != len ||
            stealthTargets.length != len ||
            ephemeralPubKeys.length != len ||
            metadatas.length != len
        ) revert ArrayLengthMismatch();

        uint256 total = 0;
        for (uint256 i = 0; i < len; i++) {
            uint256 amt = amounts[i];
            if (amt == 0) revert ZeroDeposit();
            if (stealthTargets[i] == address(0)) revert ZeroRecipient();
            bytes32 c = commitments[i];
            if (_commitments[c].exists) revert CommitmentAlreadyExists();

            _commitments[c] = CommitmentRecord({
                amount: amt,
                depositedAtBlock: uint64(block.number),
                exists: true,
                spent: false
            });

            total += amt;

            emit ShieldedDeposited(c, amt, uint64(block.number));
            emit Announcement(
                SCHEME_SECP256K1_VIEW_TAG,
                stealthTargets[i],
                msg.sender,
                ephemeralPubKeys[i],
                metadatas[i]
            );
        }

        if (total != msg.value) revert BatchValueMismatch();
    }

    /// @notice Reveal commitment preimage to settle funds into an unlinked EIP-5564 stealth address (relayer supported).
    function claimToStealth(
        bytes32 commitment,
        address payable stealthRecipient,
        bytes32 secretSalt,
        address payable relayer,
        uint256 relayerFee
    ) external nonReentrant {
        if (stealthRecipient == address(0)) revert ZeroRecipient();

        CommitmentRecord storage rec = _commitments[commitment];
        if (!rec.exists) revert CommitmentNotFound();
        if (rec.spent) revert CommitmentAlreadySpent();

        uint256 amt = rec.amount;
        if (relayerFee > amt) revert InvalidFee();
        if (relayerFee > 0 && relayer == address(0)) revert InvalidFee();

        bytes32 expected = computeCommitment(stealthRecipient, secretSalt, amt, block.chainid);
        if (expected != commitment) revert InvalidCommitmentPreimage();

        // Mark spent before external transfers (CEI + nonReentrant)
        rec.spent = true;

        uint256 netAmount = amt - relayerFee;
        if (relayerFee > 0) {
            (bool okFee, ) = relayer.call{value: relayerFee}("");
            if (!okFee) revert TransferFailed();
        }
        if (netAmount > 0) {
            (bool okRecip, ) = stealthRecipient.call{value: netAmount}("");
            if (!okRecip) revert TransferFailed();
        }

        emit ShieldedClaimed(commitment, stealthRecipient, relayer, netAmount, relayerFee);
    }
}
