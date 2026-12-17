import { useEffect, useState } from 'react'
import { Check, Copy, ExternalLink, Send } from 'lucide-react'
import {
  BSC_NETWORKS,
  VERIFIED_TESTNET_ACTIVE_COMMITMENT,
  VERIFIED_TESTNET_PROOFS,
  VERIFIED_TESTNET_VAULT_ADDRESS,
  encodeDepositShieldedCalldata,
  fetchVaultOnChainStatus,
  type BscNetworkId,
  type Eip1193Provider
} from '../lib/bscRpc'
import { computeVaultCommitment, type DerivedStealthTarget } from '../lib/stealthCrypto'

interface VaultContractConsoleProps {
  readonly networkId: BscNetworkId
  readonly derivedTarget: DerivedStealthTarget
  readonly walletAddress: string | null
  readonly onConnectWallet: () => void
}

export function VaultContractConsole({
  networkId,
  derivedTarget,
  walletAddress,
  onConnectWallet
}: VaultContractConsoleProps) {
  const cfg = BSC_NETWORKS[networkId]
  const [vaultAddress, setVaultAddress] = useState(VERIFIED_TESTNET_VAULT_ADDRESS)
  const [depositBnb, setDepositBnb] = useState('0.0002')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [txStatus, setTxStatus] = useState<string | null>(null)
  const [liveVaultState, setLiveVaultState] = useState<{
    readonly balanceEth: number
    readonly hasBytecode: boolean
  } | null>(null)

  useEffect(() => {
    let active = true
    void fetchVaultOnChainStatus(networkId, vaultAddress.trim()).then(res => {
      if (active) setLiveVaultState(res)
    })
    return () => {
      active = false
    }
  }, [networkId, vaultAddress])

  const amountWei = (() => {
    const n = Number(depositBnb)
    if (!Number.isFinite(n) || n <= 0) return 0n
    return BigInt(Math.round(n * 1e6)) * 10n ** 12n
  })()

  const commitmentHex = computeVaultCommitment({
    stealthRecipient: derivedTarget.stealthAddress,
    secretSaltHex: derivedTarget.secretSaltHex,
    amountWei,
    chainId: cfg.chainId
  })

  const viewTagByteHex = '0x' + derivedTarget.viewTag.toString(16).padStart(2, '0')
  const calldata = encodeDepositShieldedCalldata({
    commitmentHex,
    stealthTarget: derivedTarget.stealthAddress,
    ephemeralPubHex: derivedTarget.ephemeralPubHex,
    metadataHex: viewTagByteHex
  })

  const deployCmd = `forge script script/Deploy.s.sol --rpc-url ${cfg.rpcUrl} --legacy --gas-price 100000000 --broadcast`

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      // Fallback UI confirmation
    }
    setCopiedId(id)
    setTimeout(() => setCopiedId(curr => (curr === id ? null : curr)), 1800)
  }

  const sendDepositTx = async () => {
    if (!walletAddress) {
      onConnectWallet()
      return
    }
    if (/^0x0{40}$/i.test(vaultAddress.trim())) {
      setTxStatus('Enter a deployed StealthRouteVault contract address (Chain ID 97 / 56) before broadcasting.')
      return
    }
    const eth = (window as unknown as { ethereum?: Eip1193Provider }).ethereum
    if (!eth) {
      setTxStatus('EIP-1193 wallet provider not detected in browser.')
      return
    }
    try {
      const txHash = (await eth.request({
        method: 'eth_sendTransaction',
        params: [
          {
            from: walletAddress,
            to: vaultAddress.trim(),
            value: '0x' + amountWei.toString(16),
            data: calldata
          }
        ]
      })) as string
      setTxStatus(`Submitted transaction: ${txHash}`)
    } catch (err) {
      setTxStatus(err instanceof Error ? err.message : 'Transaction rejected or failed.')
    }
  }

  const explorerAddressUrl = `${cfg.explorerUrl}/address/${vaultAddress.trim()}`

  return (
    <section className="panel" aria-labelledby="vault-heading">
      <div className="panel-head">
        <div>
          <h2 id="vault-heading" className="panel-title">
            StealthRouteVault.sol Contract Console &amp; Live BSC Testnet Deployment
          </h2>
          <p className="panel-desc">
            Deployed live on BSC Testnet (Chain ID 97) at{' '}
            <a
              href={`https://testnet.bscscan.com/address/${VERIFIED_TESTNET_VAULT_ADDRESS}`}
              target="_blank"
              rel="noreferrer"
              className="mono"
              style={{ color: 'var(--accent)' }}
            >
              {VERIFIED_TESTNET_VAULT_ADDRESS}
            </a>
            . Encode verifiable <span className="mono">depositShielded</span> calldata or inspect
            on-chain commitments directly.
          </p>
        </div>

        <a
          href={explorerAddressUrl}
          target="_blank"
          rel="noreferrer"
          className="btn"
          style={{ textDecoration: 'none' }}
        >
          <ExternalLink size={14} aria-hidden="true" />
          <span>View on BscScan</span>
        </a>
      </div>

      {liveVaultState && (
        <div className="alert-banner">
          <span>
            Live {cfg.name} RPC Check: Bytecode active={String(liveVaultState.hasBytecode)} | Vault
            TVL: <strong className="mono">{liveVaultState.balanceEth.toFixed(6)} {cfg.nativeSymbol}</strong> | Active
            Commitment: <span className="mono">{VERIFIED_TESTNET_ACTIVE_COMMITMENT.slice(0, 18)}...</span>
          </span>
        </div>
      )}

      <div className="two-col">
        <div className="sub-card">
          <div className="stat-grid">
            <div className="field-group">
              <label htmlFor="vault-addr-input" className="field-label">
                Deployed Vault Address (Chain {cfg.chainId})
              </label>
              <input
                id="vault-addr-input"
                type="text"
                className="text-input mono"
                value={vaultAddress}
                onChange={e => setVaultAddress(e.target.value)}
              />
            </div>

            <div className="field-group">
              <label htmlFor="vault-amt-input" className="field-label">
                Deposit Amount ({cfg.nativeSymbol})
              </label>
              <input
                id="vault-amt-input"
                type="number"
                className="text-input mono"
                min={0.0001}
                step={0.0001}
                value={depositBnb}
                onChange={e => setDepositBnb(e.target.value)}
              />
            </div>
          </div>

          <div className="field-group">
            <span className="field-label">Keccak256 Commitment Preimage Binding (Chain ID {cfg.chainId})</span>
            <div className="code-block">{commitmentHex}</div>
          </div>

          <div className="field-group">
            <span className="field-label">ABI-Encoded depositShielded Calldata</span>
            <div className="code-block" style={{ maxHeight: '110px', overflowY: 'auto' }}>
              {calldata}
            </div>
          </div>

          {txStatus && (
            <div className="alert-banner" role="status">
              <span>{txStatus}</span>
            </div>
          )}

          <div className="header-controls">
            <button type="button" className="btn btn-primary" onClick={() => void sendDepositTx()}>
              <Send size={14} aria-hidden="true" />
              <span>{walletAddress ? 'Sign & Send via EIP-1193' : 'Connect Wallet to Execute'}</span>
            </button>
            <button type="button" className="btn" onClick={() => void copyText('calldata', calldata)}>
              {copiedId === 'calldata' ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiedId === 'calldata' ? 'Copied Calldata' : 'Copy Calldata'}</span>
            </button>
          </div>
        </div>

        <div className="sub-card">
          <strong>Verified BSC Testnet (97) Full-Lifecycle Proofs</strong>
          <div className="ledger-table-wrap">
            <table className="ledger">
              <thead>
                <tr>
                  <th>On-Chain Step</th>
                  <th>BscScan Testnet Receipt</th>
                </tr>
              </thead>
              <tbody>
                {VERIFIED_TESTNET_PROOFS.map(item => (
                  <tr key={item.txHash}>
                    <td>{item.label}</td>
                    <td className="mono">
                      <a
                        href={`https://testnet.bscscan.com/tx/${item.txHash}`}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: 'var(--accent)' }}
                      >
                        {item.txHash.slice(0, 14)}...{item.txHash.slice(-8)}
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="field-group">
            <span className="field-label">One-Line Foundry Deploy Command ({cfg.name})</span>
            <div className="code-block">{deployCmd}</div>
          </div>

          <div className="header-controls">
            <button type="button" className="btn" onClick={() => void copyText('deploy', deployCmd)}>
              {copiedId === 'deploy' ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiedId === 'deploy' ? 'Copied Script Command' : 'Copy Deploy Command'}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
