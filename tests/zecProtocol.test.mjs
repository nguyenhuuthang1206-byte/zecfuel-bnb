import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateZcashAddress,
  validateBscAddress,
  zecToZatoshis,
  zatoshisToZec,
  computeQuote,
  buildZip321Uri,
  parseZip321Uri,
  generateRandomBytes32Hex,
  sha256Bytes32Hex,
  verifyHtlcPreimage,
  bscRpcCall,
  inspectBscRecipient,
} from '../src/core/zecProtocol.js';

const SAMPLE_UNIFIED_TESTNET =
  'utest1qz9v8m3x7k2p4r6n8c5w0y2h9j4l6f8d3s5a7g9k2m4p6q8r0t2v4w6x8y0z2a4c6e8g0j2l4n6p8r0t2v4w6x';
const SAMPLE_SAPLING_MAINNET =
  'zs1z7rejlpsa98s2rrrfkwmaxu53e4ue0ulcrw0h4x5g8jl04tak0d3mm47vdtahatqrlkngh9sly';
const SAMPLE_TRANSPARENT = 't1Rv4exT7bqhZqi2j7xz8bUHDMxwosrjADU';
const SAMPLE_FRESH_BSC = '0x000000000000000000000000000000000000dEaD';

test('Zcash address validator distinguishes shielded vs transparent addresses', () => {
  const u = validateZcashAddress(SAMPLE_UNIFIED_TESTNET);
  assert.equal(u.valid, true);
  assert.equal(u.shielded, true);
  assert.equal(u.kind, 'unified');
  assert.equal(u.network, 'testnet');

  const s = validateZcashAddress(SAMPLE_SAPLING_MAINNET);
  assert.equal(s.valid, true);
  assert.equal(s.shielded, true);
  assert.equal(s.kind, 'sapling');

  const t = validateZcashAddress(SAMPLE_TRANSPARENT);
  assert.equal(t.valid, true);
  assert.equal(t.shielded, false);
  assert.equal(t.kind, 'transparent');
  assert.ok(t.warning.includes('Transparent'));

  const bad = validateZcashAddress('0x1234');
  assert.equal(bad.valid, false);
});

test('Decimal string ZEC <-> zatoshis BigInt conversion avoids float drift', () => {
  assert.equal(zecToZatoshis('0.1'), 10_000_000n);
  assert.equal(zecToZatoshis('0.00000001'), 1n);
  assert.equal(zecToZatoshis('1.23456789'), 123_456_789n);
  assert.equal(zatoshisToZec(123_456_789n), '1.23456789');
  assert.equal(zatoshisToZec(100_000_000n), '1');
  assert.throws(() => zecToZatoshis('1.123456789'));
});

test('Quote engine computes deterministic ZEC amount and BSC transfer capacity', () => {
  const q = computeQuote({
    bnbAmountStr: '0.05',
    bnbUsdPrice: 600,
    zecUsdPrice: 40,
    solverFeeBps: 50,
  });
  assert.equal(q.usdValue, 30);
  assert.equal(q.zecAmountStr, '0.75375');
  assert.equal(q.zecZatoshis, '75375000');
  assert.ok(q.estBscTransfersFunded > 700);
});

test('ZIP-321 payment URI builds and round-trips memo cleanly', () => {
  const memo = 'ZECFUEL:GAS:0x1234:hl=0xabcd';
  const uri = buildZip321Uri({
    address: SAMPLE_UNIFIED_TESTNET,
    amountZec: '0.364500',
    memo,
    label: 'ZecFuel BNB Order',
  });
  assert.ok(uri.startsWith(`zcash:${SAMPLE_UNIFIED_TESTNET}?`));
  const parsed = parseZip321Uri(uri);
  assert.equal(parsed.address, SAMPLE_UNIFIED_TESTNET);
  assert.equal(parsed.amountZec, '0.3645');
  assert.equal(parsed.memo, memo);
  assert.equal(parsed.addressInfo.shielded, true);
});

test('SHA-256 HTLC preimage matches hashlock and rejects tampered preimage', async () => {
  const preimage = generateRandomBytes32Hex();
  const hashlock = await sha256Bytes32Hex(preimage);
  assert.match(hashlock, /^0x[0-9a-f]{64}$/);
  assert.equal(await verifyHtlcPreimage(preimage, hashlock), true);

  const wrong = generateRandomBytes32Hex();
  assert.equal(await verifyHtlcPreimage(wrong, hashlock), false);
});

test('BSC address validation and live BSC Testnet RPC connectivity', async () => {
  assert.equal(validateBscAddress(SAMPLE_FRESH_BSC), true);
  assert.equal(validateBscAddress('0x123'), false);

  const res = await bscRpcCall('eth_blockNumber', []);
  const blockNum = parseInt(res.result, 16);
  assert.ok(blockNum > 100_000_000, `Expected BSC testnet block > 100M, got ${blockNum}`);

  const info = await inspectBscRecipient('0x0000000000000000000000000000000000000001');
  assert.equal(info.address, '0x0000000000000000000000000000000000000001');
  assert.ok(info.blockNumber >= blockNum);
});
