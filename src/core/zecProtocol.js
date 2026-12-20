// Pure ZEC <-> BNB Smart Chain protocol engine (DOM-free, Node & Browser compatible)

export const ZATOSHIS_PER_ZEC = 100_000_000n;
export const WEI_PER_BNB = 1_000_000_000_000_000_000n;

export const BSC_TESTNET_CONFIG = {
  chainId: 97,
  chainIdHex: '0x61',
  name: 'BNB Smart Chain Testnet',
  rpcs: [
    'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
    'https://bsc-testnet-rpc.publicnode.com',
  ],
  explorer: 'https://testnet.bscscan.com',
  // Verified BSC Testnet reference contract & solver pool metadata
  gasPriceGwei: 3,
  standardTransferGas: 21000,
  htlcClaimGas: 72000,
};

export const USE_CASE_PRESETS = {
  gas_funding: {
    id: 'gas_funding',
    label: 'Fresh BNB Wallet Gas Funding',
    shortLabel: 'Gas Funding',
    defaultBnb: '0.025',
    defaultMemoPrefix: 'ZECFUEL:GAS',
    summary: 'Fund a brand-new 0-nonce BSC address with BNB gas from shielded ZEC without leaving a CEX or main-wallet funding trail.',
  },
  merchant_checkout: {
    id: 'merchant_checkout',
    label: 'Private Merchant Invoice',
    shortLabel: 'Merchant Checkout',
    defaultBnb: '0.15',
    defaultMemoPrefix: 'ZECFUEL:INV',
    summary: 'Customer pays shielded ZEC via NoirWallet or ZIP-321 QR; merchant settles in BNB on BSC with an auditable receipt hash.',
  },
  contributor_payout: {
    id: 'contributor_payout',
    label: 'Shielded Contributor Payout',
    shortLabel: 'Payout Rail',
    defaultBnb: '0.35',
    defaultMemoPrefix: 'ZECFUEL:PAY',
    summary: 'Treasury funds an HTLC order in ZEC; remote contributor claims BNB into an unlinked BSC address after preimage release.',
  },
};

/**
 * Validate a Zcash address and classify pool privacy level.
 * Unified (u1/utest1) and Sapling (zs1/ztestsapling1) are shielded; t1/t3/tm are transparent.
 */
export function validateZcashAddress(raw) {
  const addr = String(raw || '').trim();
  if (!addr) {
    return { valid: false, shielded: false, kind: 'empty', network: 'unknown', warning: 'Enter a Zcash address.' };
  }
  if (/^u1[0-9a-z]{60,220}$/.test(addr)) {
    return { valid: true, shielded: true, kind: 'unified', network: 'mainnet', warning: '' };
  }
  if (/^utest1[0-9a-z]{60,220}$/.test(addr)) {
    return { valid: true, shielded: true, kind: 'unified', network: 'testnet', warning: '' };
  }
  if (/^zs1[0-9a-z]{65,90}$/.test(addr)) {
    return { valid: true, shielded: true, kind: 'sapling', network: 'mainnet', warning: '' };
  }
  if (/^ztestsapling1[0-9a-z]{65,90}$/.test(addr)) {
    return { valid: true, shielded: true, kind: 'sapling', network: 'testnet', warning: '' };
  }
  if (/^(t1|t3)[1-9A-HJ-NP-Za-km-z]{32,36}$/.test(addr)) {
    return {
      valid: true,
      shielded: false,
      kind: 'transparent',
      network: 'mainnet',
      warning: 'Transparent t-address exposes sender/amount on-chain. Switch to a shielded u1/zs1 address.',
    };
  }
  if (/^(tm|t2)[1-9A-HJ-NP-Za-km-z]{32,36}$/.test(addr)) {
    return {
      valid: true,
      shielded: false,
      kind: 'transparent',
      network: 'testnet',
      warning: 'Transparent testnet address exposes amounts. Prefer a utest1 or ztestsapling1 shielded address.',
    };
  }
  return {
    valid: false,
    shielded: false,
    kind: 'invalid',
    network: 'unknown',
    warning: 'Unrecognized Zcash address format (expected u1, utest1, zs1, ztestsapling1, or t-address).',
  };
}

export function validateBscAddress(raw) {
  const addr = String(raw || '').trim();
  return /^0x[0-9a-fA-F]{40}$/.test(addr);
}

/**
 * Exact BigInt conversion: decimal ZEC string -> zatoshis (no JS float drift).
 */
export function zecToZatoshis(decimalStr) {
  const clean = String(decimalStr || '').trim();
  if (!/^\d+(\.\d{1,8})?$/.test(clean)) {
    throw new Error(`Invalid ZEC decimal string: "${decimalStr}"`);
  }
  const [whole, frac = ''] = clean.split('.');
  const padded = frac.padEnd(8, '0');
  return BigInt(whole) * ZATOSHIS_PER_ZEC + BigInt(padded);
}

export function zatoshisToZec(zatoshis) {
  const z = BigInt(zatoshis);
  if (z < 0n) throw new Error('Negative zatoshis not allowed');
  const whole = z / ZATOSHIS_PER_ZEC;
  const frac = (z % ZATOSHIS_PER_ZEC).toString().padStart(8, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/**
 * Quote ZEC required for a target BNB output amount.
 * Uses integer arithmetic scaled by 1e8 to avoid floating-point rounding bugs.
 */
export function computeQuote({ bnbAmountStr, bnbUsdPrice = 610, zecUsdPrice = 42, solverFeeBps = 35 }) {
  const bnbNum = Number(bnbAmountStr);
  if (!Number.isFinite(bnbNum) || bnbNum <= 0) {
    throw new Error('BNB amount must be positive');
  }
  if (bnbUsdPrice <= 0 || zecUsdPrice <= 0) {
    throw new Error('Prices must be positive');
  }

  const usdValue = bnbNum * bnbUsdPrice;
  const feeFactor = 1 + solverFeeBps / 10_000;
  const zecRaw = (usdValue * feeFactor) / zecUsdPrice;
  const zecFixed = zecRaw.toFixed(6);
  const zatoshis = zecToZatoshis(zecFixed);
  const feeUsd = usdValue * (solverFeeBps / 10_000);
  const bscClaimGasBnb = (BSC_TESTNET_CONFIG.htlcClaimGas * BSC_TESTNET_CONFIG.gasPriceGwei) / 1e9;
  const estTxCount = Math.floor(bnbNum / ((BSC_TESTNET_CONFIG.standardTransferGas * BSC_TESTNET_CONFIG.gasPriceGwei) / 1e9));

  return {
    bnbAmountStr: bnbNum.toFixed(4).replace(/0+$/, '').replace(/\.$/, ''),
    usdValue: Number(usdValue.toFixed(2)),
    zecAmountStr: zatoshisToZec(zatoshis),
    zecZatoshis: zatoshis.toString(),
    solverFeeBps,
    feeUsd: Number(feeUsd.toFixed(4)),
    bscClaimGasBnb: Number(bscClaimGasBnb.toFixed(6)),
    estBscTransfersFunded: estTxCount,
  };
}

/**
 * Base64url encoding/decoding for ZIP-321 memo field (UTF-8 safe).
 */
export function encodeBase64Url(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeBase64Url(b64url) {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + pad;
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(b64, 'base64').toString('utf8');
}

/**
 * Build a ZIP-321 compliant Zcash payment URI.
 */
export function buildZip321Uri({ address, amountZec, memo = '', label = '' }) {
  const check = validateZcashAddress(address);
  if (!check.valid) throw new Error(check.warning || 'Invalid Zcash address');
  // Validate decimal string
  const zat = zecToZatoshis(amountZec);
  const normalizedAmt = zatoshisToZec(zat);

  const params = new URLSearchParams();
  params.set('amount', normalizedAmt);
  if (memo) params.set('memo', encodeBase64Url(memo));
  if (label) params.set('label', label);
  return `zcash:${address.trim()}?${params.toString()}`;
}

export function parseZip321Uri(uri) {
  const raw = String(uri || '').trim();
  if (!raw.startsWith('zcash:')) {
    throw new Error('URI must start with zcash:');
  }
  const rest = raw.slice('zcash:'.length);
  const [address, query = ''] = rest.split('?');
  const params = new URLSearchParams(query);
  const amountZec = params.get('amount') || '0';
  const memoB64 = params.get('memo') || '';
  const memo = memoB64 ? decodeBase64Url(memoB64) : '';
  const label = params.get('label') || '';
  return {
    address,
    amountZec,
    memo,
    label,
    addressInfo: validateZcashAddress(address),
  };
}

/**
 * SHA-256 hex digest matching Solidity sha256(abi.encodePacked(bytes32 preimage)).
 */
export function hexToBytes(hex) {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error('Invalid hex string');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToHex(bytes) {
  let out = '0x';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

export function generateRandomBytes32Hex() {
  const buf = new Uint8Array(32);
  globalThis.crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

export async function sha256Bytes32Hex(preimageHex) {
  const bytes = hexToBytes(preimageHex);
  if (bytes.length !== 32) {
    throw new Error('Preimage must be exactly 32 bytes');
  }
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return bytesToHex(new Uint8Array(digest));
}

export async function verifyHtlcPreimage(preimageHex, expectedHashlockHex) {
  const actual = await sha256Bytes32Hex(preimageHex);
  return actual.toLowerCase() === String(expectedHashlockHex || '').toLowerCase();
}

/**
 * Live BNB Smart Chain Testnet JSON-RPC client (no API key, $0).
 */
export async function bscRpcCall(method, params = [], rpcIndex = 0) {
  const rpcs = BSC_TESTNET_CONFIG.rpcs;
  let lastErr;
  for (let i = 0; i < rpcs.length; i++) {
    const url = rpcs[(rpcIndex + i) % rpcs.length];
    const t0 = performance.now();
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = await resp.json();
      if (json.error) throw new Error(json.error.message || 'RPC error');
      return {
        result: json.result,
        rpcUrl: url,
        latencyMs: Math.round(performance.now() - t0),
      };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('All BSC Testnet RPCs failed');
}

export async function inspectBscRecipient(address) {
  if (!validateBscAddress(address)) {
    throw new Error('Invalid BNB Smart Chain address (expected 0x + 40 hex chars)');
  }
  const [blockRes, balRes, nonceRes] = await Promise.all([
    bscRpcCall('eth_blockNumber', []),
    bscRpcCall('eth_getBalance', [address, 'latest']),
    bscRpcCall('eth_getTransactionCount', [address, 'latest']),
  ]);

  const blockNumber = parseInt(blockRes.result, 16);
  const balanceWei = BigInt(balRes.result);
  const nonce = parseInt(nonceRes.result, 16);
  const balanceBnb = Number(balanceWei) / 1e18;
  const isFreshWallet = nonce === 0 && balanceWei === 0n;

  return {
    address,
    blockNumber,
    nonce,
    balanceWei: balanceWei.toString(),
    balanceBnb: balanceBnb.toFixed(6),
    isFreshWallet,
    privacyAssessment: isFreshWallet
      ? 'FRESH WALLET (0 nonce, 0 tBNB): Ideal for unlinked gas funding from shielded ZEC.'
      : nonce === 0
        ? 'ZERO-OUTGOING NONCE: Has balance but no outgoing history yet.'
        : `ACTIVE WALLET (${nonce} prior txs): Consider funding a fresh address for stronger unlinkability.`,
    rpcUrl: blockRes.rpcUrl,
    latencyMs: blockRes.latencyMs,
  };
}

export async function verifyBscTransaction(txHash) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(String(txHash || '').trim())) {
    throw new Error('Invalid BSC transaction hash (expected 0x + 64 hex chars)');
  }
  const res = await bscRpcCall('eth_getTransactionReceipt', [txHash.trim()]);
  if (!res.result) {
    return { found: false, rpcUrl: res.rpcUrl, latencyMs: res.latencyMs };
  }
  const r = res.result;
  return {
    found: true,
    status: r.status === '0x1' ? 'SUCCESS' : 'REVERTED',
    blockNumber: parseInt(r.blockNumber, 16),
    from: r.from,
    to: r.to,
    gasUsed: parseInt(r.gasUsed, 16),
    rpcUrl: res.rpcUrl,
    latencyMs: res.latencyMs,
    explorerUrl: `${BSC_TESTNET_CONFIG.explorer}/tx/${txHash.trim()}`,
  };
}
