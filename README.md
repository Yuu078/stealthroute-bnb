# StealthRoute BNB — Confidential ZEC-to-BSC Intents & EIP-5564 Stealth Vault

**Live Application:** https://stealthroute-bnb.pages.dev/  
**Hackathon Tracks:** BNB Chain Privacy Hackathon — **NEAR Intents (*Confidential Intents*)** & **Shielded Labs × NoirWallet (*Bringing ZEC to BNB Chain*)**

BNB Smart Chain finalizes blocks every ~3 seconds, which makes exact-amount cross-chain swaps and reused deposit addresses trivial to cluster on BscScan. **StealthRoute BNB** solves this by combining live **NEAR Intents 1Click solver liquidity** (`ZEC ↔ BNB / USDT / USDC`) with **client-side EIP-5564 secp256k1 stealth key derivation**, a deterministic **3s-block timing & amount correlation guard**, and a Foundry-verified **`StealthRouteVault.sol`** commitment split contract.

## Architecture

```mermaid
flowchart LR
    U["User / Browser Sandbox"] -->|"1. Generate secp256k1 Meta-Address"| SC["EIP-5564 Client Crypto<br/>S = r * P_view, View Tag v"]
    SC -->|"One-Time Stealth Address"| NI["NEAR Intents 1Click API<br/>POST /v0/quote (ZEC <-> BSC)"]
    NI -->|"Unlinked Stealth Settlement"| PG["3s-Block Correlation Guard<br/>Denomination Split + Block Stagger"]
    PG -->|"ABI Calldata / EIP-1193"| VAULT["StealthRouteVault.sol (BSC)<br/>commitments + EIP-5564 Announcement"]
    BSC["BSC Mainnet (56) / Testnet (97) JSON-RPC"] --> VAULT
```

## Components

### 1. Foundry Smart Contracts (`contracts/`)
- **`contracts/src/StealthRouteVault.sol`:** Non-custodial commitment registry & EIP-5564 announcement hub:
  - `registerStealthMetaAddress(bytes)` stores a 66-byte compressed `(spendingPubKey || viewingPubKey)` meta-address.
  - `depositShielded(commitment, stealthTarget, ephemeralPubKey, metadata)` binds deposits to `keccak256(abi.encodePacked(stealthRecipient, secretSalt, amount, block.chainid))` and emits `Announcement`.
  - `batchShieldedSplit(...)` atomically splits a single deposit into standardized denominations (`sum(amounts) == msg.value`) to break exact-amount clustering.
  - `claimToStealth(...)` enforces Checks-Effects-Interactions, `nonReentrant` locking, relayer fee caps, and single-use nullifier state before settling to the unlinked stealth recipient.
- **Verified with `forge test -vv`:** 7 tests passing (unit, revert, reentrancy attacker simulation, cross-chain replay revert, atomic batch mismatch revert, and 256-run fuzz testing).

### Verified BSC Testnet (Chain ID 97) Deployment & Full-Lifecycle Transactions

| Step | Contract / Tx Hash | BscScan Testnet Proof |
| :--- | :--- | :--- |
| **Contract Address** | `0xDD091622f25bB19226a81A077747fde7Fe4Fd82e` | https://testnet.bscscan.com/address/0xDD091622f25bB19226a81A077747fde7Fe4Fd82e |
| **Deploy (`StealthRouteVault.sol`)** | `0xd099a8762a88e5ec6eac6cb172daf463c492b633ee929470f988aac514de1fa4` | https://testnet.bscscan.com/tx/0xd099a8762a88e5ec6eac6cb172daf463c492b633ee929470f988aac514de1fa4 |
| **Tx #1 (`registerStealthMetaAddress`)** | `0xc491c3503f624af7ba16d207977193a0ec7def728d825d9907cd332ecf3009ee` | https://testnet.bscscan.com/tx/0xc491c3503f624af7ba16d207977193a0ec7def728d825d9907cd332ecf3009ee |
| **Tx #2 (`depositShielded`, `0.0002 tBNB`)** | `0xe549f85617f8a13ffc9da1fb909f3dc65e01a1f7196d2558b6ff7cd112150c47` | https://testnet.bscscan.com/tx/0xe549f85617f8a13ffc9da1fb909f3dc65e01a1f7196d2558b6ff7cd112150c47 |
| **Tx #3 (`claimToStealth`, `0.0002 tBNB`)** | `0xf9c86dcfe0451ac673b419e0f8d6582449413d8fb845f45c3400ca66863c2de42` | https://testnet.bscscan.com/tx/0xf9c86dcfe0451ac673b419e0f8d6582449413d8fb845f45c3400ca66863c2de42 |
| **Tx #4 (`depositShielded`, `0.0001 tBNB` Active TVL)** | `0xb0c4a086d433c98167a5eab74f43b2151ea0c198ef9ea1142d5ff74314021bfe` | https://testnet.bscscan.com/tx/0xb0c4a086d433c98167a5eab74f43b2151ea0c198ef9ea1142d5ff74314021bfe |

### 2. Web Workbench (`web/`)
- **Client-Side EIP-5564 Secp256k1 Cryptography (`web/src/lib/stealthCrypto.ts`):** Uses `@noble/curves` and `@noble/hashes` for browser key generation, ECDH stealth address derivation, O(1) view-tag verification & receiver key recovery, vault commitment computation matching Solidity `abi.encodePacked`, and downloadable Shielded Note JSON backups.
- **Live NEAR Intents 1Click Client (`web/src/lib/nearIntentsApi.ts`):** Queries `https://1click.chaindefuser.com/v0/tokens` and `POST /v0/quote` for live `ZEC (nep141:zec.omft.near) ↔ BSC (BNB, USDT, USDC)` pricing and `depositAddress` allocation, with verified baseline snapshot fallback (`web/src/data/verifiedSnapshot.ts`).
- **3s-Block Timing & Amount Correlation Lab (`web/src/lib/privacyGuard.ts`):** Models clustering exposure on 3-second BSC blocks and plans staggered tranche deposits.
- **EIP-1193 Execution & Sandbox Console (`web/src/lib/bscRpc.ts`, `VaultContractConsole.tsx`):** Connects to live BSC Mainnet (`56`) / Testnet (`97`) JSON-RPC, encodes ABI calldata for `StealthRouteVault.sol`, supports MetaMask/Rabby/Trust Wallet signing, and operates in Sandbox Inspector mode with zero login required.

## Reproduce & Verify Locally

### Smart Contracts (Foundry)
```bash
cd contracts
forge test -vv
# Optional live deploy to BSC Testnet (Chain ID 97):
forge script script/Deploy.s.sol --rpc-url https://data-seed-prebsc-1-s1.bnbchain.org:8545 --broadcast
```

### Web App & Crypto Unit Tests
```bash
cd web
npm install
npm run test       # 4/4 Node tests covering EIP-5564 ECDH round-trip, commitments, & ABI calldata
npm run typecheck  # Strict TypeScript check
npm run build      # Static production bundle in web/dist/
```

## License

[MIT](./LICENSE)
