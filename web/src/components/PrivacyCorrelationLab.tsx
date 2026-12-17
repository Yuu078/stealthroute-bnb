import { useMemo, useState } from 'react'
import { AlertTriangle, ShieldCheck } from 'lucide-react'
import { assessCorrelationRisk } from '../lib/privacyGuard'

interface PrivacyCorrelationLabProps {
  readonly defaultBnbAmount: number
}

export function PrivacyCorrelationLab({ defaultBnbAmount }: PrivacyCorrelationLabProps) {
  const [totalBnbAmount, setTotalBnbAmount] = useState<number>(
    Number.isFinite(defaultBnbAmount) && defaultBnbAmount > 0 ? Number(defaultBnbAmount.toFixed(4)) : 1.8474
  )
  const [windowMinutes, setWindowMinutes] = useState<number>(30)
  const [splitCount, setSplitCount] = useState<number>(4)
  const [reuseAddress, setReuseAddress] = useState<boolean>(false)

  const assessment = useMemo(
    () =>
      assessCorrelationRisk({
        totalBnbAmount,
        settlementWindowMinutes: windowMinutes,
        reuseAddress,
        splitCount
      }),
    [totalBnbAmount, windowMinutes, reuseAddress, splitCount]
  )

  const svgW = 620
  const svgH = 230
  const padL = 44
  const padR = 16
  const padT = 18
  const padB = 34
  const plotW = svgW - padL - padR
  const plotH = svgH - padT - padB
  const maxMin = 120

  const buildPath = (key: 'singleTxRisk' | 'splitTxRisk') =>
    assessment.riskCurve
      .map((pt, idx) => {
        const x = padL + (pt.windowMinutes / maxMin) * plotW
        const y = padT + plotH - (pt[key] / 100) * plotH
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
      })
      .join(' ')

  return (
    <section className="panel" aria-labelledby="correlation-heading">
      <div className="panel-head">
        <div>
          <h2 id="correlation-heading" className="panel-title">
            BSC 3-Second Block Timing &amp; Amount Correlation Defense
          </h2>
          <p className="panel-desc">
            BNB Chain settles blocks every 3 seconds, exposing exact-value deposits and narrow
            timing windows to clustering heuristics. Model denomination splitting and block delays
            for <span className="mono">StealthRouteVault.batchShieldedSplit</span>.
          </p>
        </div>
      </div>

      <div className={reuseAddress || assessment.mitigatedRiskScore >= 55 ? 'alert-banner warn' : 'alert-banner'}>
        {reuseAddress || assessment.mitigatedRiskScore >= 55 ? (
          <AlertTriangle size={16} aria-hidden="true" />
        ) : (
          <ShieldCheck size={16} aria-hidden="true" />
        )}
        <span>
          Heuristic linkage risk drops from{' '}
          <strong className="mono">{assessment.baselineRiskScore}/100</strong> (single unsplit tx) to{' '}
          <strong className="mono">{assessment.mitigatedRiskScore}/100</strong> (-
          {assessment.riskReductionPct}% exposure) over {assessment.totalDelayBlocks.toLocaleString()}{' '}
          BSC blocks.
        </span>
      </div>

      <div className="two-col">
        <div className="sub-card">
          <div className="stat-grid">
            <div className="field-group">
              <label htmlFor="corr-bnb-input" className="field-label">
                Settlement Principal (BNB / equiv)
              </label>
              <input
                id="corr-bnb-input"
                type="number"
                className="text-input mono"
                min={0.05}
                max={250}
                step={0.05}
                value={totalBnbAmount}
                onChange={e => setTotalBnbAmount(Number(e.target.value))}
              />
            </div>

            <div className="field-group">
              <span className="field-label">Destination Mode</span>
              <div className="segmented">
                <button
                  type="button"
                  aria-pressed={!reuseAddress}
                  onClick={() => setReuseAddress(false)}
                >
                  Fresh EIP-5564
                </button>
                <button
                  type="button"
                  aria-pressed={reuseAddress}
                  onClick={() => setReuseAddress(true)}
                >
                  Reused EOA
                </button>
              </div>
            </div>
          </div>

          <div className="field-group">
            <div className="field-row">
              <label htmlFor="split-slider" className="field-label">
                Commitment Tranche Split Count
              </label>
              <span className="mono">{splitCount} commitments</span>
            </div>
            <input
              id="split-slider"
              type="range"
              min={1}
              max={6}
              step={1}
              value={splitCount}
              onChange={e => setSplitCount(Number(e.target.value))}
            />
          </div>

          <div className="field-group">
            <div className="field-row">
              <label htmlFor="window-slider" className="field-label">
                Claim Execution Window
              </label>
              <span className="mono">
                {windowMinutes} min ({assessment.totalDelayBlocks} BSC blocks)
              </span>
            </div>
            <input
              id="window-slider"
              type="range"
              min={2}
              max={120}
              step={2}
              value={windowMinutes}
              onChange={e => setWindowMinutes(Number(e.target.value))}
            />
          </div>

          <div className="ledger-table-wrap">
            <table className="ledger">
              <thead>
                <tr>
                  <th>Tranche</th>
                  <th className="num">Amount (BNB)</th>
                  <th className="num">Block Offset (3s)</th>
                  <th>Denomination Profile</th>
                </tr>
              </thead>
              <tbody>
                {assessment.tranches.map(t => (
                  <tr key={t.index}>
                    <td className="mono">#{t.index}</td>
                    <td className="num">{t.amountBnb.toFixed(4)} BNB</td>
                    <td className="num">
                      +{t.suggestedDelayBlocks} blk (~{Math.round(t.suggestedDelaySeconds / 60)}m)
                    </td>
                    <td>{t.isStandardDenom ? 'Standard Anonymity Tier' : 'Residual Remainder'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="sub-card">
          <div className="field-row">
            <strong>Linkage Risk vs. Settlement Window (3s BSC Finality)</strong>
            <span className="mono" style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
              Red: Naive Single Tx | Blue: Stealth Split
            </span>
          </div>

          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            width="100%"
            role="img"
            aria-label="Correlation risk across settlement time windows"
          >
            {[0, 25, 50, 75, 100].map(tick => {
              const y = padT + plotH - (tick / 100) * plotH
              return (
                <g key={tick}>
                  <line x1={padL} x2={svgW - padR} y1={y} y2={y} stroke="#E2E8F0" strokeWidth="1" />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="11"
                    fill="#475569"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {tick}
                  </text>
                </g>
              )
            })}

            <line x1={padL} x2={padL} y1={padT} y2={padT + plotH} stroke="#94A3B8" strokeWidth="1" />
            <line
              x1={padL}
              x2={svgW - padR}
              y1={padT + plotH}
              y2={padT + plotH}
              stroke="#94A3B8"
              strokeWidth="1"
            />

            <path d={buildPath('singleTxRisk')} fill="none" stroke="#B91C1C" strokeWidth="2.2" />
            <path d={buildPath('splitTxRisk')} fill="none" stroke="#0B4F6C" strokeWidth="2.6" />

            <line
              x1={padL + (windowMinutes / maxMin) * plotW}
              x2={padL + (windowMinutes / maxMin) * plotW}
              y1={padT}
              y2={padT + plotH}
              stroke="#0F766E"
              strokeDasharray="4 4"
              strokeWidth="1.5"
            />

            <text
              x={padL + plotW / 2}
              y={svgH - 6}
              textAnchor="middle"
              fontSize="12"
              fill="#475569"
              fontFamily="IBM Plex Sans, sans-serif"
            >
              Staggered Claim Window (Minutes on BNB Smart Chain)
            </text>
          </svg>
        </div>
      </div>
    </section>
  )
}
