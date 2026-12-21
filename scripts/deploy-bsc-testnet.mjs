import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ethers } from 'ethers';
import { compileVault } from './compile-vault.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_FILE = path.join(ROOT, 'deployments', 'bsc-testnet.json');

const BSC_TESTNET_RPCS = [
  process.env.BSC_TESTNET_RPC,
  'https://bsc-testnet-rpc.publicnode.com',
  'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
  'https://data-seed-prebsc-2-s1.bnbchain.org:8545',
].filter(Boolean);

async function connectRpc() {
  for (const url of BSC_TESTNET_RPCS) {
    try {
      const provider = new ethers.JsonRpcProvider(url, 97, { staticNetwork: true });
      const bn = await provider.getBlockNumber();
      if (bn > 0) return { provider, url };
    } catch {}
  }
  throw new Error('Could not reach any BSC Testnet RPC');
}

async function main() {
  const pk = process.env.DEPLOYER_PRIVATE_KEY;
  if (!pk) throw new Error('Missing DEPLOYER_PRIVATE_KEY environment variable (testnet chainId 97 only)');

  const { artifact } = compileVault({ writeArtifact: true });
  const { provider, url } = await connectRpc();
  const wallet = new ethers.Wallet(pk, provider);
  const balance = await provider.getBalance(wallet.address);
  const minRequired = ethers.parseEther('0.01');
  if (balance < minRequired) {
    throw new Error(`Insufficient tBNB on ${wallet.address}: ${ethers.formatEther(balance)} tBNB (< 0.01 tBNB)`);
  }

  const nonce = await provider.getTransactionCount(wallet.address, 'pending');
  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);
  const contract = await factory.deploy({ nonce });
  const deployTx = contract.deploymentTransaction();
  const receipt = await deployTx.wait(1);
  const address = await contract.getAddress();

  const record = {
    network: 'bsc-testnet',
    chainId: 97,
    rpc: url,
    contractName: 'ZecFuelVault',
    address,
    deployer: wallet.address,
    txHash: deployTx.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString(),
    bscscanAddress: `https://testnet.bscscan.com/address/${address}`,
    bscscanTx: `https://testnet.bscscan.com/tx/${deployTx.hash}`,
    deployedAt: new Date().toISOString(),
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(record, null, 2) + '\n', 'utf8');
  console.log('Deployed ZecFuelVault:', JSON.stringify(record, null, 2));
}

main().catch((err) => {
  console.error('Deploy error:', err.message);
  process.exit(1);
});
