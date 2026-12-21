import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import solc from 'solc';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SOURCE_PATH = path.join(ROOT, 'contracts', 'ZecFuelVault.sol');
const ARTIFACT_DIR = path.join(ROOT, 'artifacts');
const ARTIFACT_PATH = path.join(ARTIFACT_DIR, 'ZecFuelVault.json');

export function compileVault({ writeArtifact = true } = {}) {
  const source = fs.readFileSync(SOURCE_PATH, 'utf8');
  const input = {
    language: 'Solidity',
    sources: {
      'ZecFuelVault.sol': { content: source },
    },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: 'paris',
      outputSelection: {
        '*': {
          '*': ['abi', 'evm.bytecode.object', 'evm.gasEstimates'],
        },
      },
    },
  };

  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors || []).filter((e) => e.severity === 'error');
  const warnings = (output.errors || []).filter((e) => e.severity !== 'error');
  if (errors.length > 0) {
    throw new Error(`Solidity compile failed:\n${errors.map((e) => e.formattedMessage).join('\n')}`);
  }

  const compiled = output.contracts['ZecFuelVault.sol']['ZecFuelVault'];
  const artifact = {
    contractName: 'ZecFuelVault',
    compiler: solc.version(),
    evmVersion: 'paris',
    optimizer: { enabled: true, runs: 200 },
    abi: compiled.abi,
    bytecode: '0x' + compiled.evm.bytecode.object,
    gasEstimates: compiled.evm.gasEstimates,
  };

  if (writeArtifact) {
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
    fs.writeFileSync(ARTIFACT_PATH, JSON.stringify(artifact, null, 2) + '\n', 'utf8');
  }
  return { artifact, warnings };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { artifact, warnings } = compileVault({ writeArtifact: true });
  const byteLen = (artifact.bytecode.length - 2) / 2;
  console.log(`Compiled ZecFuelVault.sol (${artifact.compiler}): ${byteLen} bytes, ${warnings.length} warnings`);
  console.log('Creation gas estimate (solc):', artifact.gasEstimates?.creation);
}
