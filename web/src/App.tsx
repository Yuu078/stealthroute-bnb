import { useCallback, useEffect, useState } from 'react'
import { TelemetryHeader } from './components/TelemetryHeader'
import { StealthIntentRouter } from './components/StealthIntentRouter'
import { PrivacyCorrelationLab } from './components/PrivacyCorrelationLab'
import { VaultContractConsole } from './components/VaultContractConsole'
import {
  VERIFIED_BSC_BASELINE,
  VERIFIED_INTENT_TOKENS,
  VERIFIED_ZEC_TO_USDT_QUOTE,
  type IntentTokenInfo,
  type LiveIntentQuote
} from './data/verifiedSnapshot'
import {
  BSC_NETWORKS,
  connectEip1193Wallet,
  fetchBscTelemetry,
  type BscNetworkId,
  type BscTelemetry
} from './lib/bscRpc'
import { fetchConfidentialIntentQuote, fetchSupportedTokens } from './lib/nearIntentsApi'
import { deriveStealthAddress, generateStealthIdentity } from './lib/stealthCrypto'

type ActiveTab = 'router' | 'correlation' | 'vault'

export function App() {
  const [networkId, setNetworkId] = useState<BscNetworkId>('testnet')
  const [activeTab, setActiveTab] = useState<ActiveTab>('router')

  const [bsc, setBsc] = useState<BscTelemetry>({
    mode: 'snapshot',
    networkId: 'testnet',
    blockNumber: VERIFIED_BSC_BASELINE.testnetBlock,
    gasPriceGwei: VERIFIED_BSC_BASELINE.testnetGasPriceGwei,
    latencyMs: null
  })

  const [tokens, setTokens] = useState<readonly IntentTokenInfo[]>(VERIFIED_INTENT_TOKENS)
  const [apiMode, setApiMode] = useState<'live' | 'snapshot'>('snapshot')

  const [identity, setIdentity] = useState(() => generateStealthIdentity())
  const [derivedTarget, setDerivedTarget] = useState(() =>
    deriveStealthAddress(identity.metaAddressHex)
  )

  const [direction, setDirection] = useState<'zec-to-bsc' | 'bsc-to-zec'>('zec-to-bsc')
  const [destAssetId, setDestAssetId] = useState<string>(
    'nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near'
  )
  const [amountHuman, setAmountHuman] = useState<string>('1.0')
  const [quote, setQuote] = useState<LiveIntentQuote>(() => ({
    ...VERIFIED_ZEC_TO_USDT_QUOTE,
    recipientAddress: derivedTarget.stealthAddress
  }))
  const [rawPayload, setRawPayload] = useState<Record<string, unknown>>({})
  const [isQuoting, setIsQuoting] = useState<boolean>(false)

  const [walletAddress, setWalletAddress] = useState<string | null>(null)
  const [walletChainId, setWalletChainId] = useState<number | null>(null)
  const [walletError, setWalletError] = useState<string | null>(null)

  const refreshTelemetry = useCallback(async (targetNet: BscNetworkId) => {
    const [rpcRes, tokRes] = await Promise.all([
      fetchBscTelemetry(targetNet),
      fetchSupportedTokens()
    ])
    setBsc(rpcRes)
    setTokens(tokRes.tokens)
    setApiMode(tokRes.sourceMode)
  }, [])

  const runQuote = useCallback(
    async (dry: boolean, customRecipient?: string) => {
      setIsQuoting(true)
      const zecTok =
        tokens.find(t => t.assetId === 'nep141:zec.omft.near') ?? VERIFIED_INTENT_TOKENS[0]
      const bscTok =
        tokens.find(t => t.assetId === destAssetId) ??
        tokens.find(t => t.blockchain === 'bsc') ??
        VERIFIED_INTENT_TOKENS[2]
      const bnbTok =
        tokens.find(t => t.assetId === 'nep141:bnb.omdep.near') ?? VERIFIED_INTENT_TOKENS[1]

      const originToken = direction === 'zec-to-bsc' ? zecTok : bnbTok
      const destToken = direction === 'zec-to-bsc' ? bscTok : zecTok
      const recipientAddress =
        direction === 'zec-to-bsc'
          ? customRecipient ?? derivedTarget.stealthAddress
          : 't1VydNnkjBzfL1iAMyUbwGKJAF7PgvuCfMY'
      const refundAddress =
        direction === 'zec-to-bsc'
          ? 't1VydNnkjBzfL1iAMyUbwGKJAF7PgvuCfMY'
          : derivedTarget.stealthAddress

      const res = await fetchConfidentialIntentQuote({
        direction,
        originToken,
        destToken,
        humanAmount: amountHuman,
        recipientAddress,
        refundAddress,
        dry,
        confidentialityMode: 'confidential-enclave'
      })

      setQuote(res.quote)
      setRawPayload(res.rawPayload)
      setApiMode(res.quote.sourceMode)
      setIsQuoting(false)
    },
    [amountHuman, derivedTarget.stealthAddress, destAssetId, direction, tokens]
  )

  useEffect(() => {
    void refreshTelemetry(networkId)
  }, [networkId, refreshTelemetry])

  useEffect(() => {
    void runQuote(true)
  }, [direction, destAssetId, runQuote])

  const handleConnectWallet = async () => {
    setWalletError(null)
    try {
      const res = await connectEip1193Wallet(networkId)
      setWalletAddress(res.address)
      setWalletChainId(res.chainId)
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Unable to connect EIP-1193 wallet.')
    }
  }

  const handleNewIdentity = () => {
    const nextId = generateStealthIdentity()
    const nextStealth = deriveStealthAddress(nextId.metaAddressHex)
    setIdentity(nextId)
    setDerivedTarget(nextStealth)
    void runQuote(true, nextStealth.stealthAddress)
  }

  const handleRotateStealth = () => {
    const nextStealth = deriveStealthAddress(identity.metaAddressHex)
    setDerivedTarget(nextStealth)
    void runQuote(true, nextStealth.stealthAddress)
  }

  return (
    <div className="app-shell">
      <TelemetryHeader
        bsc={bsc}
        apiMode={apiMode}
        networkId={networkId}
        walletAddress={walletAddress}
        walletChainId={walletChainId}
        onSwitchNetwork={next => setNetworkId(next)}
        onRefresh={() => void refreshTelemetry(networkId)}
        onConnectWallet={() => void handleConnectWallet()}
        walletError={walletError}
      />

      <div className="tab-strip" role="tablist" aria-label="StealthRoute BNB modules">
        <button
          type="button"
          role="tab"
          className="tab-btn"
          aria-selected={activeTab === 'router'}
          onClick={() => setActiveTab('router')}
        >
          Confidential ZEC ↔ BSC Router
        </button>
        <button
          type="button"
          role="tab"
          className="tab-btn"
          aria-selected={activeTab === 'correlation'}
          onClick={() => setActiveTab('correlation')}
        >
          3s Block Correlation Guard
        </button>
        <button
          type="button"
          role="tab"
          className="tab-btn"
          aria-selected={activeTab === 'vault'}
          onClick={() => setActiveTab('vault')}
        >
          StealthRouteVault Contract
        </button>
      </div>

      <main>
        {activeTab === 'router' && (
          <StealthIntentRouter
            tokens={tokens}
            direction={direction}
            destAssetId={destAssetId}
            amountHuman={amountHuman}
            quote={quote}
            rawPayload={rawPayload}
            isQuoting={isQuoting}
            chainId={BSC_NETWORKS[networkId].chainId}
            identity={identity}
            derivedTarget={derivedTarget}
            onChangeDirection={dir => setDirection(dir)}
            onChangeDestAsset={id => setDestAssetId(id)}
            onChangeAmount={val => setAmountHuman(val)}
            onRegenerateIdentity={handleNewIdentity}
            onRegenerateStealth={handleRotateStealth}
            onRequestQuote={dry => void runQuote(dry)}
          />
        )}

        {activeTab === 'correlation' && (
          <PrivacyCorrelationLab
            defaultBnbAmount={Number(((Number(quote.amountInUsd) || 662.35) / 440.88).toFixed(4))}
          />
        )}

        {activeTab === 'vault' && (
          <VaultContractConsole
            networkId={networkId}
            derivedTarget={derivedTarget}
            walletAddress={walletAddress}
            onConnectWallet={() => void handleConnectWallet()}
          />
        )}
      </main>
    </div>
  )
}

export default App
