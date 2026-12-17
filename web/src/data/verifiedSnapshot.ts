export interface IntentTokenInfo {
  readonly assetId: string
  readonly decimals: number
  readonly blockchain: string
  readonly symbol: string
  readonly price: number
  readonly contractAddress?: string
}

export interface LiveIntentQuote {
  readonly sourceMode: 'live' | 'snapshot'
  readonly direction: 'zec-to-bsc' | 'bsc-to-zec'
  readonly originAsset: string
  readonly destinationAsset: string
  readonly amountInFormatted: string
  readonly amountInUsd: string
  readonly amountOutFormatted: string
  readonly amountOutUsd: string
  readonly minAmountOut: string
  readonly timeEstimateSec: number
  readonly depositAddress?: string
  readonly recipientAddress: string
  readonly confidentialityMode: 'stealth-recipient' | 'confidential-enclave'
  readonly fetchedAtUtc: string
}

export interface BscRpcBaseline {
  readonly mainnetBlock: number
  readonly mainnetGasPriceGwei: number
  readonly testnetBlock: number
  readonly testnetGasPriceGwei: number
  readonly fetchedAtUtc: string
}

export const VERIFIED_BSC_BASELINE: BscRpcBaseline = {
  mainnetBlock: 139905230,
  mainnetGasPriceGwei: 0.05,
  testnetBlock: 149034027,
  testnetGasPriceGwei: 0.1,
  fetchedAtUtc: '2026-12-17T16:31:00Z'
}

export const VERIFIED_INTENT_TOKENS: readonly IntentTokenInfo[] = [
  {
    assetId: 'nep141:zec.omft.near',
    decimals: 8,
    blockchain: 'zec',
    symbol: 'ZEC',
    price: 662.35
  },
  {
    assetId: 'nep141:bnb.omdep.near',
    decimals: 18,
    blockchain: 'bsc',
    symbol: 'BNB',
    price: 440.88
  },
  {
    assetId: 'nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near',
    decimals: 18,
    blockchain: 'bsc',
    symbol: 'USDT',
    price: 0.999268,
    contractAddress: '0x55d398326f99059ff775485246999027b3197955'
  },
  {
    assetId: 'nep141:bnb-0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d.omdep.near',
    decimals: 18,
    blockchain: 'bsc',
    symbol: 'USDC',
    price: 0.999623,
    contractAddress: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d'
  }
]

export const VERIFIED_ZEC_TO_USDT_QUOTE: LiveIntentQuote = {
  sourceMode: 'snapshot',
  direction: 'zec-to-bsc',
  originAsset: 'nep141:zec.omft.near',
  destinationAsset: 'nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near',
  amountInFormatted: '1.0',
  amountInUsd: '662.35',
  amountOutFormatted: '658.728164',
  amountOutUsd: '658.24',
  minAmountOut: '652140882759145099320',
  timeEstimateSec: 460,
  recipientAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
  confidentialityMode: 'stealth-recipient',
  fetchedAtUtc: '2026-12-17T16:31:00Z'
}

export const VERIFIED_BNB_TO_ZEC_QUOTE: LiveIntentQuote = {
  sourceMode: 'snapshot',
  direction: 'bsc-to-zec',
  originAsset: 'nep141:bnb.omdep.near',
  destinationAsset: 'nep141:zec.omft.near',
  amountInFormatted: '1.0',
  amountInUsd: '440.88',
  amountOutFormatted: '0.66193113',
  amountOutUsd: '438.43',
  minAmountOut: '65531181',
  timeEstimateSec: 152,
  recipientAddress: 't1VydNnkjBzfL1iAMyUbwGKJAF7PgvuCfMY',
  confidentialityMode: 'stealth-recipient',
  fetchedAtUtc: '2026-12-17T16:31:00Z'
}
