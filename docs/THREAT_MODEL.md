# ZecFuel BNB — Threat Model & Trust Boundaries

## 1. What Is Public vs. What Stays Shielded

| Data Item | Zcash Side (NoirWallet / ZIP-321) | BNB Smart Chain Side (`ZecFuelVault.sol`) |
|---|---|---|
| Payer identity / funding source | **Shielded** (Sapling / Orchard unified address) | **Hidden** — never appears on BSC |
| Payer ZEC balance & history | **Shielded** | **Hidden** |
| Recipient BSC address | Embedded only in encrypted Zcash memo (if needed) | **Public** (receives BNB gas from solver vault, not payer) |
| Hashlock & revealed preimage | Hashlock prefix in encrypted ZIP-321 memo | **Public** once `claimOrder` executes |
| Solver address & BNB liquidity | Off-chain viewing key verification | **Public** on BSC |

## 2. Attack Vectors & Mitigations

1. **Preimage Mempool Front-Running (`claimOrder`):**
   - *Risk:* When a relayer or user submits `claimOrder(orderId, preimage, zecShieldedTxRef)`, a mempool observer sees `preimage` before block inclusion.
   - *Mitigation:* `ord.recipient` is immutably bound at `createFundingOrder`. Even if a third party copies the preimage and calls `claimOrder` first, `ZecFuelVault.sol` sends `ord.bnbAmountWei` strictly to `ord.recipient` (never `msg.sender`).
2. **Reentrancy on Native BNB Payout / Refund:**
   - *Risk:* Malicious contract recipient or solver re-entering `claimOrder` or `refundExpiredOrder` inside `receive()`.
   - *Mitigation:* Strict Checks-Effects-Interactions (`ord.status` transitions to `SETTLED` / `REFUNDED` before `.call`) **plus** explicit `nonReentrant` storage lock (`_locked`).
3. **Permanent Fund Lock / Gas Griefing:**
   - *Risk:* Setting `hashlock = 0`, an absurdly far `expiry`, or an oversized `memoTag`.
   - *Mitigation:* Enforced bounds: `hashlock != bytes32(0)`, `MIN_EXPIRY_WINDOW = 300s`, `MAX_EXPIRY_WINDOW = 7 days`, `MAX_MEMO_LENGTH = 160 bytes`.
4. **Solver Abandonment / Unpaid Invoice:**
   - *Risk:* Payer never sends ZEC after solver locks BNB.
   - *Mitigation:* After `block.timestamp > ord.expiry`, only `ord.solver` can call `refundExpiredOrder(orderId)` to reclaim 100% of locked BNB.
5. **Floating-Point ZEC Amount Drift:**
   - *Risk:* JS `Number` rounding errors on 8-decimal ZEC amounts.
   - *Mitigation:* All ZEC quantities in `src/core/zecProtocol.js` use exact decimal strings and `BigInt` zatoshis (`1 ZEC = 100,000,000 zatoshis`).

## 3. Known Limitations & Honest Scope

- **Timing / Amount Correlation:** On low-volume testnets, matching a shielded ZEC deposit timestamp/amount with a BSC `OrderCreated` event could correlate a solver batch. Production deployments should use standardized gas denominations (e.g., `0.01 / 0.05 / 0.1 BNB`) and randomized settlement jitter.
- **Solver Viewing-Key Trust:** The solver verifying shielded ZEC receipts learns the encrypted ZIP-321 memo for that order (never the payer's spend key or wallet balance).
- **Testnet Deployment Status:** `ZecFuelVault.sol` compiles cleanly with `solc 0.8.24` and is ready for BSC Testnet (`chainId 97`) deployment via `scripts/deploy-bsc-testnet.mjs` once testnet gas (`tBNB`) is funded.
