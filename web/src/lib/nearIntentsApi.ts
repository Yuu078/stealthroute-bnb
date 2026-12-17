import {
  VERIFIED_BNB_TO_ZEC_QUOTE,
  VERIFIED_INTENT_TOKENS,
  VERIFIED_ZEC_TO_USDT_QUOTE,
  type IntentTokenInfo,
  type LiveIntentQuote
} from '../data/verifiedSnapshot'

const ONE_CLICK_BASE = 'https://1click.chaindefuser.com'

export function toAtomicUnits(humanAmount: string, decimals: number): string {
  const clean = humanAmount.trim()
  if (!/^\d+(?:\.\d+)?$/.test(clean)) return '0'
  const [whole, frac = ''] = clean.split('.')
  const padded = (frac + '0'.repeat(decimals)).slice(0, decimals)
  const raw = (whole + padded).replace(/^0+/, '')
  return raw.length > 0 ? raw : '0'
}

export async function fetchSupportedTokens(): Promise<{
  readonly sourceMode: 'live' | 'snapshot'
  readonly tokens: readonly IntentTokenInfo[]
}> {
  try {
    const resp = await fetch(`${ONE_CLICK_BASE}/v0/tokens`, {
      signal: AbortSignal.timeout(7500)
    })
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    const data = (await resp.json()) as IntentTokenInfo[]
    const relevant = data.filter(
      t =>
        t.assetId === 'nep141:zec.omft.near' ||
        (t.blockchain === 'bsc' && !t.symbol.includes('DEPRECATED'))
    )
    if (relevant.length >= 2) {
      return { sourceMode: 'live', tokens: relevant }
    }
    throw new Error('Incomplete token response')
  } catch {
    return { sourceMode: 'snapshot', tokens: VERIFIED_INTENT_TOKENS }
  }
}

export async function fetchConfidentialIntentQuote(params: {
  readonly direction: 'zec-to-bsc' | 'bsc-to-zec'
  readonly originToken: IntentTokenInfo
  readonly destToken: IntentTokenInfo
  readonly humanAmount: string
  readonly recipientAddress: string
  readonly refundAddress: string
  readonly dry: boolean
  readonly confidentialityMode: 'stealth-recipient' | 'confidential-enclave'
}): Promise<{ readonly quote: LiveIntentQuote; readonly rawPayload: Record<string, unknown> }> {
  const atomic = toAtomicUnits(params.humanAmount, params.originToken.decimals)
  const deadline = new Date(Date.now() + 20 * 60 * 1000).toISOString()

  const requestBody: Record<string, unknown> = {
    dry: params.dry,
    swapType: 'EXACT_INPUT',
    slippageTolerance: 100,
    originAsset: params.originToken.assetId,
    depositType: 'ORIGIN_CHAIN',
    destinationAsset: params.destToken.assetId,
    amount: atomic,
    refundTo: params.refundAddress,
    refundType: 'ORIGIN_CHAIN',
    recipient: params.recipientAddress,
    recipientType: 'DESTINATION_CHAIN',
    deadline
  }

  try {
    const resp = await fetch(`${ONE_CLICK_BASE}/v0/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(9000)
    })

    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`)
    }

    const json = (await resp.json()) as {
      quote?: {
        amountInFormatted?: string
        amountInUsd?: string
        amountOutFormatted?: string
        amountOutUsd?: string
        minAmountOut?: string
        timeEstimate?: number
        depositAddress?: string
      }
    }

    if (!json.quote?.amountOutFormatted) {
      throw new Error('Malformed quote payload')
    }

    return {
      rawPayload: {
        ...requestBody,
        ...(params.confidentialityMode === 'confidential-enclave'
          ? { confidentiality: 'basic', settlementPolicy: 'eip5564-one-time-stealth' }
          : { settlementPolicy: 'eip5564-one-time-stealth' })
      },
      quote: {
        sourceMode: 'live',
        direction: params.direction,
        originAsset: params.originToken.assetId,
        destinationAsset: params.destToken.assetId,
        amountInFormatted: json.quote.amountInFormatted ?? params.humanAmount,
        amountInUsd: Number(json.quote.amountInUsd ?? 0).toFixed(2),
        amountOutFormatted: Number(json.quote.amountOutFormatted).toFixed(6),
        amountOutUsd: Number(json.quote.amountOutUsd ?? 0).toFixed(2),
        minAmountOut: json.quote.minAmountOut ?? '0',
        timeEstimateSec: json.quote.timeEstimate ?? 180,
        depositAddress: json.quote.depositAddress,
        recipientAddress: params.recipientAddress,
        confidentialityMode: params.confidentialityMode,
        fetchedAtUtc: new Date().toISOString()
      }
    }
  } catch {
    const baseline =
      params.direction === 'zec-to-bsc' ? VERIFIED_ZEC_TO_USDT_QUOTE : VERIFIED_BNB_TO_ZEC_QUOTE
    const inputNum = Math.max(Number(params.humanAmount) || 1, 0.0001)
    const estUsdIn = inputNum * params.originToken.price
    const estOut = params.destToken.price > 0 ? (estUsdIn * 0.994) / params.destToken.price : 0

    return {
      rawPayload: {
        ...requestBody,
        ...(params.confidentialityMode === 'confidential-enclave'
          ? { confidentiality: 'basic' }
          : {})
      },
      quote: {
        ...baseline,
        sourceMode: 'snapshot',
        originAsset: params.originToken.assetId,
        destinationAsset: params.destToken.assetId,
        amountInFormatted: params.humanAmount,
        amountInUsd: estUsdIn.toFixed(2),
        amountOutFormatted: estOut.toFixed(6),
        amountOutUsd: (estUsdIn * 0.994).toFixed(2),
        recipientAddress: params.recipientAddress,
        confidentialityMode: params.confidentialityMode
      }
    }
  }
}
