# ZecFuel BNB

**Shielded ZEC to BNB Smart Chain gasless wallet funding and HTLC payment rail.**

Built for the **BNB Privacy Hackathon — Shielded Labs × NoirWallet Track**.

- **Live Demo:** https://nguyenhuuthang1206-byte.github.io/zecfuel-bnb/
- **Repository:** https://github.com/nguyenhuuthang1206-byte/zecfuel-bnb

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

## Real vs. Simulated Scope (Honest Matrix)

| Component | Status | Verification |
|---|---|---|
| `@rhea-finance/zcash-wallet-adapter` (`NoirZcashWalletAdapter`) | **Real SDK** (with Sandbox fallback when extension is absent) | `src/wallet/noirBridge.ts` |
| ZIP-321 URI builder/parser & `BigInt` zatoshi math | **Real** | `tests/zecProtocol.test.mjs` |
| SHA-256 HTLC preimage/hashlock verification | **Real** | `src/core/zecProtocol.js` + `ZecFuelVault.sol` |
| Live BSC Testnet (`chainId 97`) RPC wallet & receipt inspector | **Real** | `eth_blockNumber`, `eth_getBalance`, `eth_getTransactionCount`, `eth_getTransactionReceipt` |
| `contracts/ZecFuelVault.sol` (Solidity `0.8.24`, `nonReentrant`, bounded expiry/memo) | **Compiled & ABI-tested** (`solc 0.8.24`, 0 warnings) | `npm run compile`, `npm run estimate:gas`, `tests/vaultContract.test.mjs` |
| On-chain BSC Testnet (`chainId 97`) deployment & E2E tx | **Script-ready** (awaiting testnet `tBNB` funding) | `npm run deploy:testnet` & `npm run e2e:testnet` |
| Decentralized ZEC solver network | **Simulated / Future milestone** | Documented in [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) |

## Security & Threat Model

See [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) for public vs. shielded data boundaries, preimage mempool front-running mitigation (immutable `ord.recipient` binding), reentrancy protection, and bounded expiry/memo rules.

## License

MIT
