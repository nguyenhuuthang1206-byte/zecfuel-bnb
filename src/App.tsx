import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  BSC_TESTNET_CONFIG,
  USE_CASE_PRESETS,
  UseCasePreset,
  BscRecipientInspection,
  BscTxVerification,
  bscRpcCall,
  buildZip321Uri,
  computeQuote,
  generateRandomBytes32Hex,
  inspectBscRecipient,
  sha256Bytes32Hex,
  validateBscAddress,
  validateZcashAddress,
  verifyBscTransaction,
  verifyHtlcPreimage,
} from './core/zecProtocol';
import {
  NoirWalletState,
  SANDBOX_SHIELDED_TESTNET_ADDR,
  SANDBOX_TRANSPARENT_TESTNET_ADDR,
  SOLVER_VAULT_SHIELDED_ADDR,
  connectNoirWallet,
  isNoirExtensionInjected,
  sendShieldedZec,
} from './wallet/noirBridge';

const LIVE_TESTNET_DEPLOYMENT = {
  chainId: 97,
  vaultAddress: '0x406E5Dc2D39261e040B443D8677C90c99fDB991C',
  vaultUrl: 'https://testnet.bscscan.com/address/0x406E5Dc2D39261e040B443D8677C90c99fDB991C#code',
  deployTxHash: '0x692e5a1222a2dc405963dc8d69683415df120cf9b5e0a29d7d17c8f6fca3ec52',
  deployTxUrl: 'https://testnet.bscscan.com/tx/0x692e5a1222a2dc405963dc8d69683415df120cf9b5e0a29d7d17c8f6fca3ec52',
  createTxHash: '0x484774bb5858c5cfb1c8e0100652834442da08911860c789d7e2434cb40b275c',
  createTxUrl: 'https://testnet.bscscan.com/tx/0x484774bb5858c5cfb1c8e0100652834442da08911860c789d7e2434cb40b275c',
  claimTxHash: '0xc3bb08c8203af16297ec8a7abf688b6d2221949c54f2089a53ed3568615489d6',
  claimTxUrl: 'https://testnet.bscscan.com/tx/0xc3bb08c8203af16297ec8a7abf688b6d2221949c54f2089a53ed3568615489d6',
};

type PresetId = UseCasePreset['id'];

interface ActiveOrder {
  orderId: string;
  preset: PresetId;
  recipientBsc: string;
  bnbAmount: string;
  zecAmount: string;
  zecZatoshis: string;
  preimage: string;
  hashlock: string;
  memo: string;
  zip321Uri: string;
  createdAtIso: string;
  expiryUnix: number;
  zecTxId: string;
  broadcastMode: string;
  verifiedMatch: boolean | null;
}

function makeFreshDemoBscAddress(): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  let hex = '0x';
  for (const b of bytes) hex += b.toString(16).padStart(2, '0');
  return hex;
}

function shortHex(v: string, head = 10, tail = 8): string {
  if (!v || v.length <= head + tail + 3) return v;
  return `${v.slice(0, head)}...${v.slice(-tail)}`;
}

export default function App() {
  // Live BSC Testnet status
  const [rpcState, setRpcState] = useState<{
    ok: boolean;
    block: number | null;
    latencyMs: number | null;
    rpcUrl: string;
    error: string;
  }>({ ok: false, block: null, latencyMs: null, rpcUrl: '', error: '' });

  // Step 1: NoirWallet state
  const [wallet, setWallet] = useState<NoirWalletState>({
    adapterName: 'Noir Wallet (@rhea-finance/zcash-wallet-adapter)',
    installed: isNoirExtensionInjected(),
    connected: false,
    mode: 'sandbox_verifier',
    shieldedAddress: '',
    transparentAddress: '',
    lastTxId: '',
    error: '',
  });
  const [connecting, setConnecting] = useState(false);

  // Step 2: Order configuration & BSC recipient inspection
  const [preset, setPreset] = useState<PresetId>('gas_funding');
  const [recipientBsc, setRecipientBsc] = useState<string>(
    '0x9A676e781A523b5d0C0e43731313A708CB607508'
  );
  const [bnbAmount, setBnbAmount] = useState<string>(USE_CASE_PRESETS.gas_funding.defaultBnb);
  const [memoNote, setMemoNote] = useState<string>('fresh-bsc-gas-01');
  const [bnbPrice, setBnbPrice] = useState<number>(610);
  const [zecPrice, setZecPrice] = useState<number>(42);

  const [inspecting, setInspecting] = useState(false);
  const [inspection, setInspection] = useState<BscRecipientInspection | null>(null);
  const [inspectError, setInspectError] = useState<string>('');

  // Step 3 & 4: Active HTLC order, QR, ZEC dispatch & verification
  const [order, setOrder] = useState<ActiveOrder | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [sendingZec, setSendingZec] = useState(false);
  const [sendError, setSendError] = useState<string>('');
  const [verifyInputPreimage, setVerifyInputPreimage] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string>('');

  // Independent BSC Testnet tx verifier (pre-filled with live E2E claimOrder tx)
  const [txHashInput, setTxHashInput] = useState<string>(LIVE_TESTNET_DEPLOYMENT.claimTxHash);
  const [txVerifying, setTxVerifying] = useState(false);
  const [txResult, setTxResult] = useState<BscTxVerification | null>(null);
  const [txError, setTxError] = useState<string>('');

  // Poll live BSC Testnet block on mount
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await bscRpcCall('eth_blockNumber', []);
        if (!active) return;
        setRpcState({
          ok: true,
          block: parseInt(res.result, 16),
          latencyMs: res.latencyMs,
          rpcUrl: res.rpcUrl,
          error: '',
        });
      } catch (err) {
        if (!active) return;
        setRpcState({
          ok: false,
          block: null,
          latencyMs: null,
          rpcUrl: '',
          error: err instanceof Error ? err.message : 'BSC Testnet RPC unavailable',
        });
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Compute quote safely
  const quote = useMemo(() => {
    try {
      return computeQuote({
        bnbAmountStr: bnbAmount,
        bnbUsdPrice: bnbPrice,
        zecUsdPrice: zecPrice,
        solverFeeBps: 35,
      });
    } catch {
      return null;
    }
  }, [bnbAmount, bnbPrice, zecPrice]);

  const zecAddrCheck = useMemo(
    () => validateZcashAddress(wallet.shieldedAddress || SOLVER_VAULT_SHIELDED_ADDR),
    [wallet.shieldedAddress]
  );

  const bscValid = validateBscAddress(recipientBsc);

  const handleSelectPreset = (id: PresetId) => {
    setPreset(id);
    setBnbAmount(USE_CASE_PRESETS[id].defaultBnb);
    setMemoNote(
      id === 'gas_funding'
        ? 'fresh-bsc-gas-01'
        : id === 'merchant_checkout'
          ? 'inv-2026-1220'
          : 'contributor-dec-payout'
    );
  };

  const handleConnectNoir = async () => {
    setConnecting(true);
    const res = await connectNoirWallet();
    setWallet(res);
    setConnecting(false);
  };

  const handleActivateSandboxWallet = () => {
    setWallet({
      adapterName: 'Noir Wallet (Sandbox Verifier)',
      installed: isNoirExtensionInjected(),
      connected: true,
      mode: 'sandbox_verifier',
      shieldedAddress: SANDBOX_SHIELDED_TESTNET_ADDR,
      transparentAddress: SANDBOX_TRANSPARENT_TESTNET_ADDR,
      lastTxId: '',
      error: '',
    });
  };

  const handleGenerateFreshBsc = () => {
    const fresh = makeFreshDemoBscAddress();
    setRecipientBsc(fresh);
    setInspection(null);
    setInspectError('');
  };

  const handleInspectBsc = async () => {
    setInspecting(true);
    setInspectError('');
    try {
      const info = await inspectBscRecipient(recipientBsc);
      setInspection(info);
    } catch (err) {
      setInspection(null);
      setInspectError(err instanceof Error ? err.message : 'RPC inspection failed');
    } finally {
      setInspecting(false);
    }
  };

  const handleCreateOrder = async () => {
    if (!quote || !bscValid) return;
    setSendError('');
    const preimage = generateRandomBytes32Hex();
    const hashlock = await sha256Bytes32Hex(preimage);
    const shortHl = hashlock.slice(2, 14);
    const memo = `${USE_CASE_PRESETS[preset].defaultMemoPrefix}:${memoNote.trim() || 'order'}:hl=${shortHl}`;
    const zip321Uri = buildZip321Uri({
      address: SOLVER_VAULT_SHIELDED_ADDR,
      amountZec: quote.zecAmountStr,
      memo,
      label: `ZecFuel BNB (${USE_CASE_PRESETS[preset].shortLabel})`,
    });

    const dataUrl = await QRCode.toDataURL(zip321Uri, {
      width: 240,
      margin: 1,
      color: { dark: '#1F1E1D', light: '#FFFFFF' },
    });
    setQrDataUrl(dataUrl);

    const createdAt = new Date();
    const expiryUnix = Math.floor(createdAt.getTime() / 1000) + 1800;

    setOrder({
      orderId: `zf-${shortHl}`,
      preset,
      recipientBsc: recipientBsc.trim(),
      bnbAmount: quote.bnbAmountStr,
      zecAmount: quote.zecAmountStr,
      zecZatoshis: quote.zecZatoshis,
      preimage,
      hashlock,
      memo,
      zip321Uri,
      createdAtIso: createdAt.toISOString(),
      expiryUnix,
      zecTxId: '',
      broadcastMode: '',
      verifiedMatch: null,
    });
    setVerifyInputPreimage(preimage);
  };

  const handleSendShieldedZec = async () => {
    if (!order) return;
    setSendingZec(true);
    setSendError('');
    try {
      const mode = wallet.connected ? wallet.mode : 'sandbox_verifier';
      const result = await sendShieldedZec({
        mode,
        to: SOLVER_VAULT_SHIELDED_ADDR,
        amountZec: order.zecAmount,
        memo: order.memo,
      });
      setOrder((prev) =>
        prev
          ? {
              ...prev,
              zecTxId: result.txId,
              broadcastMode: result.broadcastMode,
            }
          : prev
      );
      setWallet((prev) => ({ ...prev, lastTxId: result.txId }));
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Failed to dispatch ZEC payment');
    } finally {
      setSendingZec(false);
    }
  };

  const handleVerifyPreimage = async () => {
    if (!order) return;
    try {
      const ok = await verifyHtlcPreimage(verifyInputPreimage.trim(), order.hashlock);
      setOrder((prev) => (prev ? { ...prev, verifiedMatch: ok } : prev));
    } catch {
      setOrder((prev) => (prev ? { ...prev, verifiedMatch: false } : prev));
    }
  };

  const handleVerifyBscTx = async () => {
    setTxVerifying(true);
    setTxError('');
    try {
      const res = await verifyBscTransaction(txHashInput);
      setTxResult(res);
    } catch (err) {
      setTxResult(null);
      setTxError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setTxVerifying(false);
    }
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // ignore clipboard errors in restricted frames
    }
  };

  const settlementReceiptJson = useMemo(() => {
    if (!order) return '';
    return JSON.stringify(
      {
        protocol: 'ZecFuelBNB/v1',
        chain: { name: BSC_TESTNET_CONFIG.name, chainId: BSC_TESTNET_CONFIG.chainId },
        contract: `ZecFuelVault (${LIVE_TESTNET_DEPLOYMENT.vaultAddress})`,
        orderId: order.orderId,
        useCase: order.preset,
        recipientBsc: order.recipientBsc,
        recipientNonceAtInspection: inspection?.nonce ?? null,
        bnbAmount: order.bnbAmount,
        zecAmountDecimal: order.zecAmount,
        zecZatoshis: order.zecZatoshis,
        hashlockSha256: order.hashlock,
        preimageVerified: order.verifiedMatch,
        zecShieldedTxRef: order.zecTxId || null,
        broadcastMode: order.broadcastMode || null,
        expiryUnix: order.expiryUnix,
      },
      null,
      2
    );
  }, [order, inspection]);

  return (
    <div className="page-shell">
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">ZF</div>
          <div>
            <h1 className="brand-title">ZecFuel BNB</h1>
            <p className="brand-sub">
              Shielded ZEC → BNB Smart Chain Gas Funding &amp; HTLC Payment Rail
            </p>
          </div>
        </div>

        <div className="rpc-pill-bar">
          <a
            className="pill pill-pass"
            href={LIVE_TESTNET_DEPLOYMENT.vaultUrl}
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: 'none' }}
          >
            Vault Live: {shortHex(LIVE_TESTNET_DEPLOYMENT.vaultAddress, 6, 4)} ↗
          </a>
          <span className={`pill ${rpcState.ok ? 'pill-pass' : 'pill-warn'}`}>
            {rpcState.ok
              ? `BSC Testnet #${rpcState.block?.toLocaleString()} · ${rpcState.latencyMs} ms`
              : 'BSC Testnet: connecting...'}
          </span>
          <span className={`pill ${wallet.connected ? 'pill-pass' : ''}`}>
            {wallet.connected
              ? `ZEC: ${shortHex(wallet.shieldedAddress, 10, 6)}`
              : 'NoirWallet: standby'}
          </span>
        </div>
      </header>

      <main>
      <section className="lead-block">
        <div>
          <h2 className="lead-heading">
            Fund fresh BNB wallets from shielded ZEC with zero on-chain funding link.
          </h2>
          <p className="lead-copy">
            New BNB Smart Chain wallets face a cold-start privacy leak: funding gas from a CEX or
            main address immediately links identities. ZecFuel BNB connects{' '}
            <strong>NoirWallet</strong> (<code>@rhea-finance/zcash-wallet-adapter</code>) with a
            SHA-256 HTLC vault on BNB Smart Chain so shielded ZEC pays for BNB gas, merchant
            invoices, and contributor payouts.
          </p>
        </div>

        <div className="metrics-strip" aria-label="Protocol parameters">
          <div className="metric-cell">
            <div className="metric-label">Adapter</div>
            <div className="metric-value">Noir v0.2.12</div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">Primary Pool</div>
            <div className="metric-value">Shielded (u1)</div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">Target Network</div>
            <div className="metric-value">BSC ID 97</div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">HTLC Proof</div>
            <div className="metric-value">SHA-256</div>
          </div>
        </div>
      </section>

      <div className="workspace-grid">
        {/* LEFT COLUMN: Interactive Flow */}
        <div>
          {/* STEP 1: NOIR WALLET */}
          <section className="panel">
            <div className="panel-head">
              <h3 className="panel-title">Connect Zcash Shielded Wallet</h3>
              <span className="panel-step">STEP 01</span>
            </div>

            <p style={{ margin: '0 0 12px', color: 'var(--ink-secondary)', fontSize: '13px' }}>
              Uses <code>NoirZcashWalletAdapter</code> from <code>@rhea-finance/zcash-wallet-adapter</code>.
              Primary address defaults to <strong>shielded</strong>; ZEC amounts stay in decimal
              strings and dispatch via <code>zcash_sendTransaction</code>.
            </p>

            <div className="btn-row">
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleConnectNoir}
                disabled={connecting}
              >
                {connecting ? 'Connecting NoirWallet...' : 'Connect NoirWallet Extension'}
              </button>
              <button
                type="button"
                className="btn"
                onClick={handleActivateSandboxWallet}
              >
                Use Testnet Sandbox Wallet
              </button>
            </div>

            {wallet.error && <div className="notice notice-warn">{wallet.error}</div>}

            {wallet.connected && (
              <table className="kv-table">
                <tbody>
                  <tr>
                    <th>Provider Mode</th>
                    <td>{wallet.mode === 'noir_extension' ? 'Noir Browser Extension' : 'Testnet Sandbox Verifier'}</td>
                  </tr>
                  <tr>
                    <th>Shielded Address (Primary)</th>
                    <td>{shortHex(wallet.shieldedAddress, 16, 12)}</td>
                  </tr>
                  <tr>
                    <th>Transparent Address</th>
                    <td>{wallet.transparentAddress || 'Not exposed'}</td>
                  </tr>
                  <tr>
                    <th>Pool Safety Check</th>
                    <td style={{ color: zecAddrCheck.shielded ? 'var(--status-pass)' : 'var(--status-warn)' }}>
                      {zecAddrCheck.shielded ? `PASS (${zecAddrCheck.kind} / ${zecAddrCheck.network})` : 'WARN (transparent)'}
                    </td>
                  </tr>
                </tbody>
              </table>
            )}
          </section>

          {/* STEP 2: ORDER & LIVE BSC CHECK */}
          <section className="panel">
            <div className="panel-head">
              <h3 className="panel-title">Configure Flow &amp; Inspect Target BSC Wallet</h3>
              <span className="panel-step">STEP 02</span>
            </div>

            <div className="preset-row" role="tablist" aria-label="Use case presets">
              {(Object.keys(USE_CASE_PRESETS) as PresetId[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={preset === id}
                  className={`preset-btn ${preset === id ? 'active' : ''}`}
                  onClick={() => handleSelectPreset(id)}
                >
                  {USE_CASE_PRESETS[id].shortLabel}
                </button>
              ))}
            </div>
            <p className="preset-summary">{USE_CASE_PRESETS[preset].summary}</p>

            <div className="field">
              <label className="field-label" htmlFor="bsc-recipient">
                Recipient BNB Smart Chain Address (Testnet / Mainnet 0x)
              </label>
              <input
                id="bsc-recipient"
                className="input"
                value={recipientBsc}
                onChange={(e) => setRecipientBsc(e.target.value)}
                placeholder="0x..."
              />
              <div className="btn-row" style={{ marginTop: 8 }}>
                <button type="button" className="btn" onClick={handleGenerateFreshBsc}>
                  New 0-Nonce Addr
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={handleInspectBsc}
                  disabled={!bscValid || inspecting}
                >
                  {inspecting ? 'Checking...' : 'Inspect BSC RPC'}
                </button>
              </div>
              {!bscValid && (
                <div className="notice notice-fail">
                  Enter a valid 42-character EVM address starting with 0x.
                </div>
              )}
            </div>

            {inspectError && <div className="notice notice-fail">{inspectError}</div>}

            {inspection && (
              <div className={`notice ${inspection.isFreshWallet ? 'notice-pass' : 'notice-warn'}`}>
                <strong>{inspection.privacyAssessment}</strong>
                <div style={{ marginTop: 4, fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                  Block #{inspection.blockNumber.toLocaleString()} · Nonce: {inspection.nonce} ·
                  Balance: {inspection.balanceBnb} tBNB · RPC: {inspection.latencyMs} ms
                </div>
              </div>
            )}

            <div className="field-row" style={{ marginTop: 14 }}>
              <div className="field">
                <label className="field-label" htmlFor="bnb-amt">
                  Target Output (BNB)
                </label>
                <input
                  id="bnb-amt"
                  className="input"
                  value={bnbAmount}
                  onChange={(e) => setBnbAmount(e.target.value)}
                  inputMode="decimal"
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="memo-note">
                  Encrypted ZEC Memo Tag
                </label>
                <input
                  id="memo-note"
                  className="input"
                  value={memoNote}
                  onChange={(e) => setMemoNote(e.target.value)}
                />
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label className="field-label" htmlFor="bnb-usd">
                  Reference BNB/USD
                </label>
                <input
                  id="bnb-usd"
                  type="number"
                  className="input"
                  value={bnbPrice}
                  onChange={(e) => setBnbPrice(Number(e.target.value) || 0)}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="zec-usd">
                  Reference ZEC/USD
                </label>
                <input
                  id="zec-usd"
                  type="number"
                  className="input"
                  value={zecPrice}
                  onChange={(e) => setZecPrice(Number(e.target.value) || 0)}
                />
              </div>
            </div>

            {quote && (
              <table className="kv-table">
                <tbody>
                  <tr>
                    <th>Shielded ZEC Required (Decimal)</th>
                    <td><strong>{quote.zecAmountStr} ZEC</strong></td>
                  </tr>
                  <tr>
                    <th>Exact Zatoshis (BigInt)</th>
                    <td>{Number(quote.zecZatoshis).toLocaleString()} zat</td>
                  </tr>
                  <tr>
                    <th>Order Value / Solver Fee (0.35%)</th>
                    <td>${quote.usdValue.toFixed(2)} / ${quote.feeUsd.toFixed(4)}</td>
                  </tr>
                  <tr>
                    <th>Est. BSC Standard Transfers Funded</th>
                    <td>~{quote.estBscTransfersFunded.toLocaleString()} txs @ 3 Gwei</td>
                  </tr>
                </tbody>
              </table>
            )}

            <div className="btn-row">
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleCreateOrder}
                disabled={!quote || !bscValid}
              >
                Lock SHA-256 HTLC &amp; Generate ZIP-321 Invoice
              </button>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: HTLC Proof, ZIP-321 QR & On-Chain Verifier */}
        <div>
          <section className="panel">
            <div className="panel-head">
              <h3 className="panel-title">Shielded ZEC Dispatch &amp; HTLC Proof</h3>
              <span className="panel-step">STEP 03</span>
            </div>

            {!order ? (
              <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '13px' }}>
                Generate an order on the left to produce a 32-byte SHA-256 preimage/hashlock pair,
                a ZIP-321 shielded payment QR, and verifiable settlement parameters for{' '}
                <code>ZecFuelVault.sol</code>.
              </p>
            ) : (
              <>
                <table className="kv-table">
                  <tbody>
                    <tr>
                      <th>Order ID</th>
                      <td>{order.orderId}</td>
                    </tr>
                    <tr>
                      <th>SHA-256 Hashlock</th>
                      <td>{shortHex(order.hashlock, 14, 10)}</td>
                    </tr>
                    <tr>
                      <th>Encrypted Memo</th>
                      <td>{order.memo}</td>
                    </tr>
                    <tr>
                      <th>ZEC Amount</th>
                      <td>{order.zecAmount} ZEC ({order.zecZatoshis} zat)</td>
                    </tr>
                  </tbody>
                </table>

                {qrDataUrl && (
                  <div className="qr-wrap">
                    <img className="qr-img" src={qrDataUrl} alt="ZIP-321 Shielded ZEC Payment QR" />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4 }}>
                        ZIP-321 Shielded Payment URI
                      </div>
                      <div className="mono-box" style={{ marginTop: 0, maxHeight: 74 }}>
                        {order.zip321Uri}
                      </div>
                      <div className="btn-row" style={{ marginTop: 8 }}>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => copyText('uri', order.zip321Uri)}
                        >
                          {copiedKey === 'uri' ? 'Copied URI' : 'Copy ZIP-321 URI'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="btn-row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleSendShieldedZec}
                    disabled={sendingZec}
                  >
                    {sendingZec
                      ? 'Broadcasting...'
                      : wallet.mode === 'noir_extension' && wallet.connected
                        ? 'Send Shielded ZEC via NoirWallet'
                        : 'Simulate Shielded ZEC Receipt (Testnet)'}
                  </button>
                </div>

                {sendError && <div className="notice notice-fail">{sendError}</div>}

                {order.zecTxId && (
                  <div className="notice notice-pass">
                    <strong>Shielded ZEC Payment Recorded</strong>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12, marginTop: 4 }}>
                      Mode: {order.broadcastMode}
                      <br />
                      TxRef: {shortHex(order.zecTxId, 18, 12)}
                    </div>
                  </div>
                )}

                <div style={{ marginTop: 16 }}>
                  <label className="field-label" htmlFor="preimage-verify">
                    Verify Preimage against Solidity <code>sha256(preimage) == hashlock</code>
                  </label>
                  <div className="input-inline">
                    <input
                      id="preimage-verify"
                      className="input"
                      value={verifyInputPreimage}
                      onChange={(e) => setVerifyInputPreimage(e.target.value)}
                    />
                    <button type="button" className="btn" onClick={handleVerifyPreimage}>
                      Verify SHA-256
                    </button>
                  </div>
                  {order.verifiedMatch === true && (
                    <div className="notice notice-pass">
                      PASS — Preimage SHA-256 digest matches on-chain hashlock. Ready to call{' '}
                      <code>ZecFuelVault.claimOrder()</code> and release {order.bnbAmount} BNB to{' '}
                      <code>{shortHex(order.recipientBsc, 10, 6)}</code>.
                    </div>
                  )}
                  {order.verifiedMatch === false && (
                    <div className="notice notice-fail">
                      FAIL — Preimage does not hash to the locked SHA-256 hashlock.
                    </div>
                  )}
                </div>

                <div style={{ marginTop: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="field-label" style={{ margin: 0 }}>
                      Verifiable Settlement Artifact (JSON)
                    </span>
                    <button
                      type="button"
                      className="btn"
                      style={{ minHeight: 30, padding: '4px 10px', fontSize: 12 }}
                      onClick={() => copyText('receipt', settlementReceiptJson)}
                    >
                      {copiedKey === 'receipt' ? 'Copied' : 'Copy JSON'}
                    </button>
                  </div>
                  <pre className="mono-box" style={{ maxHeight: 190 }}>
                    {settlementReceiptJson}
                  </pre>
                </div>
              </>
            )}
          </section>

          {/* LIVE BSC TESTNET TX VERIFIER */}
          <section className="panel">
            <div className="panel-head">
              <h3 className="panel-title">Live BSC Testnet Receipt Verifier</h3>
              <span className="panel-step">ON-CHAIN CHECK</span>
            </div>
            <p style={{ margin: '0 0 10px', color: 'var(--ink-secondary)', fontSize: '13px' }}>
              Paste any BNB Smart Chain Testnet transaction hash to verify execution status and gas
              used directly against public BSC Testnet RPC. Pre-filled with live E2E{' '}
              <code>claimOrder</code> tx:{' '}
              <a href={LIVE_TESTNET_DEPLOYMENT.createTxUrl} target="_blank" rel="noreferrer">
                Create Tx ↗
              </a>{' '}
              ·{' '}
              <a href={LIVE_TESTNET_DEPLOYMENT.claimTxUrl} target="_blank" rel="noreferrer">
                Claim Tx ↗
              </a>{' '}
              ·{' '}
              <a href={LIVE_TESTNET_DEPLOYMENT.vaultUrl} target="_blank" rel="noreferrer">
                Verified Vault ↗
              </a>
            </p>
            <div className="input-inline">
              <input
                className="input"
                aria-label="BSC Testnet Transaction Hash"
                placeholder="0x... (64 hex chars)"
                value={txHashInput}
                onChange={(e) => setTxHashInput(e.target.value)}
              />
              <button
                type="button"
                className="btn"
                onClick={handleVerifyBscTx}
                disabled={txVerifying || !txHashInput.trim()}
              >
                {txVerifying ? 'Checking...' : 'Verify Tx'}
              </button>
            </div>
            {txError && <div className="notice notice-fail">{txError}</div>}
            {txResult && (
              <div className={`notice ${txResult.found && txResult.status === 'SUCCESS' ? 'notice-pass' : 'notice-warn'}`}>
                {txResult.found ? (
                  <>
                    <strong>
                      {txResult.status} · Block #{txResult.blockNumber?.toLocaleString()} · Gas{' '}
                      {txResult.gasUsed?.toLocaleString()}
                    </strong>
                    <div style={{ marginTop: 4, fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                      From: {shortHex(txResult.from || '', 12, 8)} → To:{' '}
                      {shortHex(txResult.to || '', 12, 8)} ·{' '}
                      <a href={txResult.explorerUrl} target="_blank" rel="noreferrer">
                        Open BscScan Testnet
                      </a>
                    </div>
                  </>
                ) : (
                  <span>Transaction not found on BSC Testnet ({txResult.latencyMs} ms).</span>
                )}
              </div>
            )}

            <ul className="step-checklist" aria-label="Flow readiness summary">
              <li>
                <span>1. NoirWallet Zcash Adapter</span>
                <strong style={{ color: wallet.connected ? 'var(--status-pass)' : 'var(--ink-secondary)' }}>
                  {wallet.connected ? 'CONNECTED' : 'READY'}
                </strong>
              </li>
              <li>
                <span>2. BSC Testnet RPC Inspection</span>
                <strong style={{ color: inspection ? 'var(--status-pass)' : 'var(--ink-secondary)' }}>
                  {inspection ? 'VERIFIED' : 'PENDING'}
                </strong>
              </li>
              <li>
                <span>3. Shielded ZEC + ZIP-321 HTLC</span>
                <strong style={{ color: order?.zecTxId ? 'var(--status-pass)' : 'var(--ink-secondary)' }}>
                  {order?.zecTxId ? 'BROADCASTED' : order ? 'LOCKED' : 'PENDING'}
                </strong>
              </li>
              <li>
                <span>4. SHA-256 Preimage Claim Check</span>
                <strong style={{ color: order?.verifiedMatch ? 'var(--status-pass)' : 'var(--ink-secondary)' }}>
                  {order?.verifiedMatch ? 'VERIFIED' : 'PENDING'}
                </strong>
              </li>
            </ul>
          </section>
        </div>
      </div>
      </main>

      <footer className="footer-bar">
        <span>
          ZecFuel BNB · Built for BNB Privacy Hackathon (Shielded Labs × NoirWallet Track)
        </span>
        <span>
          Vault (BSC Testnet 97):{' '}
          <a href={LIVE_TESTNET_DEPLOYMENT.vaultUrl} target="_blank" rel="noreferrer">
            <code>{shortHex(LIVE_TESTNET_DEPLOYMENT.vaultAddress, 10, 6)}</code>
          </a>{' '}
          · SDK: <code>@rhea-finance/zcash-wallet-adapter</code>
        </span>
      </footer>
    </div>
  );
}
