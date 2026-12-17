export interface CorrelationInputs {
  readonly totalBnbAmount: number
  readonly settlementWindowMinutes: number
  readonly reuseAddress: boolean
  readonly splitCount: number
}

export interface SplitTranche {
  readonly index: number
  readonly amountBnb: number
  readonly suggestedDelayBlocks: number
  readonly suggestedDelaySeconds: number
  readonly isStandardDenom: boolean
}

export interface CorrelationAssessment {
  readonly baselineRiskScore: number // 0..100 without StealthRoute splitting
  readonly mitigatedRiskScore: number // 0..100 after stealth + denomination split + block stagger
  readonly riskReductionPct: number
  readonly bscBlockTimeSec: number
  readonly totalDelayBlocks: number
  readonly tranches: readonly SplitTranche[]
  readonly riskCurve: readonly { readonly windowMinutes: number; readonly singleTxRisk: number; readonly splitTxRisk: number }[]
}

export const BSC_BLOCK_TIME_SEC = 3
const STANDARD_DENOMS = [5, 2, 1, 0.5, 0.25, 0.1, 0.05] as const

/**
 * Deterministic timing & amount fingerprinting estimator for 3-second BNB Chain finality.
 * Captures three heuristics used by BscScan clustering engines:
 * 1. Exact non-round decimal uniqueness (e.g., 1.84739 BNB deposit matches ~1.841 BNB withdrawal).
 * 2. Narrow block proximity on 3s block intervals.
 * 3. Destination address reuse vs single-use EIP-5564 stealth addresses.
 */
export function assessCorrelationRisk(inputs: CorrelationInputs): CorrelationAssessment {
  const amount = Math.max(0.01, Number.isFinite(inputs.totalBnbAmount) ? inputs.totalBnbAmount : 1)
  const windowMins = Math.max(1, Math.min(180, inputs.settlementWindowMinutes))
  const splitCount = Math.max(1, Math.min(6, Math.round(inputs.splitCount)))

  const isCleanDenom = STANDARD_DENOMS.some(d => Math.abs(amount - d) < 1e-6)
  const amountEntropyPenalty = isCleanDenom ? 18 : 42

  const computeTimingPenalty = (mins: number) => Math.max(8, Math.round(38 * Math.exp(-mins / 22)))
  const reusePenalty = inputs.reuseAddress ? 20 : 0

  const baselineRiskScore = Math.min(
    99,
    amountEntropyPenalty + computeTimingPenalty(2) + 20 // un-split cross-chain settlement defaults to ~2 min window
  )

  const tranches = buildDenominationSplit(amount, splitCount, windowMins)
  const avgStandardHit = tranches.filter(t => t.isStandardDenom).length / tranches.length
  const mitigatedAmountPenalty = Math.round(amountEntropyPenalty * (1 - 0.65 * avgStandardHit))
  const mitigatedTimingPenalty = Math.round(computeTimingPenalty(windowMins) / Math.max(1, Math.sqrt(splitCount)))
  const mitigatedRiskScore = Math.min(
    95,
    Math.max(4, mitigatedAmountPenalty + mitigatedTimingPenalty + reusePenalty)
  )

  const riskReductionPct =
    baselineRiskScore > 0
      ? Math.max(0, Math.round(((baselineRiskScore - mitigatedRiskScore) / baselineRiskScore) * 100))
      : 0

  const riskCurve = [1, 5, 10, 20, 30, 45, 60, 90, 120].map(m => ({
    windowMinutes: m,
    singleTxRisk: Math.min(99, amountEntropyPenalty + computeTimingPenalty(m) + reusePenalty),
    splitTxRisk: Math.min(
      95,
      Math.max(4, mitigatedAmountPenalty + Math.round(computeTimingPenalty(m) / Math.sqrt(splitCount)) + reusePenalty)
    )
  }))

  return {
    baselineRiskScore,
    mitigatedRiskScore,
    riskReductionPct,
    bscBlockTimeSec: BSC_BLOCK_TIME_SEC,
    totalDelayBlocks: Math.round((windowMins * 60) / BSC_BLOCK_TIME_SEC),
    tranches,
    riskCurve
  }
}

export function buildDenominationSplit(
  totalAmount: number,
  splitCount: number,
  windowMinutes: number
): readonly SplitTranche[] {
  const count = Math.max(1, Math.min(6, Math.round(splitCount)))
  const totalBlocks = Math.max(count * 5, Math.round((windowMinutes * 60) / BSC_BLOCK_TIME_SEC))

  if (count === 1) {
    const isStd = STANDARD_DENOMS.some(d => Math.abs(totalAmount - d) < 1e-6)
    return [
      {
        index: 1,
        amountBnb: Number(totalAmount.toFixed(6)),
        suggestedDelayBlocks: totalBlocks,
        suggestedDelaySeconds: totalBlocks * BSC_BLOCK_TIME_SEC,
        isStandardDenom: isStd
      }
    ]
  }

  // Partition into standard-like rounded tranches leaving exact remainder in final tranche
  const amounts: number[] = []
  let remaining = totalAmount
  for (let i = 0; i < count - 1; i++) {
    const targetSlice = remaining / (count - i)
    const snapped =
      STANDARD_DENOMS.find(d => d <= targetSlice * 1.1 && d < remaining * 0.85) ??
      Number((targetSlice * 0.92).toFixed(2))
    const actual = Math.max(0.01, Math.min(remaining * 0.8, snapped))
    amounts.push(Number(actual.toFixed(6)))
    remaining -= actual
  }
  amounts.push(Number(Math.max(0, remaining).toFixed(6)))

  // Fix floating point residue so sum === totalAmount exactly within 6 decimals
  const sumSoFar = amounts.reduce((a, b) => a + b, 0)
  amounts[amounts.length - 1] = Number((amounts[amounts.length - 1] + (totalAmount - sumSoFar)).toFixed(6))

  let cumulativeBlocks = 0
  return amounts.map((amt, idx) => {
    const stepBlocks = Math.max(4, Math.round((totalBlocks / count) * (0.75 + 0.5 * ((idx % 2) === 0 ? 1 : 0.6))))
    cumulativeBlocks += stepBlocks
    const isStd = STANDARD_DENOMS.some(d => Math.abs(amt - d) < 1e-6)
    return {
      index: idx + 1,
      amountBnb: amt,
      suggestedDelayBlocks: cumulativeBlocks,
      suggestedDelaySeconds: cumulativeBlocks * BSC_BLOCK_TIME_SEC,
      isStandardDenom: isStd
    }
  })
}
