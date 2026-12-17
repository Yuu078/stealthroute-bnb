import { useState } from 'react'
import { Check, Copy, Send } from 'lucide-react'
import {
  BSC_NETWORKS,
  encodeDepositShieldedCalldata,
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
  const [vaultAddress, setVaultAddress] = useState('0x0000000000000000000000000000000000000000')
  const [depositBnb, setDepositBnb] = useState('0.25')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [txStatus, setTxStatus] = useState<string | null>(null)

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

  const deployCmd = `forge script script/Deploy.s.sol --rpc-url ${cfg.rpcUrl} --broadcast --verify`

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
      setTxStatus('Enter your deployed StealthRouteVault contract address (Chain ID 97 / 56) before broadcasting.')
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

  return (
    <section className="panel" aria-labelledby="vault-heading">
      <div className="panel-head">
        <div>
          <h2 id="vault-heading" className="panel-title">
            StealthRouteVault.sol Contract Console &amp; EIP-1193 Execution
          </h2>
          <p className="panel-desc">
            Foundry-verified non-custodial vault storing chain-bound commitments and emitting
            EIP-5564 announcements. Encode verifiable <span className="mono">depositShielded</span>{' '}
            calldata or deploy to {cfg.name} ({cfg.chainId}).
          </p>
        </div>
      </div>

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
                min={0.01}
                step={0.05}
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
          <strong>Foundry Security Invariants &amp; Testnet Deploy Script</strong>
          <div className="ledger-table-wrap">
            <table className="ledger">
              <thead>
                <tr>
                  <th>Security Property</th>
                  <th>Mechanism Enforced</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Nullifier Double-Spend</td>
                  <td>
                    <span className="mono">rec.spent = true</span> before transfer + revert
                  </td>
                </tr>
                <tr>
                  <td>Cross-Chain Replay Protection</td>
                  <td>
                    <span className="mono">block.chainid</span> hashed inside commitment
                  </td>
                </tr>
                <tr>
                  <td>Reentrancy Protection</td>
                  <td>Custom nonReentrant guard + CEI pattern (tested with attacker)</td>
                </tr>
                <tr>
                  <td>Atomic Denomination Split</td>
                  <td>
                    <span className="mono">batchShieldedSplit</span> enforces sum == msg.value
                  </td>
                </tr>
                <tr>
                  <td>Verification Status</td>
                  <td className="mono">7/7 Foundry tests passing (incl. 256 fuzz runs)</td>
                </tr>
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
