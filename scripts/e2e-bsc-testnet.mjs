import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ethers } from 'ethers';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DEPLOY_FILE = path.join(ROOT, 'deployments', 'bsc-testnet.json');
const ARTIFACT_FILE = path.join(ROOT, 'artifacts', 'ZecFuelVault.json');

const BSC_TESTNET_RPCS = [
  process.env.BSC_TESTNET_RPC,
  'https://bsc-testnet-rpc.publicnode.com',
  'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
].filter(Boolean);

async function connectRpc() {
  for (const url of BSC_TESTNET_RPCS) {
    try {
      const provider = new ethers.JsonRpcProvider(url, 97, { staticNetwork: true });
      await provider.getBlockNumber();
      return { provider, url };
    } catch {}
  }
  throw new Error('No reachable BSC Testnet RPC');
}

async function main() {
  const pk = process.env.DEPLOYER_PRIVATE_KEY;
  if (!pk) throw new Error('Missing DEPLOYER_PRIVATE_KEY');
  if (!fs.existsSync(DEPLOY_FILE)) throw new Error('Run deploy:testnet first');

  const deployment = JSON.parse(fs.readFileSync(DEPLOY_FILE, 'utf8'));
  const artifact = JSON.parse(fs.readFileSync(ARTIFACT_FILE, 'utf8'));
  const { provider } = await connectRpc();
  const wallet = new ethers.Wallet(pk, provider);
  const vault = new ethers.Contract(deployment.address, artifact.abi, wallet);

  // 1. Generate real SHA-256 HTLC preimage & hashlock
  const preimageBytes = crypto.randomBytes(32);
  const preimage = '0x' + preimageBytes.toString('hex');
  const hashlock = '0x' + crypto.createHash('sha256').update(preimageBytes).digest('hex');
  const onChainHash = await vault.computeHashlock(preimage);
  if (onChainHash.toLowerCase() !== hashlock.toLowerCase()) {
    throw new Error('On-chain SHA-256 mismatch');
  }

  // 2. Create real funding order (0.001 tBNB -> fresh burner recipient)
  const recipient = ethers.Wallet.createRandom().address;
  const expiry = Math.floor(Date.now() / 1000) + 1800;
  const createTx = await vault.createFundingOrder(
    hashlock,
    recipient,
    1500000n,
    expiry,
    'ZECFUEL:E2E:TESTNET',
    { value: ethers.parseEther('0.001') },
  );
  const createReceipt = await createTx.wait(1);
  const createdLog = createReceipt.logs
    .map((l) => { try { return vault.interface.parseLog(l); } catch { return null; } })
    .find((l) => l && l.name === 'OrderCreated');
  const orderId = createdLog.args.orderId;

  // 3. Negative path check #1: wrong preimage must revert (staticCall)
  const wrongPreimage = '0x' + crypto.randomBytes(32).toString('hex');
  let rejectedWrongPreimage = false;
  try {
    await vault.claimOrder.staticCall(orderId, wrongPreimage, ethers.ZeroHash);
  } catch {
    rejectedWrongPreimage = true;
  }

  // 4. Negative path check #2: premature refund before expiry must revert (staticCall)
  let rejectedEarlyRefund = false;
  try {
    await vault.refundExpiredOrder.staticCall(orderId);
  } catch {
    rejectedEarlyRefund = true;
  }

  // 5. Settle order with real preimage
  const zecTxRef = '0x' + crypto.createHash('sha256').update('zec-testnet-e2e-ref').digest('hex');
  const claimTx = await vault.claimOrder(orderId, preimage, zecTxRef);
  const claimReceipt = await claimTx.wait(1);
  const recipientBal = await provider.getBalance(recipient);

  const summary = {
    vault: deployment.address,
    orderId,
    recipient,
    recipientBalanceTbnb: ethers.formatEther(recipientBal),
    createTx: `https://testnet.bscscan.com/tx/${createTx.hash}`,
    claimTx: `https://testnet.bscscan.com/tx/${claimTx.hash}`,
    claimBlock: claimReceipt.blockNumber,
    negativeChecks: { rejectedWrongPreimage, rejectedEarlyRefund },
    remainingDeployerTbnb: ethers.formatEther(await provider.getBalance(wallet.address)),
  };
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error('E2E error:', err.message);
  process.exit(1);
});
