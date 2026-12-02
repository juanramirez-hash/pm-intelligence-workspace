// MD-003: Spanish labels, tones and the pace thresholds of "Mi día". The
// thresholds live only here.

import type {
  MyDayActionPriority,
  MyDayActionStatus,
  MyDayArrivalStatus,
  MyDayLifecycleStatus,
  MyDaySourceFreshness,
  MyDayTrendStatus,
} from '../api/myDayTypes'

import {
  capitalizeFirst,
  formatDate,
} from './myDayFormat'

/** Projected close against quota: green ≥ 100 %, amber 90–99.9 %, red < 90 %. */
export const PACE_THRESHOLDS = Object.freeze({
  onTrack: 1,
  atRisk: 0.9,
})

export type PaceTone = 'green' | 'amber' | 'red' | 'none'

export function paceTone(projectedAttainment: number | null | undefined): PaceTone {
  if (typeof projectedAttainment !== 'number' || !Number.isFinite(projectedAttainment)) {
    return 'none'
  }

  if (projectedAttainment >= PACE_THRESHOLDS.onTrack) {
    return 'green'
  }

  return projectedAttainment >= PACE_THRESHOLDS.atRisk ? 'amber' : 'red'
}

export const PACE_TONE_CLASSES: Record<PaceTone, string> = {
  green: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-700',
  red: 'border-rose-200 bg-rose-50 text-rose-700',
  none: 'border-slate-200 bg-slate-50 text-slate-500',
}

export const LIFECYCLE_LABELS: Record<MyDayLifecycleStatus, string> = {
  active: 'Activa',
  new: 'Nueva',
  recovered: 'Recuperada',
  lost: 'Perdida',
  inactive: 'Inactiva',
}

export const LIFECYCLE_CLASSES: Record<MyDayLifecycleStatus, string> = {
  active: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  new: 'border-blue-200 bg-blue-50 text-blue-700',
  recovered: 'border-violet-200 bg-violet-50 text-violet-700',
  lost: 'border-rose-200 bg-rose-50 text-rose-700',
  inactive: 'border-slate-200 bg-slate-100 text-slate-600',
}

export const TREND_LABELS: Record<MyDayTrendStatus, string> = {
  growing: 'Crece',
  stable: 'Estable',
  declining: 'Cae',
  without_comparison: 'Sin comparativo',
}

export const TREND_CLASSES: Record<MyDayTrendStatus, string> = {
  growing: 'text-emerald-700',
  stable: 'text-slate-600',
  declining: 'text-rose-700',
  without_comparison: 'text-slate-400',
}

export const ARRIVAL_STATUS_LABELS: Record<MyDayArrivalStatus, string> = {
  scheduled: 'Programada',
  overdue: 'Atrasada',
  'no-date': 'Sin fecha',
  'no-po-data': 'Sin PO cargada',
  'no-po': 'Sin PO',
}

export const ARRIVAL_STATUS_CLASSES: Record<MyDayArrivalStatus, string> = {
  scheduled: 'text-blue-700',
  overdue: 'text-rose-700',
  'no-date': 'text-amber-700',
  'no-po-data': 'text-amber-700',
  'no-po': 'text-slate-500',
}

export const ACTION_PRIORITY_LABELS: Record<MyDayActionPriority, string> = {
  critical: 'Crítica',
  high: 'Alta',
  medium: 'Media',
  low: 'Baja',
}

export const ACTION_PRIORITY_CLASSES: Record<MyDayActionPriority, string> = {
  critical: 'border-rose-200 bg-rose-50 text-rose-700',
  high: 'border-orange-200 bg-orange-50 text-orange-700',
  medium: 'border-blue-200 bg-blue-50 text-blue-700',
  low: 'border-slate-200 bg-slate-50 text-slate-600',
}

export const ACTION_STATUS_LABELS: Record<MyDayActionStatus, string> = {
  open: 'Abierta',
  in_progress: 'En curso',
  blocked: 'Bloqueada',
  done: 'Cerrada',
  cancelled: 'Cancelada',
  auto_resolved: 'Resuelta',
}

/** Server reasons for an empty block. */
export const REASON_MESSAGES: Record<string, string> = {
  'no-brand-assignments': 'No tienes marcas asignadas.',
  'no-sales-data': 'No hay ventas cargadas.',
  'period-after-data-cutoff': 'El periodo es posterior a la fecha de corte.',
  'no-inventory-data': 'No hay inventario cargado.',
  'catalog-status-missing':
    'El inventario cargado no trae el estatus de catálogo: vuelve a cargarlo desde Data Center.',
  'no-purchase-data': 'No hay órdenes de compra cargadas.',
}

export function reasonMessage(reason: string | null | undefined): string | null {
  return reason ? REASON_MESSAGES[reason] ?? 'Sin datos para mostrar.' : null
}

export const INCOMPLETE_INVENTORY_WARNING =
  'El inventario se cargó antes de la actualización: faltan artículos agotados; vuelve a cargarlo'

export const NOT_AVAILABLE_FOR_ACCESS = 'Mi día no está disponible para tu tipo de acceso'

// EX-001-HOTFIX3: the attention reason as a short chip. The server sends the full sentence
// (attentionReason); the chip is derived from the same rule (lost and inactive first, then the
// drop) and the sentence stays as the tooltip and for screen readers. ONE function for the
// brand directory and Mi día.
export type AttentionReasonKind = 'lost' | 'inactive' | 'declining' | 'other'

export interface AttentionReasonChip {
  kind: AttentionReasonKind
  label: string
  className: string
  /** The full sentence of the server: tooltip and screen readers. */
  phrase: string
}

export const ATTENTION_CHIP_CLASSES: Record<AttentionReasonKind, string> = {
  lost: LIFECYCLE_CLASSES.lost,
  inactive: LIFECYCLE_CLASSES.inactive,
  declining: 'border-amber-200 bg-amber-50 text-amber-800',
  other: 'border-amber-200 bg-amber-50 text-amber-800',
}

/** "Caída −42 %": the variation as a whole percentage, with the real minus sign. */
export function declineChipLabel(revenueVariationPercentage: number | null | undefined): string {
  if (typeof revenueVariationPercentage !== 'number' || !Number.isFinite(revenueVariationPercentage)) {
    return 'Caída'
  }

  return `Caída −${Math.round(Math.abs(revenueVariationPercentage) * 100)} %`
}

export function attentionReasonChip(brand: {
  lifecycleStatus: MyDayLifecycleStatus
  trendStatus: MyDayTrendStatus
  revenueVariationPercentage: number | null
  attentionReason: string | null
}): AttentionReasonChip | null {
  const phrase = brand.attentionReason

  if (!phrase) {
    return null
  }

  const kind: AttentionReasonKind = brand.lifecycleStatus === 'lost'
    ? 'lost'
    : brand.lifecycleStatus === 'inactive'
      ? 'inactive'
      : brand.trendStatus === 'declining' ? 'declining' : 'other'
  const label = kind === 'lost'
    ? 'Perdida'
    : kind === 'inactive'
      ? 'Inactiva'
      : kind === 'declining' ? declineChipLabel(brand.revenueVariationPercentage) : 'Atención'

  return { kind, label, className: ATTENTION_CHIP_CLASSES[kind], phrase }
}

// SEC-003D: the server sends GP and margin as null when the user has no cost access to a brand
// of the view; the table shows "—" (never $0) and this note says why.
export const COST_HIDDEN_NOTE =
  'No tienes acceso a costos de alguna de las marcas incluidas: la utilidad bruta y el margen no se muestran.'

export type MyDaySourceName = 'inventory' | 'purchases' | 'sales'

const SOURCE_NAMES: Record<MyDaySourceName, string> = {
  inventory: 'inventario',
  purchases: 'compras',
  sales: 'ventas',
}

const STALE_CONSEQUENCES: Record<MyDaySourceName, string> = {
  inventory: 'la existencia puede haber cambiado',
  purchases: "pueden faltar PO's",
  sales: 'pueden faltar ventas recientes',
}

/** "Inventario al 24 nov 2026". */
export function sourceLabel(name: MyDaySourceName, source: MyDaySourceFreshness | null | undefined): string {
  const label = SOURCE_NAMES[name]

  return source?.referenceDate
    ? `${capitalizeFirst(label)} al ${formatDate(source.referenceDate)}`
    : `Sin datos de ${label}`
}

/** "Datos de compras al 26 ago 2026: pueden faltar PO's" when stale. */
export function sourceWarning(name: MyDaySourceName, source: MyDaySourceFreshness | null | undefined): string | null {
  if (!source) {
    return null
  }

  if (source.status === 'no-data') {
    return `No hay datos de ${SOURCE_NAMES[name]} cargados`
  }

  return source.stale
    ? `Datos de ${SOURCE_NAMES[name]} al ${formatDate(source.referenceDate)}: ${STALE_CONSEQUENCES[name]}`
    : null
}
