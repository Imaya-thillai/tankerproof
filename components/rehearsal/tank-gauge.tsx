'use client'

import { MonoLabel } from '@/components/controls'
import { clamp } from '@/lib/calc'
import { formatCm, formatMetres } from '@/lib/format'
import { cn } from '@/lib/utils'

const SCALE_MAX_CM = 200
const INNER = { x: 88, y: 22, w: 252, h: 182 }
const BASE_Y = INNER.y + INNER.h
const PX_PER_CM = INNER.h / SCALE_MAX_CM
const RULER_X = 60

function yFor(cm: number): number {
  return BASE_Y - clamp(cm, 0, SCALE_MAX_CM) * PX_PER_CM
}

function waterPath(levelCm: number, wavePhase: number, amplitude: number): string {
  const top = yFor(levelCm)
  const points: string[] = []
  for (let x = INNER.x; x <= INNER.x + INNER.w; x += 12) {
    const y = top + Math.sin(wavePhase + (x - INNER.x) / 26) * amplitude
    points.push(`${x} ${y.toFixed(2)}`)
  }
  return `M${points.join(' L')} L${INNER.x + INNER.w} ${BASE_Y} L${INNER.x} ${BASE_Y} Z`
}

interface TankGaugeProps {
  lengthM: number
  widthM: number
  beforeCm: number
  afterCm: number
  /** Animated water height in cm. */
  levelCm: number
  running: boolean
  clockMs: number
  phase: string
}

export function TankGauge({
  lengthM,
  widthM,
  beforeCm,
  afterCm,
  levelCm,
  running,
  clockMs,
  phase,
}: TankGaugeProps) {
  const wavePhase = running ? clockMs / 240 : 0
  const amplitude = running ? 2 : 0
  const shownLevel = clamp(levelCm, 0, SCALE_MAX_CM)
  const surfaceY = yFor(shownLevel)
  const beforeY = yFor(beforeCm)
  const beforeLabelY = beforeY - 17 < 6 ? beforeY + 5 : beforeY - 17

  return (
    <section className="border border-border bg-card text-card-foreground" aria-label="Tank level drawing">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <MonoLabel className="text-foreground">Tank · side view</MonoLabel>
          <span className="font-mono text-[10px] text-muted-foreground">
            {formatMetres(lengthM)} × {formatMetres(widthM)} · 0–200 cm scale
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className={cn('size-1.5 rounded-full', running ? 'animate-pulse bg-primary motion-reduce:animate-none' : 'bg-border')}
          />
          <span className="font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase">{phase}</span>
          <span className="tabular font-mono text-base leading-none font-semibold text-primary">
            {Math.round(shownLevel)} cm
          </span>
        </div>
      </div>

      <div className="px-2 pt-2 pb-1">
        <svg
          viewBox="0 0 360 226"
          className="h-auto w-full"
          role="img"
          aria-label={`Tank cross-section: ${formatMetres(lengthM)} by ${formatMetres(widthM)}, before reading ${formatCm(beforeCm)}, after reading ${formatCm(afterCm)}, water currently at ${Math.round(shownLevel)} cm.`}
        >
          <defs>
            <clipPath id="tank-inner-clip">
              <rect x={INNER.x} y={INNER.y} width={INNER.w} height={INNER.h} />
            </clipPath>
          </defs>

          {/* Ruler */}
          <g>
            <line x1={RULER_X} x2={RULER_X} y1={yFor(0)} y2={yFor(SCALE_MAX_CM)} className="stroke-foreground/70" strokeWidth="1" />
            {Array.from({ length: 21 }, (_, index) => index * 10).map((cm) => {
              const major = cm % 50 === 0
              const y = yFor(cm)
              return (
                <g key={cm}>
                  <line
                    x1={RULER_X}
                    x2={RULER_X + (major ? 13 : 6)}
                    y1={y}
                    y2={y}
                    className="stroke-foreground/70"
                    strokeWidth={major ? 1.2 : 0.8}
                  />
                  {major ? (
                    <text x={RULER_X - 7} y={y + 3} textAnchor="end" fontSize="9" className="fill-muted-foreground font-mono">
                      {cm}
                    </text>
                  ) : null}
                </g>
              )
            })}
            <text x={RULER_X + 13} y={12} textAnchor="end" fontSize="8" className="fill-muted-foreground font-mono">
              cm
            </text>
          </g>

          {/* Tank shell */}
          <rect x="80" y="16" width="268" height="194" fill="var(--background)" className="stroke-foreground" strokeWidth="1.6" />
          <rect x={INNER.x} y={INNER.y} width={INNER.w} height={INNER.h} fill="none" className="stroke-border" strokeWidth="1" />

          {/* Water */}
          <g clipPath="url(#tank-inner-clip)">
            <path d={waterPath(shownLevel, wavePhase, amplitude)} fill="var(--primary)" />
            {/* Surface highlight */}
            <line
              x1={INNER.x}
              x2={INNER.x + INNER.w}
              y1={surfaceY}
              y2={surfaceY}
              className="stroke-primary-foreground/60"
              strokeWidth="0.8"
              opacity="0.5"
            />
          </g>

          {/* BEFORE reference */}
          <g>
            <line
              x1={INNER.x}
              x2={INNER.x + INNER.w}
              y1={beforeY}
              y2={beforeY}
              className="stroke-foreground/70"
              strokeWidth="1"
              strokeDasharray="4 4"
            />
            <rect x={INNER.x + INNER.w - 74} y={beforeLabelY} width="70" height="12" fill="var(--card)" className="stroke-border" strokeWidth="0.8" />
            <text
              x={INNER.x + INNER.w - 39}
              y={beforeLabelY + 8.5}
              textAnchor="middle"
              fontSize="8"
              className="fill-foreground font-mono"
              style={{ letterSpacing: '0.08em' }}
            >
              BEFORE {beforeCm}
            </text>
          </g>

          {/* Live surface pointer */}
          <polygon
            points={`${INNER.x + INNER.w + 3},${surfaceY} ${INNER.x + INNER.w + 11},${surfaceY - 5} ${INNER.x + INNER.w + 11},${surfaceY + 5}`}
            fill="var(--primary)"
          />
        </svg>
      </div>
    </section>
  )
}
