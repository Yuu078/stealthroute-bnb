import { RefreshCw, Shield, Wallet } from 'lucide-react'
import { BSC_NETWORKS, type BscNetworkId, type BscTelemetry } from '../lib/bscRpc'

interface TelemetryHeaderProps {
  readonly bsc: BscTelemetry
  readonly apiMode: 'live' | 'snapshot'
  readonly networkId: BscNetworkId
  readonly walletAddress: string | null
  readonly walletChainId: number | null
  readonly onSwitchNetwork: (net: BscNetworkId) => void
  readonly onRefresh: () => void
  readonly onConnectWallet: () => void
  readonly walletError: string | null
}

export function TelemetryHeader({
  bsc,
  apiMode,
  networkId,
  walletAddress,
  walletChainId,
  onSwitchNetwork,
  onRefresh,
  onConnectWallet,
  walletError
}: TelemetryHeaderProps) {
  const cfg = BSC_NETWORKS[networkId]
  const shortWallet = walletAddress
    ? `${walletAddress.slice(0, 6)}...${walletAddress.slice(-4)} (Chain ${walletChainId ?? '?'})`
    : 'Sandbox Inspector (No Wallet Required)'

  return (
    <header className="telemetry-header">
      <div className="header-top">
        <div>
          <h1 className="brand-title">StealthRoute BNB — Confidential Intents &amp; EIP-5564 Vault</h1>
          <p className="brand-subtitle">
            Cross-chain ZEC and BNB Chain confidential intent routing into one-time secp256k1
            stealth addresses with 3-second block correlation defense.
          </p>
        </div>

        <div className="header-controls">
          <div className="segmented" role="group" aria-label="BNB network selector">
            <button
              type="button"
              aria-pressed={networkId === 'mainnet'}
              onClick={() => onSwitchNetwork('mainnet')}
            >
              BSC Mainnet (56)
            </button>
            <button
              type="button"
              aria-pressed={networkId === 'testnet'}
              onClick={() => onSwitchNetwork('testnet')}
            >
              BSC Testnet (97)
            </button>
          </div>

          <span className="status-badge" data-mode={apiMode}>
            <Shield size={14} aria-hidden="true" />
            <span>{apiMode === 'live' ? 'LIVE 1CLICK API' : 'VERIFIED 1CLICK SNAPSHOT'}</span>
          </span>

          <button type="button" className="btn" onClick={onRefresh} aria-label="Sync live BSC and solver state">
            <RefreshCw size={14} aria-hidden="true" />
            <span>Sync</span>
          </button>

          <button type="button" className="btn btn-primary" onClick={onConnectWallet}>
            <Wallet size={14} aria-hidden="true" />
            <span>{walletAddress ? 'Wallet Connected' : 'Connect Wallet'}</span>
          </button>
        </div>
      </div>

      {walletError && (
        <div className="alert-banner" role="status">
          <span>{walletError}</span>
        </div>
      )}

      <div className="telemetry-strip">
        <div className="metric-cell">
          <span className="metric-label">{cfg.name} Block</span>
          <span className="metric-value mono">
            #{bsc.blockNumber.toLocaleString()} ({bsc.mode === 'live' ? 'Live RPC' : 'Baseline'})
          </span>
        </div>

        <div className="metric-cell">
          <span className="metric-label">Current BSC Gas Price</span>
          <span className="metric-value mono">
            {bsc.gasPriceGwei.toFixed(4)} Gwei ({bsc.latencyMs !== null ? `${bsc.latencyMs} ms` : 'cached'})
          </span>
        </div>

        <div className="metric-cell">
          <span className="metric-label">Target Track Compliance</span>
          <span className="metric-value">NEAR Intents + Shielded ZEC</span>
        </div>

        <div className="metric-cell">
          <span className="metric-label">Execution Mode</span>
          <span className="metric-value mono">{shortWallet}</span>
        </div>
      </div>
    </header>
  )
}
