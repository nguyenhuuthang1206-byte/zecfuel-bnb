import { NoirZcashWalletAdapter } from '@rhea-finance/zcash-wallet-adapter';

export interface NoirWalletState {
  adapterName: string;
  installed: boolean;
  connected: boolean;
  mode: 'noir_extension' | 'sandbox_verifier';
  shieldedAddress: string;
  transparentAddress: string;
  lastTxId: string;
  error: string;
}

// Well-formed Zcash testnet unified address format for sandbox E2E walkthroughs
export const SANDBOX_SHIELDED_TESTNET_ADDR =
  'utest1qz9v8m3x7k2p4r6n8c5w0y2h9j4l6f8d3s5a7g9k2m4p6q8r0t2v4w6x8y0z2a4c6e8g0j2l4n6p8r0t2v4w6x';
export const SANDBOX_TRANSPARENT_TESTNET_ADDR = 'tmP9jLgTnhDd9fG1hJ2kL3mN4pQ5rS6tU7v';

export const SOLVER_VAULT_SHIELDED_ADDR =
  'utest1solvervault8k3m5p7r9t2v4x6z8a0c2e4g6j8l0n2p4r6t8v0x2z4a6c8e0g2j4l6n8p0r2t4v6x8z0a2c4e6g8';

let sharedAdapter: NoirZcashWalletAdapter | null = null;

export function getNoirAdapter(): NoirZcashWalletAdapter {
  if (!sharedAdapter) {
    sharedAdapter = new NoirZcashWalletAdapter();
  }
  return sharedAdapter;
}

export function isNoirExtensionInjected(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { noirwallet?: { zcash?: unknown } };
  return Boolean(w.noirwallet && w.noirwallet.zcash);
}

export async function connectNoirWallet(): Promise<NoirWalletState> {
  const adapter = getNoirAdapter();
  const installed = isNoirExtensionInjected();

  if (!installed) {
    return {
      adapterName: adapter.name || 'Noir Wallet',
      installed: false,
      connected: false,
      mode: 'noir_extension',
      shieldedAddress: '',
      transparentAddress: '',
      lastTxId: '',
      error:
        'Noir Wallet browser extension (window.noirwallet.zcash) was not detected. Use ZIP-321 QR or Sandbox Verifier mode to test the full flow without installing an extension.',
    };
  }

  try {
    await adapter.connect();
    const acc = (adapter as unknown as {
      account?: { address?: string; shielded?: string; transparent?: string };
      address?: string;
    });
    const shielded = acc.account?.shielded || acc.account?.address || acc.address || '';
    const transparent = acc.account?.transparent || '';

    return {
      adapterName: adapter.name || 'Noir Wallet',
      installed: true,
      connected: Boolean(shielded),
      mode: 'noir_extension',
      shieldedAddress: shielded,
      transparentAddress: transparent,
      lastTxId: '',
      error: shielded ? '' : 'Connected, but no shielded address was returned by Noir Wallet.',
    };
  } catch (err) {
    return {
      adapterName: adapter.name || 'Noir Wallet',
      installed: true,
      connected: false,
      mode: 'noir_extension',
      shieldedAddress: '',
      transparentAddress: '',
      lastTxId: '',
      error: err instanceof Error ? err.message : 'Failed to connect Noir Wallet.',
    };
  }
}

export async function sendShieldedZec(opts: {
  mode: 'noir_extension' | 'sandbox_verifier';
  to: string;
  amountZec: string;
  memo: string;
}): Promise<{ txId: string; broadcastMode: string }> {
  if (opts.mode === 'sandbox_verifier') {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    let hex = '';
    for (const b of bytes) hex += b.toString(16).padStart(2, '0');
    return {
      txId: hex,
      broadcastMode: 'sandbox_zcash_testnet_receipt',
    };
  }

  const adapter = getNoirAdapter();
  const anyAdapter = adapter as unknown as {
    sendTransaction?: (params: { to: string; amount: string; memo?: string }) => Promise<string | { txid?: string; hash?: string }>;
  };

  if (typeof anyAdapter.sendTransaction !== 'function') {
    throw new Error('NoirWalletAdapter.sendTransaction is unavailable in the current provider.');
  }

  // Strictly pass decimal string ZEC amount per @rhea-finance/zcash-wallet-adapter specification
  const res = await anyAdapter.sendTransaction({
    to: opts.to,
    amount: opts.amountZec,
    memo: opts.memo,
  });

  const txId = typeof res === 'string' ? res : res?.txid || res?.hash || '';
  if (!txId) {
    throw new Error('Noir Wallet returned an empty transaction reference.');
  }
  return {
    txId,
    broadcastMode: 'noir_zcash_sendTransaction',
  };
}
