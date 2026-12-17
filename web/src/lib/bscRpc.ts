import { keccak_256 } from '@noble/hashes/sha3'
import { VERIFIED_BSC_BASELINE } from '../data/verifiedSnapshot.ts'

export type BscNetworkId = 'mainnet' | 'testnet'

export const BSC_NETWORKS: Readonly<
  Record<
    BscNetworkId,
    {
      readonly chainId: number
      readonly chainIdHex: string
      readonly name: string
      readonly rpcUrl: string
      readonly explorerUrl: string
      readonly nativeSymbol: string
    }
  >
> = {
  mainnet: {
    chainId: 56,
    chainIdHex: '0x38',
    name: 'BNB Smart Chain Mainnet',
    rpcUrl: 'https://bsc-dataseed.bnbchain.org/',
    explorerUrl: 'https://bscscan.com',
    nativeSymbol: 'BNB'
  },
  testnet: {
    chainId: 97,
    chainIdHex: '0x61',
    name: 'BNB Smart Chain Testnet',
    rpcUrl: 'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
    explorerUrl: 'https://testnet.bscscan.com',
    nativeSymbol: 'tBNB'
  }
}

export interface BscTelemetry {
  readonly mode: 'live' | 'snapshot'
  readonly networkId: BscNetworkId
  readonly blockNumber: number
  readonly gasPriceGwei: number
  readonly latencyMs: number | null
}

export async function fetchBscTelemetry(networkId: BscNetworkId): Promise<BscTelemetry> {
  const cfg = BSC_NETWORKS[networkId]
  const start = performance.now()
  try {
    const [blkResp, gasResp] = await Promise.all([
      fetch(cfg.rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }),
        signal: AbortSignal.timeout(6000)
      }),
      fetch(cfg.rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'eth_gasPrice', params: [] }),
        signal: AbortSignal.timeout(6000)
      })
    ])
    const blkJson = (await blkResp.json()) as { result?: string }
    const gasJson = (await gasResp.json()) as { result?: string }
    const blockNumber = blkJson.result ? parseInt(blkJson.result, 16) : 0
    const gasWei = gasJson.result ? BigInt(gasJson.result) : 0n
    const gasPriceGwei = Number(gasWei) / 1e9

    if (blockNumber <= 0) throw new Error('Invalid block')

    return {
      mode: 'live',
      networkId,
      blockNumber,
      gasPriceGwei: Number(gasPriceGwei.toFixed(4)),
      latencyMs: Math.round(performance.now() - start)
    }
  } catch {
    return {
      mode: 'snapshot',
      networkId,
      blockNumber:
        networkId === 'mainnet'
          ? VERIFIED_BSC_BASELINE.mainnetBlock
          : VERIFIED_BSC_BASELINE.testnetBlock,
      gasPriceGwei:
        networkId === 'mainnet'
          ? VERIFIED_BSC_BASELINE.mainnetGasPriceGwei
          : VERIFIED_BSC_BASELINE.testnetGasPriceGwei,
      latencyMs: null
    }
  }
}

export function functionSelector(signature: string): string {
  const hash = keccak_256(new TextEncoder().encode(signature))
  let out = '0x'
  for (let i = 0; i < 4; i++) out += hash[i].toString(16).padStart(2, '0')
  return out
}

function pad32Hex(cleanHexNoPrefix: string): string {
  return cleanHexNoPrefix.toLowerCase().padStart(64, '0')
}

/**
 * ABI encode StealthRouteVault.depositShielded(bytes32 commitment, address stealthAnnouncementTarget, bytes ephemeralPubKey, bytes metadata)
 */
export function encodeDepositShieldedCalldata(params: {
  readonly commitmentHex: string
  readonly stealthTarget: string
  readonly ephemeralPubHex: string
  readonly metadataHex: string
}): string {
  const selector = functionSelector('depositShielded(bytes32,address,bytes,bytes)')
  const comm = params.commitmentHex.replace(/^0x/, '').padStart(64, '0')
  const target = pad32Hex(params.stealthTarget.replace(/^0x/, ''))
  const ephClean = params.ephemeralPubHex.replace(/^0x/, '').toLowerCase()
  const metaClean = params.metadataHex.replace(/^0x/, '').toLowerCase()

  const ephLenBytes = ephClean.length / 2
  const metaLenBytes = metaClean.length / 2
  const ephPadded = ephClean.padEnd(Math.ceil(ephClean.length / 64) * 64, '0')
  const metaPadded = metaClean.padEnd(Math.ceil(metaClean.length / 64) * 64, '0')

  const headSize = 4 * 32
  const offsetEph = headSize
  const offsetMeta = offsetEph + 32 + ephPadded.length / 2

  return (
    selector +
    comm +
    target +
    pad32Hex(offsetEph.toString(16)) +
    pad32Hex(offsetMeta.toString(16)) +
    pad32Hex(ephLenBytes.toString(16)) +
    ephPadded +
    pad32Hex(metaLenBytes.toString(16)) +
    metaPadded
  )
}

export interface Eip1193Provider {
  request(args: { method: string; params?: readonly unknown[] }): Promise<unknown>
}

export async function connectEip1193Wallet(targetNetwork: BscNetworkId): Promise<{
  readonly address: string
  readonly chainId: number
}> {
  const eth = (window as unknown as { ethereum?: Eip1193Provider }).ethereum
  if (!eth) {
    throw new Error('No EIP-1193 wallet detected (MetaMask / Rabby / Trust Wallet). Using Sandbox Inspector mode.')
  }
  const accounts = (await eth.request({ method: 'eth_requestAccounts' })) as string[]
  if (!accounts || accounts.length === 0) {
    throw new Error('Wallet connection rejected.')
  }
  const cfg = BSC_NETWORKS[targetNetwork]
  try {
    await eth.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: cfg.chainIdHex }]
    })
  } catch (err) {
    const code = (err as { code?: number })?.code
    if (code === 4902) {
      await eth.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: cfg.chainIdHex,
            chainName: cfg.name,
            nativeCurrency: { name: cfg.nativeSymbol, symbol: cfg.nativeSymbol, decimals: 18 },
            rpcUrls: [cfg.rpcUrl],
            blockExplorerUrls: [cfg.explorerUrl]
          }
        ]
      })
    }
  }
  const chainHex = (await eth.request({ method: 'eth_chainId' })) as string
  return {
    address: accounts[0],
    chainId: parseInt(chainHex, 16)
  }
}
