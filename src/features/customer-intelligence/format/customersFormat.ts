// CU-001B: texts, tones and links of the Clientes screens. No business rule lives here: the lifecycle
// status, the attention reason, the variation, the Top 10 and the signals come from the server
// (server/services/customerRules.js). This file only says how they read.

import type {
  DeclineEvaluation,
} from '../../../shared/calendar/calendarText'

import {
  EMPTY_VALUE,
  formatPercent,
  formatSignedPercent,
} from '../../my-day/format/myDayFormat'

import {
  variationHidden,
} from '../../my-day/format/salesBreakdownText'

import {
  LIFECYCLE_CLASSES,
  declineChipLabel,
  type AttentionReasonChip,
} from '../../my-day/format/myDayLabels'

import type {
  CustomerAttention,
  CustomerDirectoryRequest,
  CustomerFilter,
  CustomerSeriesMonth,
  CustomerSignal,
  CustomerSignalKind,
  CustomerSort,
  CustomerStatusCode,
  CustomerTopRow,
  CustomersView,
} from '../api/customersTypes'

export const CUSTOMER_STATUS_CLASSES: Record<CustomerStatusCode, string> = LIFECYCLE_CLASSES

/** One tone per lifecycle status, the same palette as the brand lifecycle. */
export const customerStatusClass = (code: CustomerStatusCode): string =>
  CUSTOMER_STATUS_CLASSES[code] ?? CUSTOMER_STATUS_CLASSES.active

// -- Attention reason ---------------------------------------------------------------------

const ATTENTION_PHRASES: Record<CustomerAttention['code'], string> = {
  to_recover: 'Por recuperar: compraba y pasó 2 meses completos sin comprar (la misma regla de Mi día).',
  decline: 'Caída de venta contra el periodo comparable (se evalúa desde el día hábil 10 de un mes abierto).',
}

const ATTENTION_CLASSES: Record<CustomerAttention['code'], string> = {
  to_recover: 'border-violet-200 bg-violet-50 text-violet-700',
  decline: 'border-amber-200 bg-amber-50 text-amber-800',
}

/**
 * The attention reason of a customer as the same chip that Marcas and Mi día show
 * (AttentionReasonChip). The server decides the reason; the text only names it ("Caída −42 %" with the
 * variation of the row). null without a reason.
 */
export function customerAttentionChip(
  attention: CustomerAttention | null | undefined,
  variationPercentage: number | null | undefined,
): AttentionReasonChip | null {
  if (!attention) {
    return null
  }

  const kind: AttentionReasonChip['kind'] = attention.code === 'decline' ? 'declining' : 'other'

  return {
    kind,
    label: attention.code === 'decline' ? declineChipLabel(variationPercentage) : attention.label,
    className: ATTENTION_CLASSES[attention.code],
    phrase: ATTENTION_PHRASES[attention.code],
  }
}

// -- Directory ---------------------------------------------------------------------------

export const DIRECTORY_SORTS: ReadonlyArray<{ id: CustomerSort, label: string }> = [
  { id: 'revenue', label: 'Venta' },
  { id: 'growth', label: 'Mayor crecimiento ($)' },
  { id: 'decline', label: 'Mayor caída ($)' },
  { id: 'last-purchase', label: 'Última compra' },
]

export const DIRECTORY_FILTERS: ReadonlyArray<{ id: CustomerFilter, label: string }> = [
  { id: 'all', label: 'Todos los clientes' },
  { id: 'attention', label: 'Requieren atención' },
  // CU-001B-HOTFIX2: the status Inactivo / Perdido has its own filter; it is not attention.
  { id: 'idle', label: 'Inactivos y perdidos' },
]

export const DIRECTORY_PAGE_SIZE = 50

/**
 * The two calls of the directory from the state of the screen: the indicators and the Top 10 change with the
 * view and the period only; the table also with the search, the filter, the order and the page.
 */
export function directoryRequests(state: {
  view: CustomersView
  period: string | null
  query: string
  filter: CustomerFilter
  sort: CustomerSort
  offset: number
}): { summary: CustomerDirectoryRequest, table: CustomerDirectoryRequest } {
  return {
    summary: { view: state.view, period: state.period, sections: ['summary', 'top'] },
    table: {
      view: state.view,
      period: state.period,
      sections: ['table'],
      q: state.query,
      filter: state.filter,
      sort: state.sort,
      limit: DIRECTORY_PAGE_SIZE,
      offset: state.offset,
    },
  }
}

/** What "requieren atención" is (a note of the table; the rule and its numbers are the server's). */
export const ATTENTION_NOTE =
  'Requieren atención: por recuperar (compraba y pasó 2 meses completos sin comprar, con una venta base de al menos $1,000) y caída de venta (−15 % o peor y al menos $1,000 menos). Inactivo y Perdido son el estado del cliente (chip y columna Estado) y tienen su propio filtro.'

/** The universe of the directory and of its indicators: what the header and the table say. */
export const UNIVERSE_NOTE =
  'Clientes con venta en los últimos 12 meses en las marcas de la vista (perdidos e inactivos de ese año incluidos). Los de más de 12 meses no se listan ni cuentan; su ficha se abre por el buscador o por un enlace.'

/** Header line: "8,251 clientes con venta en los últimos 12 meses". */
export function universeText(customers: number | null | undefined): string | null {
  return typeof customers === 'number'
    ? `${customers.toLocaleString('es-MX')} ${customers === 1 ? 'cliente con venta' : 'clientes con venta'} en los últimos 12 meses`
    : null
}

export const EXCLUDED_LABEL = 'Excluida'

export const EXCLUDED_NOTE =
  'Cuenta genérica o del fabricante: se lista con la etiqueta "Excluida" y no cuenta en el Top 10, la concentración ni las señales.'

const REASONS: Record<string, string> = {
  'no-brand-assignments': 'No tienes marcas asignadas.',
  'no-sales-data': 'No hay ventas cargadas.',
  'no-comparison-window': 'No hay una ventana comparable para este periodo.',
}

/** Message of a server reason; null when there is none. */
export function customersReasonMessage(reason: string | null | undefined): string | null {
  return reason ? REASONS[reason] ?? 'Sin datos para mostrar.' : null
}

/** Cell "Marcas": the count and the first three names ("3 · UNV, ZKTECO, HIKVISION"). */
export function brandsCellText(cell: { count: number, labels: readonly string[] } | null | undefined): string {
  if (!cell || cell.count === 0) {
    return EMPTY_VALUE
  }

  const more = cell.count - cell.labels.length

  return `${cell.count} · ${cell.labels.join(', ')}${more > 0 ? ` y ${more} más` : ''}`
}

/** "12.3 % de la venta" under the indicator of concentration, "—" without sales. */
export const shareText = (share: number | null | undefined): string =>
  typeof share === 'number' ? formatPercent(share) : EMPTY_VALUE

/** The link of a customer: from any screen (the brand is kept when there is one). */
export function customerHref(customerId: string, options: { brand?: string | null, period?: string | null } = {}): string {
  const query = new URLSearchParams()

  if (options.brand) {
    query.set('brand', options.brand)
  }

  if (options.period) {
    query.set('period', options.period)
  }

  const text = query.toString()

  return `/customers/${encodeURIComponent(customerId)}${text ? `?${text}` : ''}`
}

// -- Ficha -------------------------------------------------------------------------------

export const SIGNAL_KIND_LABELS: Record<CustomerSignalKind, string> = {
  left_brand: 'Marca que dejó',
  decline: 'Caída de venta',
  left_products: 'Productos que dejó',
  grows_in_brand: 'Crece en una marca',
}

/** The 24 months newest first; the first `visible` ones unless the user asked for all of them. */
export function historyRows(
  series: readonly CustomerSeriesMonth[],
  visible: number,
  expanded: boolean,
): CustomerSeriesMonth[] {
  const newestFirst = [...series].reverse()

  return expanded ? newestFirst : newestFirst.slice(0, visible)
}

/** Risks first, then opportunities (the server already sends them in that order). */
export const signalsByCategory = (signals: readonly CustomerSignal[], category: CustomerSignal['category']) =>
  signals.filter((signal) => signal.category === category)

export const COST_HIDDEN_FICHA_NOTE =
  'No tienes acceso a costos de alguna de las marcas de estos meses: la utilidad y el margen se muestran como "—" en ellos.'

/** The variation of a row: "—" while it cannot be compared (null, or an open month before business day 10), else the signed percentage. */
export function variationCell(
  variation: number | null | undefined,
  percentage: number | null | undefined,
  evaluation: DeclineEvaluation | null | undefined,
): string {
  if (variationHidden(evaluation) || variation === null || variation === undefined) {
    return EMPTY_VALUE
  }

  return percentage === null || percentage === undefined ? EMPTY_VALUE : formatSignedPercent(percentage)
}

/** What the Top 10 needs of a customer: the directory one and the one of a brand share it. */
export interface TopCustomerLine {
  customerId: string
  customerName: string | null
  revenue: number
  variationPercentage: number | null
  sharePercent: number | null
  lastPurchaseDate: string | null
  brandsText?: string | null
}

export const topLineOfRow = (row: CustomerTopRow): TopCustomerLine => ({
  customerId: row.customerId,
  customerName: row.customerName,
  revenue: row.revenue,
  variationPercentage: row.variationPercentage,
  sharePercent: row.sharePercent,
  lastPurchaseDate: row.lastPurchaseDate,
  brandsText: row.brands ? brandsCellText(row.brands) : null,
})
