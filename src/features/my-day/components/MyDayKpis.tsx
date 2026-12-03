// MD-003: the 4 portfolio indicators.
// MD-003-HOTFIX2: attainment, pace and daily gap compare the revenue of
// every brand (with and without quota) against the total quota, as the
// server computes them.

import {
  CalendarClock,
  Gauge,
  Target,
  TrendingUp,
} from 'lucide-react'

import {
  KpiCard,
  type KpiCardTone,
} from '../../../components/business/kpi'

import type {
  MyDayPeriodStatus,
  MyDayPortfolio,
  MyDayWorkingDays,
} from '../api/myDayTypes'

import {
  expectedProgress,
  formatMoney,
  formatPercent,
} from '../format/myDayFormat'

import {
  paceTone,
  type PaceTone,
} from '../format/myDayLabels'

import {
  includedProjectsLine,
} from '../format/salesBreakdownText'

import {
  targetScopeNote,
} from '../format/myDaySummary'

import {
  ForecastCompositionDetail,
} from '../../forecast/components/ForecastComposition'

import {
  ProjectsLink,
} from '../../projects/components/ProjectsLink'

import {
  CLOSE_LABEL,
  NEEDED_DAILY_LABEL,
  closeCalendar,
  neededDailySubtitle,
} from '../../forecast/format/forecastFormat'

const PACE_KPI_TONES: Record<PaceTone, KpiCardTone> = {
  green: 'emerald',
  amber: 'amber',
  red: 'rose',
  none: 'slate',
}

interface MyDayKpisProps {
  portfolio: MyDayPortfolio
  workingDays: MyDayWorkingDays | null | undefined
  periodStatus: MyDayPeriodStatus | null | undefined
  // PRJ-001B: "Ver proyectos del mes" (the month and the view of Mi día), next to "Cómo se calcula".
  projectsHref?: string | null
}

export function MyDayKpis({
  portfolio,
  workingDays,
  periodStatus,
  projectsHref = null,
}: MyDayKpisProps) {
  const expected = expectedProgress(workingDays, periodStatus)
  const remaining = periodStatus === 'open' && workingDays
    ? workingDays.remaining
    : null

  return (
    <section aria-label="Indicadores del mes" className="flex flex-col gap-2">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon={TrendingUp}
          tone="blue"
          title="Venta del mes"
          value={formatMoney(portfolio.revenue)}
          subtitle={[`Cuota ${formatMoney(portfolio.target)}`, includedProjectsLine(portfolio.salesBreakdown)]
            .filter((part): part is string => part !== null)
            .join(' · ')}
        />

        <KpiCard
          icon={Target}
          tone="violet"
          title="Avance"
          value={formatPercent(portfolio.attainment)}
          subtitle={`Esperado a la fecha ${formatPercent(expected)}`}
        />

        <KpiCard
          icon={Gauge}
          tone={PACE_KPI_TONES[paceTone(portfolio.projectedAttainment)]}
          title={CLOSE_LABEL}
          value={formatMoney(portfolio.projectedRevenue)}
          subtitle={`${formatPercent(portfolio.projectedAttainment)} de la cuota`}
        />

        <KpiCard
          icon={CalendarClock}
          tone="amber"
          title={NEEDED_DAILY_LABEL}
          value={formatMoney(portfolio.dailyGap)}
          subtitle={neededDailySubtitle(portfolio.dailyGapStatus, remaining)}
        />
      </div>

      <p data-my-day-target-note="true" className="text-xs text-slate-500">
        {targetScopeNote(portfolio)}
      </p>

      <ForecastCompositionDetail parts={portfolio.forecast} calendar={closeCalendar(periodStatus, workingDays)} />

      {projectsHref ? <ProjectsLink href={projectsHref} /> : null}
    </section>
  )
}
