// MB-002, block a: the close of the month of a portfolio or of one brand, with
// its composition, the three scenarios and the attainment, gap and daily sales
// needed against the quota.

import {
  CalendarClock,
  Gauge,
  Target,
  TrendingDown,
} from 'lucide-react'

import {
  KpiCard,
  type KpiCardTone,
} from '../../../components/business/kpi'

import type {
  MyDayPeriodStatus,
  MyDayWorkingDays,
} from '../../my-day/api/myDayTypes'

import {
  MyDayBlock,
} from '../../my-day/components/MyDayBlock'

import {
  formatInteger,
  formatMoney,
  formatPercent,
} from '../../my-day/format/myDayFormat'

import {
  paceTone,
  type PaceTone,
} from '../../my-day/format/myDayLabels'

import type {
  ForecastClose,
} from '../api/forecastTypes'

import {
  CLOSE_LABEL,
  CLOSE_RULE_NOTE,
  COST_HIDDEN_NOTE,
  COST_HIDDEN_PORTFOLIO_NOTE,
  CONFIDENCE_CLASSES,
  SCENARIO_LABELS,
  closeCalendar,
  SCENARIOS_NOTE,
  confidenceLabel,
  neededDailyText,
  spreadText,
  stageRuleNote,
} from '../format/forecastFormat'

import {
  ForecastCompositionTable,
} from './ForecastComposition'

const TONES: Record<PaceTone, KpiCardTone> = {
  green: 'emerald',
  amber: 'amber',
  red: 'rose',
  none: 'slate',
}

interface ForecastClosePanelProps {
  title: string
  subtitle?: string
  close: ForecastClose
  periodStatus: MyDayPeriodStatus | null | undefined
  workingDays: MyDayWorkingDays | null | undefined
  scope: 'brand' | 'portfolio'
  stageProbabilities?: Record<string, number> | null
}

function statusNote(
  periodStatus: MyDayPeriodStatus | null | undefined,
  close: ForecastClose,
): string | null {
  if (periodStatus === 'closed') {
    return 'Mes cerrado: el cierre es la venta real.'
  }

  if (periodStatus === 'after-cutoff') {
    return 'Mes posterior al corte de datos: no hay venta para proyectar.'
  }

  return close.close === null
    ? 'Sin cierre: aún no hay días hábiles transcurridos para calcular el ritmo.'
    : null
}

export function ForecastClosePanel({
  title,
  subtitle,
  close,
  periodStatus,
  workingDays,
  scope,
  stageProbabilities,
}: ForecastClosePanelProps) {
  const tone = TONES[paceTone(close.attainment)]
  const remaining = periodStatus === 'open' && workingDays ? workingDays.remaining : null
  const note = statusNote(periodStatus, close)

  return (
    <MyDayBlock
      title={title}
      subtitle={subtitle}
      note={CLOSE_RULE_NOTE}
      warnings={[close.costHidden ? (scope === 'portfolio' ? COST_HIDDEN_PORTFOLIO_NOTE : COST_HIDDEN_NOTE) : null]}
      status="ready"
    >
      <div data-forecast-close-panel="true" className="flex flex-col gap-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard
            icon={Gauge}
            tone={tone}
            title={CLOSE_LABEL}
            value={formatMoney(close.close)}
            subtitle={`Venta real ${formatMoney(close.revenue)}`}
          />

          <KpiCard
            icon={Target}
            tone={tone}
            title="Cumplimiento"
            value={formatPercent(close.attainment)}
            subtitle={`Cuota ${formatMoney(close.target)}`}
          />

          <KpiCard
            icon={TrendingDown}
            tone="amber"
            title="Brecha"
            value={formatMoney(close.gap)}
            subtitle="Cuota − cierre del mes"
          />

          <KpiCard
            icon={CalendarClock}
            tone="blue"
            title="Venta diaria necesaria"
            value={neededDailyText(close.neededDaily)}
            subtitle={remaining === null
              ? 'Sin días hábiles restantes'
              : `${formatInteger(remaining)} ${remaining === 1 ? 'día hábil restante' : 'días hábiles restantes'}`}
          />
        </div>

        {note ? (
          <p data-forecast-status-note="true" className="text-sm text-slate-600">
            {note}
          </p>
        ) : null}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section aria-label="Composición del cierre">
            <h3 className="mb-2 text-sm font-semibold text-slate-900">
              Composición del cierre
            </h3>

            <ForecastCompositionTable parts={close} calendar={closeCalendar(periodStatus, workingDays)} />

            <p className="mt-2 text-xs text-slate-500">
              {stageRuleNote(stageProbabilities)}
            </p>
          </section>

          <section aria-label="Escenarios">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Escenarios
              </h3>

              <span
                data-forecast-confidence={close.confidence.level}
                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${CONFIDENCE_CLASSES[close.confidence.level]}`}
              >
                Confianza {confidenceLabel(close.confidence.level).toLowerCase()} · rango {spreadText(close.spread)}
              </span>
            </div>

            <ul className="grid grid-cols-3 gap-2">
              {(['conservative', 'expected', 'accelerated'] as const).map((key) => (
                <li
                  key={key}
                  data-forecast-scenario={key}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                >
                  <p className="text-xs font-medium text-slate-500">{SCENARIO_LABELS[key]}</p>
                  <p className="text-base font-semibold tabular-nums text-slate-950">
                    {formatMoney(close.scenarios[key].revenue)}
                  </p>
                  <p className="text-xs tabular-nums text-slate-500">
                    {formatPercent(close.scenarios[key].attainment)} de la cuota
                  </p>
                </li>
              ))}
            </ul>

            <p className="mt-2 text-xs text-slate-500">
              {SCENARIOS_NOTE}
            </p>
          </section>
        </div>

        {close.costHidden ? null : (
          <p data-forecast-gross-profit="true" className="text-sm text-slate-600">
            Utilidad bruta: real {formatMoney(close.grossProfit?.actual)} · proyectada al cierre {formatMoney(close.grossProfit?.projected)}
            <span className="text-xs text-slate-500"> (con venta real y ritmo sin proyectos; los proyectos por facturar no estiman utilidad)</span>
          </p>
        )}
      </div>
    </MyDayBlock>
  )
}
