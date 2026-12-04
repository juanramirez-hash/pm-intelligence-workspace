// PR-001C: texts and tones of "Calidad de producto". No rule lives here: the gate, the coverage, the cards and the exceptions come from the
// server (server/services/productQualityRules.js), and so do the thresholds of the gate, which this file only WRITES (it never repeats them).

import type {
  QualityGateRule,
  QualityGateStatus,
  QualityReason,
  QualityRequest,
  QualityRules,
} from '../api/qualityTypes'

export const QUALITY_PAGE_SIZE = 50

export const GATE_LABELS: Record<QualityGateStatus, string> = {
  passed: 'Gate aprobado',
  warning: 'Gate condicionado',
  failed: 'Gate bloqueado',
  not_available: 'Sin diagnóstico',
}

export const GATE_TONES: Record<QualityGateStatus, string> = {
  passed: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  warning: 'border-amber-200 bg-amber-50 text-amber-800',
  failed: 'border-red-200 bg-red-50 text-red-800',
  not_available: 'border-slate-200 bg-slate-50 text-slate-700',
}

/** "90 %" from the ratio of the rule (0.9). */
export const thresholdPercent = (ratio: number): string => `${Math.round(ratio * 1000) / 10} %`

const ruleText = (rule: QualityGateRule) =>
  `filas conciliadas ≥ ${thresholdPercent(rule.minimumRowCoverage)} y valor ≥ ${thresholdPercent(rule.minimumValueCoverage)}`

/** The three levels of the gate written from the thresholds of the server: what the screen shows next to the status. */
export function gateRuleLines(rules: QualityRules): Array<{ status: QualityGateStatus, label: string, text: string }> {
  return [
    { status: 'passed', label: 'Aprobado', text: ruleText(rules.gate.approved) },
    { status: 'warning', label: 'Condicionado', text: ruleText(rules.gate.conditioned) },
    { status: 'failed', label: 'Bloqueado', text: 'por debajo del nivel condicionado' },
  ]
}

/** "91.0%": the coverage as the old screen showed it. */
export const formatCoverage = (value: number): string => `${(value * 100).toFixed(1)}%`

export const formatInteger = (value: number): string => new Intl.NumberFormat('es-MX').format(value)

export const formatCurrency = (value: number): string =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(value)

export const CARD_TONES: Record<string, { box: string, label: string, value: string, note: string }> = {
  by_name: { box: 'bg-emerald-50', label: 'text-emerald-700', value: 'text-emerald-950', note: 'text-emerald-700' },
  historical: { box: 'bg-cyan-50', label: 'text-cyan-700', value: 'text-cyan-950', note: 'text-cyan-700' },
  fallback: { box: 'bg-sky-50', label: 'text-sky-700', value: 'text-sky-950', note: 'text-sky-700' },
  warnings: { box: 'bg-violet-50', label: 'text-violet-700', value: 'text-violet-950', note: 'text-violet-700' },
  ambiguous: { box: 'bg-amber-50', label: 'text-amber-700', value: 'text-amber-950', note: 'text-amber-700' },
  unmatched: { box: 'bg-red-50', label: 'text-red-700', value: 'text-red-950', note: 'text-red-700' },
}

export const NON_EXCLUSIVE_TAG = 'No excluyente'

export const NO_SALES_MESSAGE =
  'Importa ventas y Product Master desde el Centro de datos. El diagnóstico se calcula en el servidor con lo que está guardado.'

/** The call of the report from the state of the screen. */
export const reportRequestOf = (state: { reason: QualityReason | '', offset: number }): QualityRequest => ({
  reason: state.reason,
  limit: QUALITY_PAGE_SIZE,
  offset: state.offset,
})

/** "Mostrando 51–100 de 1,234 excepciones". */
export function rangeText(page: { total: number, offset: number, limit: number }): string {
  if (page.total === 0) {
    return 'Sin excepciones'
  }

  const from = page.offset + 1
  const to = Math.min(page.offset + page.limit, page.total)

  return `Mostrando ${formatInteger(from)}–${formatInteger(to)} de ${formatInteger(page.total)} ${page.total === 1 ? 'excepción' : 'excepciones'}`
}
