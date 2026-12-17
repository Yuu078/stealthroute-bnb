import { useState } from 'react'
import { CheckCircle2, Download, KeyRound, RefreshCw } from 'lucide-react'
import type { IntentTokenInfo, LiveIntentQuote } from '../data/verifiedSnapshot'
import {
  computeVaultCommitment,
  deriveStealthAddress,
  generateStealthIdentity,
  recoverStealthPrivateKey,
  type DerivedStealthTarget,
  type ShieldedNote,
  type StealthIdentity
} from '../lib/stealthCrypto'

interface StealthIntentRouterProps {
  readonly tokens: readonly IntentTokenInfo[]
  readonly direction: 'zec-to-bsc' | 'bsc-to-zec'
  readonly destAssetId: string
  readonly amountHuman: string
  readonly quote: LiveIntentQuote
  readonly rawPayload: Record<string, unknown>
  readonly isQuoting: boolean
  readonly chainId: number
  readonly identity: StealthIdentity
  readonly derivedTarget: DerivedStealthTarget
  readonly onChangeDirection: (dir: 'zec-to-bsc' | 'bsc-to-zec') => void
  readonly onChangeDestAsset: (assetId: string) => void
  readonly onChangeAmount: (val: string) => void
  readonly onRegenerateIdentity: () => void
  readonly onRegenerateStealth: () => void
  readonly onRequestQuote: (dry: boolean) => void
}

export function StealthIntentRouter({
  tokens,
  direction,
  destAssetId,
  amountHuman,
  quote,
  rawPayload,
  isQuoting,
  chainId,
  identity,
  derivedTarget,
  onChangeDirection,
  onChangeDestAsset,
  onChangeAmount,
  onRegenerateIdentity,
  onRegenerateStealth,
  onRequestQuote
}: StealthIntentRouterProps) {
  const [recoveryResult, setRecoveryResult] = useState<{
    readonly matched: boolean
    readonly recoveredAddress: string | null
  } | null>(null)

  const bscTokens = tokens.filter(t => t.blockchain === 'bsc')
  const originLabel = direction === 'zec-to-bsc' ? 'ZEC (Shielded/Native)' : 'BNB (BNB Smart Chain)'
  const destToken = bscTokens.find(t => t.assetId === destAssetId) ?? bscTokens[0]

  const weiPreview = (() => {
    const num = Number(quote.amountOutFormatted)
    const safe = Number.isFinite(num) && num > 0 ? num : 1
    return BigInt(Math.round(safe * 1e6)) * 10n ** 12n
  })()

  const commitmentHex = computeVaultCommitment({
    stealthRecipient: derivedTarget.stealthAddress,
    secretSaltHex: derivedTarget.secretSaltHex,
    amountWei: weiPreview,
    chainId
  })

  const verifyStealthRecovery = () => {
    const res = recoverStealthPrivateKey({
      spendingPrivHex: identity.spendingPrivHex,
      viewingPrivHex: identity.viewingPrivHex,
      ephemeralPubHex: derivedTarget.ephemeralPubHex,
      expectedViewTag: derivedTarget.viewTag
    })
    setRecoveryResult({ matched: res.matched, recoveredAddress: res.recoveredAddress })
  }

  const downloadShieldedNote = () => {
    const note: ShieldedNote = {
      version: 'stealthroute-bnb-v1',
      chainId,
      stealthAddress: derivedTarget.stealthAddress,
      ephemeralPubHex: derivedTarget.ephemeralPubHex,
      viewTag: derivedTarget.viewTag,
      secretSaltHex: derivedTarget.secretSaltHex,
      amountWei: weiPreview.toString(),
      commitmentHex,
      createdAtUtc: new Date().toISOString()
    }
    const blob = new Blob([JSON.stringify(note, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `stealth-note-chain${chainId}-${derivedTarget.stealthAddress.slice(2, 8)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section className="panel" aria-labelledby="router-heading">
      <div className="panel-head">
        <div>
          <h2 id="router-heading" className="panel-title">
            Confidential ZEC &amp; BNB Intent Router + EIP-5564 Stealth Derivation
          </h2>
          <p className="panel-desc">
            Derives fresh secp256k1 one-time stealth addresses locally in your browser and queries
            live NEAR Intents 1Click solver liquidity so settlement never hits a reused public EOA.
          </p>
        </div>

        <div className="segmented" role="group" aria-label="Cross-chain route direction">
          <button
            type="button"
            aria-pressed={direction === 'zec-to-bsc'}
            onClick={() => onChangeDirection('zec-to-bsc')}
          >
            ZEC → BSC Stealth
          </button>
          <button
            type="button"
            aria-pressed={direction === 'bsc-to-zec'}
            onClick={() => onChangeDirection('bsc-to-zec')}
          >
            BNB → ZEC Shielded
          </button>
        </div>
      </div>

      <div className="two-col">
        <div className="sub-card">
          <div className="field-row">
            <strong>NEAR Intents 1Click Confidential Quote</strong>
            <span className="mono" style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
              {isQuoting ? 'Querying solvers...' : `ETA ~${quote.timeEstimateSec}s`}
            </span>
          </div>

          <div className="stat-grid">
            <div className="field-group">
              <label htmlFor="intent-amount-input" className="field-label">
                Origin Input ({originLabel})
              </label>
              <input
                id="intent-amount-input"
                type="number"
                className="text-input mono"
                min={0.01}
                step={0.1}
                value={amountHuman}
                onChange={e => onChangeAmount(e.target.value)}
              />
            </div>

            {direction === 'zec-to-bsc' ? (
              <div className="field-group">
                <label htmlFor="dest-bsc-select" className="field-label">
                  Destination BSC Asset
                </label>
                <select
                  id="dest-bsc-select"
                  className="select-input mono"
                  value={destToken?.assetId ?? destAssetId}
                  onChange={e => onChangeDestAsset(e.target.value)}
                >
                  {bscTokens.map(t => (
                    <option key={t.assetId} value={t.assetId}>
                      {t.symbol} (BSC — ${t.price.toFixed(2)})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="field-group">
                <span className="field-label">Destination Asset</span>
                <div className="text-input mono" style={{ backgroundColor: 'var(--surface-subtle)' }}>
                  ZEC (nep141:zec.omft.near)
                </div>
              </div>
            )}
          </div>

          <div className="stat-grid">
            <div className="stat-box">
              <span className="k">Estimated Solver Output</span>
              <span className="v mono">
                {quote.amountOutFormatted} {direction === 'zec-to-bsc' ? destToken?.symbol ?? 'USDT' : 'ZEC'}
              </span>
            </div>
            <div className="stat-box">
              <span className="k">USD Value (Input / Output)</span>
              <span className="v mono">
                ${quote.amountInUsd} → ${quote.amountOutUsd}
              </span>
            </div>
          </div>

          <div className="field-group">
            <span className="field-label">Bound Settlement Recipient</span>
            <div className="code-block">{quote.recipientAddress}</div>
          </div>

          {quote.depositAddress && (
            <div className="alert-banner">
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>
                Live 1Click Deposit Address generated: <span className="mono">{quote.depositAddress}</span>
              </span>
            </div>
          )}

          <div className="header-controls">
            <button
              type="button"
              className="btn btn-primary"
              disabled={isQuoting}
              onClick={() => onRequestQuote(true)}
            >
              <RefreshCw size={14} aria-hidden="true" />
              <span>Refresh Dry Quote</span>
            </button>
            <button
              type="button"
              className="btn"
              disabled={isQuoting}
              onClick={() => onRequestQuote(false)}
            >
              <span>Allocate Deposit Address</span>
            </button>
          </div>
        </div>

        <div className="sub-card">
          <div className="field-row">
            <strong>Client-Side EIP-5564 Stealth Cryptography</strong>
            <span className="mono" style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
              View Tag: 0x{derivedTarget.viewTag.toString(16).padStart(2, '0')}
            </span>
          </div>

          <div className="field-group">
            <span className="field-label">Stealth Meta-Address URI (st:bnb:0x66-byte)</span>
            <div className="code-block">{identity.metaAddressUri}</div>
          </div>

          <div className="field-group">
            <span className="field-label">Derived One-Time Stealth Address (Zero Reuse)</span>
            <div className="code-block">{derivedTarget.stealthAddress}</div>
          </div>

          <div className="field-group">
            <span className="field-label">Ephemeral Public Key (R = r * G) &amp; Vault Commitment</span>
            <div className="code-block">
              R: {derivedTarget.ephemeralPubHex}
              <br />
              Commitment (Chain {chainId}): {commitmentHex}
            </div>
          </div>

          {recoveryResult && (
            <div className="alert-banner">
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>
                ECDH receiver scan matched={String(recoveryResult.matched)}: recovered key resolves
                to <span className="mono">{recoveryResult.recoveredAddress}</span>
              </span>
            </div>
          )}

          <div className="header-controls">
            <button type="button" className="btn" onClick={onRegenerateIdentity}>
              <KeyRound size={14} aria-hidden="true" />
              <span>New Meta-Keypair</span>
            </button>
            <button type="button" className="btn" onClick={onRegenerateStealth}>
              <span>Rotate Stealth Address</span>
            </button>
            <button type="button" className="btn btn-primary" onClick={verifyStealthRecovery}>
              <span>Verify ECDH Scan</span>
            </button>
            <button type="button" className="btn" onClick={downloadShieldedNote}>
              <Download size={14} aria-hidden="true" />
              <span>Save Note JSON</span>
            </button>
          </div>
        </div>
      </div>

      <details>
        <summary style={{ cursor: 'pointer', fontSize: '0.875rem', fontWeight: 500, color: 'var(--text-muted)' }}>
          Inspect live NEAR Intents /v0/quote confidential payload JSON
        </summary>
        <pre className="code-block" style={{ marginTop: '8px', whiteSpace: 'pre-wrap' }}>
          {JSON.stringify(rawPayload, null, 2)}
        </pre>
      </details>
    </section>
  )
}

export { deriveStealthAddress, generateStealthIdentity }
