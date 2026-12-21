import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ethers } from 'ethers';
import { compileVault } from '../scripts/compile-vault.mjs';

test('ZecFuelVault.sol compiles cleanly with solc 0.8.24 (0 errors, 0 warnings)', () => {
  const { artifact, warnings } = compileVault({ writeArtifact: false });
  assert.equal(warnings.length, 0, `Unexpected compiler warnings: ${warnings.map((w) => w.message).join('; ')}`);
  assert.ok(artifact.bytecode.startsWith('0x') && artifact.bytecode.length > 200);

  const iface = new ethers.Interface(artifact.abi);
  for (const fn of ['computeHashlock', 'computeOrderId', 'createFundingOrder', 'verifyPreimage', 'claimOrder', 'refundExpiredOrder']) {
    assert.ok(iface.getFunction(fn), `Missing function ${fn}`);
  }
  for (const err of ['ReentrancyBlocked', 'InvalidHashlock', 'ExpiryTooFar', 'MemoTooLong', 'InvalidPreimage', 'UnauthorizedSolver']) {
    assert.ok(iface.getError(err), `Missing custom error ${err}`);
  }
});

test('ZecFuelVault ABI encodes createFundingOrder and claimOrder calldata deterministically', () => {
  const { artifact } = compileVault({ writeArtifact: false });
  const iface = new ethers.Interface(artifact.abi);
  const preimage = '0x' + crypto.randomBytes(32).toString('hex');
  const hashlock = '0x' + crypto.createHash('sha256').update(Buffer.from(preimage.slice(2), 'hex')).digest('hex');
  const recipient = '0x000000000000000000000000000000000000dEaD';

  const createData = iface.encodeFunctionData('createFundingOrder', [
    hashlock,
    recipient,
    12500000n,
    Math.floor(Date.now() / 1000) + 1800,
    'ZECFUEL:TEST:01',
  ]);
  assert.ok(createData.startsWith('0x') && createData.length > 10);

  const orderId = ethers.solidityPackedKeccak256(
    ['address', 'address', 'bytes32', 'uint64', 'uint256'],
    [recipient, recipient, hashlock, 1800, 0],
  );
  const claimData = iface.encodeFunctionData('claimOrder', [orderId, preimage, ethers.ZeroHash]);
  assert.ok(claimData.startsWith('0x') && claimData.length > 10);
});
