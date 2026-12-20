export const ZATOSHIS_PER_ZEC: bigint;
export const WEI_PER_BNB: bigint;

export const BSC_TESTNET_CONFIG: {
  chainId: number;
  chainIdHex: string;
  name: string;
  rpcs: string[];
  explorer: string;
  gasPriceGwei: number;
  standardTransferGas: number;
  htlcClaimGas: number;
};

export interface UseCasePreset {
  id: 'gas_funding' | 'merchant_checkout' | 'contributor_payout';
  label: string;
  shortLabel: string;
  defaultBnb: string;
  defaultMemoPrefix: string;
  summary: string;
}

export const USE_CASE_PRESETS: Record<UseCasePreset['id'], UseCasePreset>;

export interface ZcashAddressInfo {
  valid: boolean;
  shielded: boolean;
  kind: 'unified' | 'sapling' | 'transparent' | 'empty' | 'invalid';
  network: 'mainnet' | 'testnet' | 'unknown';
  warning: string;
}

export interface QuoteResult {
  bnbAmountStr: string;
  usdValue: number;
  zecAmountStr: string;
  zecZatoshis: string;
  solverFeeBps: number;
  feeUsd: number;
  bscClaimGasBnb: number;
  estBscTransfersFunded: number;
}

export interface BscRecipientInspection {
  address: string;
  blockNumber: number;
  nonce: number;
  balanceWei: string;
  balanceBnb: string;
  isFreshWallet: boolean;
  privacyAssessment: string;
  rpcUrl: string;
  latencyMs: number;
}

export interface BscTxVerification {
  found: boolean;
  status?: 'SUCCESS' | 'REVERTED';
  blockNumber?: number;
  from?: string;
  to?: string;
  gasUsed?: number;
  rpcUrl: string;
  latencyMs: number;
  explorerUrl?: string;
}

export function validateZcashAddress(raw: string): ZcashAddressInfo;
export function validateBscAddress(raw: string): boolean;
export function zecToZatoshis(decimalStr: string): bigint;
export function zatoshisToZec(zatoshis: bigint | string | number): string;
export function computeQuote(opts: {
  bnbAmountStr: string;
  bnbUsdPrice?: number;
  zecUsdPrice?: number;
  solverFeeBps?: number;
}): QuoteResult;
export function encodeBase64Url(text: string): string;
export function decodeBase64Url(b64url: string): string;
export function buildZip321Uri(opts: {
  address: string;
  amountZec: string;
  memo?: string;
  label?: string;
}): string;
export function parseZip321Uri(uri: string): {
  address: string;
  amountZec: string;
  memo: string;
  label: string;
  addressInfo: ZcashAddressInfo;
};
export function generateRandomBytes32Hex(): string;
export function sha256Bytes32Hex(preimageHex: string): Promise<string>;
export function verifyHtlcPreimage(preimageHex: string, expectedHashlockHex: string): Promise<boolean>;
export function bscRpcCall(
  method: string,
  params?: unknown[],
  rpcIndex?: number
): Promise<{ result: any; rpcUrl: string; latencyMs: number }>;
export function inspectBscRecipient(address: string): Promise<BscRecipientInspection>;
export function verifyBscTransaction(txHash: string): Promise<BscTxVerification>;
