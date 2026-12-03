// MB-002: texts and pure helpers of the Pronóstico screens (Spanish; amounts
// without cents; a missing value is "—", never 0).

import {
  EMPTY_VALUE,
  formatInteger,
  formatMoney,
} from '../../my-day/format/myDayFormat'

import type {
  ForecastConfidenceLevel,
  ForecastContribution,
  ForecastPeriodStatus,
  ForecastView,
} from '../api/forecastTypes'

export const FORECAST_TITLE = 'Pronóstico'
export const CLOSE_LABEL = 'Cierre del mes'

/** The rule of the close, in the words of the PM. */
export const CLOSE_RULE_NOTE =
  'Cierre del mes = venta real + ritmo sin proyectos × días hábiles restantes + proyectos 05–06 ponderados por etapa.'

// MB-002-HOTFIX1: ONE label and ONE rule for the daily sales needed, in every screen.
export const NEEDED_DAILY_LABEL = 'Venta diaria necesaria'

export const NEEDED_DAILY_NOTE =
  'Venta diaria necesaria = (cuota − venta real) ÷ días hábiles restantes: el total diario para llegar al 100 % de la cuota. No resta los proyectos por facturar; su facturación se suma a la diaria. Mes cerrado o sin cuota: —; cuota alcanzada: cero, con la leyenda «Cuota alcanzada».'

export type NeededDailyStatus = 'needed' | 'reached' | 'closed' | 'no-target' | 'no-days'

export const SCENARIOS_NOTE =
  'Los escenarios mueven solo lo que aún no ocurre (ritmo restante y proyectos ponderados); la venta real no cambia.'

export const COST_HIDDEN_NOTE =
  'No tienes acceso a costos de esta marca: la utilidad bruta no se muestra.'

export const COST_HIDDEN_PORTFOLIO_NOTE =
  'No tienes acceso a costos de alguna de las marcas incluidas: la utilidad bruta no se muestra.'

/** The only stage probabilities: fixed by the rule (not the file's closing probability). */
export function stageRuleNote(stageProbabilities: Record<string, number> | null | undefined): string {
  const stage06 = stageProbabilities?.['06']
  const stage05 = stageProbabilities?.['05']

  if (typeof stage06 !== 'number' || typeof stage05 !== 'number') {
    return 'Etapa 06 y etapa 05 ponderadas por etapa.'
  }

  return `Ponderación por etapa: 06 = ${Math.round(stage06 * 100)} %, 05 = ${Math.round(stage05 * 100)} %.`
}

export const CONFIDENCE_LABELS: Record<ForecastConfidenceLevel, string> = {
  high: 'Alta',
  medium: 'Media',
  low: 'Baja',
}

export const CONFIDENCE_CLASSES: Record<ForecastConfidenceLevel, string> = {
  high: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  medium: 'border-amber-200 bg-amber-50 text-amber-700',
  low: 'border-slate-200 bg-slate-50 text-slate-600',
}

export function confidenceLabel(level: ForecastConfidenceLevel | null | undefined): string {
  return level ? CONFIDENCE_LABELS[level] ?? EMPTY_VALUE : EMPTY_VALUE
}

export const SCENARIO_LABELS = {
  conservative: 'Conservador',
  expected: 'Esperado',
  accelerated: 'Acelerado',
} as const

export const CONTRIBUTION_LABELS: Record<ForecastContribution, string> = {
  included: 'Entra al cierre',
  opportunity: 'Oportunidad: fuera del cierre',
  'no-projects-import': 'Sin carga de proyectos: no se suma',
  'no-remaining-days': 'Sin días hábiles restantes: no se suma',
  'invalid-amount': 'Monto no válido: no se suma',
  'missing-rate': 'Sin tipo de cambio: no se suma',
  'missing-currency': 'Sin moneda: no se suma',
  'no-probability': 'Sin etapa válida: no se suma',
}

export function contributionLabel(value: ForecastContribution | null | undefined): string {
  return value ? CONTRIBUTION_LABELS[value] ?? EMPTY_VALUE : EMPTY_VALUE
}

const REASONS: Record<string, string> = {
  'no-brand-assignments': 'No tienes marcas asignadas.',
  'no-sales-data': 'No hay ventas cargadas.',
}

/** Message of a server reason; null when there is none. */
export function forecastReasonMessage(reason: string | null | undefined): string | null {
  return reason ? REASONS[reason] ?? 'Sin datos para mostrar.' : null
}

export function viewTitle(view: ForecastView): string {
  return view === 'all' ? 'Todas las marcas' : 'Mis marcas'
}

/** What a close is made of (every part is an amount or null). */
export interface CloseParts {
  transactional: number
  project: number
  dailyPace: number | null
  paceRemaining: number
  pipelineWeighted: number
  close: number | null
}

/** The month of the close: its status and its business days. */
export interface CloseCalendar {
  periodStatus: ForecastPeriodStatus | null | undefined
  remaining: number | null | undefined
  elapsed: number | null | undefined
}

/** Builds the calendar of a close from a response (status and working days). */
export function closeCalendar(
  periodStatus: ForecastPeriodStatus | null | undefined,
  workingDays: { remaining: number, elapsed: number } | null | undefined,
): CloseCalendar {
  return {
    periodStatus,
    remaining: workingDays?.remaining,
    elapsed: workingDays?.elapsed,
  }
}

export const PACE_CLOSED = 'Mes cerrado'
export const PACE_NO_REMAINING_DAYS = 'Sin días hábiles restantes'
export const PACE_NO_ELAPSED_DAYS = 'Aún no hay días hábiles transcurridos'

/**
 * Detail of "Ritmo restante": why there is no pace to project (closed month, no
 * business days left, none elapsed yet) or the pace and the days it multiplies.
 */
export function paceDetailText(
  parts: Pick<CloseParts, 'dailyPace'>,
  calendar?: CloseCalendar | null,
): string {
  if (calendar?.periodStatus === 'closed') {
    return PACE_CLOSED
  }

  if (calendar?.periodStatus === 'after-cutoff') {
    return 'Mes posterior al corte de datos'
  }

  if (calendar?.periodStatus === 'open' && calendar.remaining === 0) {
    return PACE_NO_REMAINING_DAYS
  }

  if (calendar?.periodStatus === 'open' && calendar.elapsed === 0) {
    return PACE_NO_ELAPSED_DAYS
  }

  if (parts.dailyPace === null) {
    return PACE_NO_ELAPSED_DAYS
  }

  const remaining = calendar?.remaining

  return typeof remaining === 'number'
    ? `${formatMoney(parts.dailyPace)} por día × ${formatInteger(remaining)} ${remaining === 1 ? 'día hábil restante' : 'días hábiles restantes'}`
    : `${formatMoney(parts.dailyPace)} por día hábil`
}

export interface CompositionLine {
  key: 'real' | 'pace' | 'projects'
  label: string
  value: number
  detail: string
}

/**
 * The three parts of the close: real sales (what is already billed, the
 * transactional part plus the projects billed), the pace of the days left (only
 * transactional sales: the projects are not projected) and the projects 05–06
 * weighted by stage.
 */
export function compositionLines(
  parts: CloseParts,
  calendar?: CloseCalendar | null,
): CompositionLine[] {
  const paceDetail = paceDetailText(parts, calendar)

  return [
    {
      key: 'real',
      label: 'Venta real',
      value: parts.transactional + parts.project,
      detail: `${formatMoney(parts.transactional)} de ventas sin proyectos + ${formatMoney(parts.project)} de proyectos facturados`,
    },
    {
      key: 'pace',
      label: 'Ritmo restante',
      value: parts.paceRemaining,
      detail: paceDetail,
    },
    {
      key: 'projects',
      label: 'Proyectos 05–06 ponderados',
      value: parts.pipelineWeighted,
      detail: 'Lo que falta por facturar de los proyectos del mes, por probabilidad de la etapa',
    },
  ]
}

/** One line for a tooltip: "Venta real $X + ritmo $Y + proyectos $Z = $C". */
export function compositionText(parts: CloseParts | null | undefined): string {
  if (!parts || parts.close === null) {
    return 'Sin cierre: no hay ritmo para proyectar.'
  }

  return `Venta real ${formatMoney(parts.transactional + parts.project)} + ritmo restante ${formatMoney(parts.paceRemaining)} + proyectos 05–06 ponderados ${formatMoney(parts.pipelineWeighted)} = ${formatMoney(parts.close)}`
}

/** "±10 %": the spread of the scenarios. */
export function spreadText(spread: number | null | undefined): string {
  return typeof spread === 'number' && Number.isFinite(spread)
    ? `±${Math.round(spread * 100)} %`
    : EMPTY_VALUE
}

/**
 * Daily sales needed; "—" when there is no quota or the month is closed, "$0" once the quota is reached (with the
 * status, "$0 · Cuota alcanzada").
 */
export function neededDailyText(
  value: number | null | undefined,
  status?: NeededDailyStatus | null,
): string {
  return status === 'reached'
    ? `${formatMoney(value)} · Cuota alcanzada`
    : formatMoney(value)
}

/** The line under the daily sales needed: why there is no number, or how many business days are left. */
export function neededDailySubtitle(
  status: NeededDailyStatus | null | undefined,
  remaining: number | null,
): string {
  if (status === 'reached') {
    return 'Cuota alcanzada'
  }

  if (status === 'closed') {
    return 'Mes cerrado'
  }

  if (status === 'no-target') {
    return 'Sin cuota'
  }

  return remaining === null
    ? 'Sin días hábiles restantes'
    : `${formatInteger(remaining)} ${remaining === 1 ? 'día hábil restante' : 'días hábiles restantes'}`
}

/** Probability of the stage as "80 %"; "—" without one. */
export function probabilityText(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? `${Math.round(value * 100)} %`
    : EMPTY_VALUE
}

export function exportFileName(view: ForecastView, period: string | null): string {
  return `pronostico-${view === 'all' ? 'todas' : 'mis-marcas'}-${period ?? 'sin-periodo'}.xlsx`
}
