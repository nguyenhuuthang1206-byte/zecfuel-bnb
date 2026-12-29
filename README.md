# ZecFuel BNB

**Shielded ZEC to BNB Smart Chain gasless wallet funding and HTLC payment rail.**

Built for the **BNB Privacy Hackathon — Shielded Labs × NoirWallet Track**.

- **Live Demo:** https://nguyenhuuthang1206-byte.github.io/zecfuel-bnb/
- **Demo Video (1080p, narrated walkthrough):** [`docs/demo-1080p.mp4`](docs/demo-1080p.mp4) (81s, 1080p live UI + BSC Testnet RPC walkthrough with local Kokoro TTS narration) · YouTube mirror: https://youtu.be/JIuQs0Q5vbk
- **HackQuest Submission:** https://www.hackquest.io/projects/ZecFuel-BNB
- **Repository:** https://github.com/nguyenhuuthang1206-byte/zecfuel-bnb
- **Live Contract (BSC Testnet, Chain ID 97):** [`0x406E5Dc2D39261e040B443D8677C90c99fDB991C`](https://testnet.bscscan.com/address/0x406E5Dc2D39261e040B443D8677C90c99fDB991C#code) (Sourcify `exact_match` + BscScan verified)

## The Problem

Creating a fresh BNB Smart Chain address does not give you privacy if you fund its first gas transaction from a centralized exchange or your primary wallet. That single gas transfer permanently links the new address to your identity graph.

ZecFuel BNB lets users fund a brand-new, zero-nonce BNB Smart Chain wallet (or settle a merchant invoice or contributor payout) using **shielded ZEC** through **NoirWallet** (`@rhea-finance/zcash-wallet-adapter`) and a **SHA-256 Hash Time-Locked Escrow (`ZecFuelVault.sol`)** on BNB Smart Chain.

## How the End-to-End Flow Works

1. **Connect Shielded ZEC (`@rhea-finance/zcash-wallet-adapter`)**:
   - Integrates `NoirZcashWalletAdapter` (`window.noirwallet.zcash`).
   - Retains both `shielded` and `transparent` addresses while enforcing the shielded unified/sapling address as primary.
   - Keeps all ZEC quantities as exact decimal strings / `BigInt` zatoshis to prevent floating-point drift, and dispatches payments through `zcash_sendTransaction`.
   - Includes a Testnet Sandbox Verifier and ZIP-321 QR fallback so reviewers without the browser extension installed can inspect and verify every step.
2. **Inspect Target BNB Wallet on Live BSC Testnet RPC**:
   - Queries `eth_blockNumber`, `eth_getBalance`, and `eth_getTransactionCount` directly against public BNB Smart Chain Testnet RPC (`chainId 97`).
   - Flags whether the destination address is a true `0-nonce, 0-balance` fresh wallet before funding.
3. **Lock SHA-256 HTLC & Generate ZIP-321 Payment Invoice**:
   - Generates a cryptographically random 32-byte preimage and its SHA-256 hashlock (`sha256(abi.encodePacked(preimage))`, matching Solidity's `sha256` precompile in `contracts/ZecFuelVault.sol`).
   - Encodes the order reference and hashlock prefix into a standard **ZIP-321** Zcash URI (`zcash:<shielded_addr>?amount=<decimal>&memo=<base64url>`) rendered as a scannable QR code.
4. **Verify Preimage & On-Chain Settlement**:
   - Verifies the SHA-256 preimage match locally and exports a structured JSON settlement artifact ready for `ZecFuelVault.claimOrder(orderId, preimage, zecShieldedTxRef)`.
   - Provides a live BSC Testnet transaction receipt verifier (`eth_getTransactionReceipt`) linking straight to `testnet.bscscan.com`.

## Repository Layout

```text
contracts/
  ZecFuelVault.sol        # Solidity 0.8.24 SHA-256 HTLC escrow & gas-funding vault
src/
  core/zecProtocol.js     # Pure ZEC address validator, BigInt zatoshis, ZIP-321, SHA-256 HTLC, BSC RPC
  core/zecProtocol.d.ts   # TypeScript declarations for the protocol engine
  wallet/noirBridge.ts    # @rhea-finance/zcash-wallet-adapter integration + sandbox fallback
  App.tsx                 # Interactive 4-step workflow UI
  styles.css              # High-contrast neutral styling (responsive 1440px / 390px)
tests/
  zecProtocol.test.mjs    # Automated unit + live BSC Testnet RPC verification suite
```

## Quick Start

```bash
npm install
npm test
npm run dev
```

Build production static bundle:

```bash
npm run build
```

## Live BSC Testnet Deployment & On-Chain E2E Proof (Chain ID 97)

Full public deployment manifest: [`deployments/bsc-testnet.json`](deployments/bsc-testnet.json).

| Artifact | On-Chain Reference | Explorer / Verification |
|---|---|---|
| `ZecFuelVault.sol` (`solc 0.8.24`, `paris`, optimizer 200) | `0x406E5Dc2D39261e040B443D8677C90c99fDB991C` | [BscScan Contract](https://testnet.bscscan.com/address/0x406E5Dc2D39261e040B443D8677C90c99fDB991C#code) · [Sourcify exact_match](https://repo.sourcify.dev/97/0x406E5Dc2D39261e040B443D8677C90c99fDB991C) |
| Deployment Tx (Block `149798139`, Gas `1,022,612`) | `0x692e5a1222a2dc405963dc8d69683415df120cf9b5e0a29d7d17c8f6fca3ec52` | [BscScan Deploy Tx](https://testnet.bscscan.com/tx/0x692e5a1222a2dc405963dc8d69683415df120cf9b5e0a29d7d17c8f6fca3ec52) |
| E2E `createFundingOrder` (`0.001 tBNB` → fresh burner `0x1622...c23`) | `0x484774bb5858c5cfb1c8e0100652834442da08911860c789d7e2434cb40b275c` | [BscScan Create Tx](https://testnet.bscscan.com/tx/0x484774bb5858c5cfb1c8e0100652834442da08911860c789d7e2434cb40b275c) |
| E2E `claimOrder` (SHA-256 preimage settled, Block `149798202`) | `0xc3bb08c8203af16297ec8a7abf688b6d2221949c54f2089a53ed3568615489d6` | [BscScan Claim Tx](https://testnet.bscscan.com/tx/0xc3bb08c8203af16297ec8a7abf688b6d2221949c54f2089a53ed3568615489d6) |
| Negative Checks (`npm run e2e:testnet`) | `rejectedWrongPreimage: true`, `rejectedEarlyRefund: true` | Verified via `staticCall` against deployed vault |

## Real vs. Simulated Scope (Honest Matrix)

| Component | Status | Verification |
|---|---|---|
| `@rhea-finance/zcash-wallet-adapter` (`NoirZcashWalletAdapter`) | **Real SDK** (with Sandbox fallback when extension is absent) | `src/wallet/noirBridge.ts` |
| ZIP-321 URI builder/parser & `BigInt` zatoshi math | **Real** | `tests/zecProtocol.test.mjs` |
| SHA-256 HTLC preimage/hashlock verification | **Real** | `src/core/zecProtocol.js` + `ZecFuelVault.sol` |
| Live BSC Testnet (`chainId 97`) RPC wallet & receipt inspector | **Real** | `eth_blockNumber`, `eth_getBalance`, `eth_getTransactionCount`, `eth_getTransactionReceipt` |
| `contracts/ZecFuelVault.sol` (Solidity `0.8.24`, `nonReentrant`, bounded expiry/memo) | **Real (Deployed & Source-Verified)** | [BscScan Contract](https://testnet.bscscan.com/address/0x406E5Dc2D39261e040B443D8677C90c99fDB991C#code) · `8/8` tests pass |
| On-chain BSC Testnet (`chainId 97`) E2E (`createFundingOrder` → negative checks → `claimOrder`) | **Real (Executed on BSC Testnet 97)** | [Create Tx](https://testnet.bscscan.com/tx/0x484774bb5858c5cfb1c8e0100652834442da08911860c789d7e2434cb40b275c) · [Claim Tx](https://testnet.bscscan.com/tx/0xc3bb08c8203af16297ec8a7abf688b6d2221949c54f2089a53ed3568615489d6) |
| Decentralized ZEC solver network | **Simulated / Future milestone** | Documented in [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) |

## Security & Threat Model

See [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) for public vs. shielded data boundaries, preimage mempool front-running mitigation (immutable `ord.recipient` binding), reentrancy protection, and bounded expiry/memo rules.

## License

MIT
