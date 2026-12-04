// PR-001B: texts, tones and links of the Productos screens. No business rule lives here: the state (Nuevo / Activo / Dormido), the attention
// reason, the availability, the coverage, the variation, the Top 10, the concentration and the signals come from the server
// (server/services/productRules.js). This file only says how they read.

import type {
  DeclineEvaluation,
} from '../../../shared/calendar/calendarText'

import {
  EMPTY_VALUE,
  formatDays,
  formatInteger,
  formatPercent,
  formatSignedPercent,
} from '../../my-day/format/myDayFormat'

import {
  variationHidden,
} from '../../my-day/format/salesBreakdownText'

import {
  declineChipLabel,
  type AttentionReasonChip,
} from '../../my-day/format/myDayLabels'

import type {
  ProductFichaCustomers,
  ProductAttention,
  ProductAttentionCode,
  ProductCommercialStatus,
  ProductDirectoryRequest,
  ProductFilter,
  ProductSeriesMonth,
  ProductSignal,
  ProductSignalKind,
  ProductSort,
  ProductStateCode,
  ProductsView,
} from '../api/productsTypes'

// -- State and status ----------------------------------------------------------------------

/** One tone per state: Nuevo (blue), Activo (green), Dormido (gray). */
export const PRODUCT_STATE_CLASSES: Record<ProductStateCode, string> = {
  new: 'border-sky-200 bg-sky-50 text-sky-700',
  active: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  dormant: 'border-slate-300 bg-slate-100 text-slate-600',
}

export const productStateClass = (code: ProductStateCode): string =>
  PRODUCT_STATE_CLASSES[code] ?? PRODUCT_STATE_CLASSES.active

/** The A-E status of the master, as it comes (A = high penetration ... E = new product). */
export const PRODUCT_STATUS_CLASSES: Record<ProductCommercialStatus, string> = {
  A: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  B: 'border-sky-200 bg-sky-50 text-sky-700',
  C: 'border-amber-200 bg-amber-50 text-amber-800',
  D: 'border-rose-200 bg-rose-50 text-rose-700',
  E: 'border-violet-200 bg-violet-50 text-violet-700',
}

export const NO_STATUS_LABEL = 'Sin estatus'

// -- Attention reason ------------------------------------------------------------------------

const ATTENTION_CLASSES: Record<ProductAttentionCode, string> = {
  out_of_stock: 'border-rose-200 bg-rose-50 text-rose-700',
  low_stock: 'border-amber-200 bg-amber-50 text-amber-800',
  decline: 'border-amber-200 bg-amber-50 text-amber-800',
  to_recover: 'border-violet-200 bg-violet-50 text-violet-700',
}

const ATTENTION_PHRASES: Record<ProductAttentionCode, string> = {
  out_of_stock: 'Agotado con demanda: artículo de línea sin existencia comercial que vendió en los últimos 3 meses.',
  low_stock: 'Por agotarse: artículo de línea con cobertura de 30 días o menos.',
  decline: 'Caída de venta contra el periodo comparable (se evalúa desde el día hábil 10 de un mes abierto).',
  to_recover: 'Clientes por recuperar: compraban el producto en el mes base y no en los 2 meses completos siguientes.',
}

/**
 * The attention reason of a product as the same chip that Marcas, Mi día and Clientes show (AttentionReasonChip). The server decides
 * the reason; the text only names it ("Caída −42 %" with the variation of the row). null without a reason.
 */
export function productAttentionChip(
  attention: ProductAttention | null | undefined,
  variationPercentage: number | null | undefined,
): AttentionReasonChip | null {
  if (!attention) {
    return null
  }

  return {
    kind: attention.code === 'decline' ? 'declining' : 'other',
    label: attention.code === 'decline' ? declineChipLabel(variationPercentage) : attention.label,
    className: ATTENTION_CLASSES[attention.code],
    // The sentence of the rule and, when the server gave one, its detail ("Cobertura de 12 días").
    phrase: attention.detail ? `${ATTENTION_PHRASES[attention.code]} ${attention.detail}.` : ATTENTION_PHRASES[attention.code],
  }
}

// -- Directory -------------------------------------------------------------------------------

export const DIRECTORY_SORTS: ReadonlyArray<{ id: ProductSort, label: string }> = [
  { id: 'revenue', label: 'Venta' },
  { id: 'growth', label: 'Mayor crecimiento ($)' },
  { id: 'decline', label: 'Mayor caída ($)' },
  { id: 'coverage', label: 'Menor cobertura' },
  { id: 'last-sale', label: 'Última venta' },
  { id: 'name', label: 'Clave (A–Z)' },
]

export const DIRECTORY_FILTERS: ReadonlyArray<{ id: ProductFilter, label: string }> = [
  { id: 'all', label: 'Todos los productos' },
  { id: 'attention', label: 'Requieren atención' },
]

export const STATUS_OPTIONS: ReadonlyArray<{ id: ProductCommercialStatus | '', label: string }> = [
  { id: '', label: 'Todos los estatus' },
  { id: 'A', label: 'A · Alta penetración' },
  { id: 'B', label: 'B · Buena penetración' },
  { id: 'C', label: 'C · Baja penetración' },
  { id: 'D', label: 'D · Muy baja penetración' },
  { id: 'E', label: 'E · Producto nuevo' },
]

export const DIRECTORY_PAGE_SIZE = 50

export interface DirectoryState {
  view: ProductsView
  period: string | null
  query: string
  status: ProductCommercialStatus | ''
  filter: ProductFilter
  sort: ProductSort
  offset: number
}

/**
 * The two calls of the directory from the state of the screen: the indicators and the Top 10 change with the view and the period only;
 * the table also with the search, the status, the filter, the order and the page.
 */
export function directoryRequests(state: DirectoryState): { summary: ProductDirectoryRequest, table: ProductDirectoryRequest } {
  return {
    summary: { view: state.view, period: state.period, sections: ['summary', 'top'] },
    table: {
      view: state.view,
      period: state.period,
      sections: ['table'],
      q: state.query,
      status: state.status,
      filter: state.filter,
      sort: state.sort,
      limit: DIRECTORY_PAGE_SIZE,
      offset: state.offset,
    },
  }
}

/** The filters the Excel takes: the very ones of the table, so the file is the list on the screen. */
export const exportRequestOf = (state: DirectoryState) => ({
  view: state.view,
  period: state.period,
  q: state.query,
  status: state.status,
  filter: state.filter,
  sort: state.sort,
})

const REASONS: Record<string, string> = {
  'no-brand-assignments': 'No tienes marcas asignadas.',
  'no-sales-data': 'No hay ventas cargadas.',
  'no-comparison-window': 'No hay una ventana comparable para este periodo.',
}

/** Message of a server reason; null when there is none. */
export function productsReasonMessage(reason: string | null | undefined): string | null {
  return reason ? REASONS[reason] ?? 'Sin datos para mostrar.' : null
}

/** The load of "Todas" reads the whole portfolio: the screen says so while it waits (the indicator of load). */
export const LOADING_ALL_NOTE = 'Calculando todas las marcas: puede tardar unos segundos.'

/** "12.3 % de la venta" under the indicator of concentration, "—" without sales. */
export const shareText = (share: number | null | undefined): string =>
  typeof share === 'number' ? formatPercent(share) : EMPTY_VALUE

/** A quantity of stock or "—" when the article is not in the latest inventory (never 0 by default). */
export const stockText = (value: number | null | undefined): string =>
  typeof value === 'number' ? formatInteger(value) : EMPTY_VALUE

/** The coverage in days or "—" (no demand or no stock). */
export const coverageText = (days: number | null | undefined): string =>
  typeof days === 'number' ? formatDays(days) : EMPTY_VALUE

/** The signed percentage, or "—" when it cannot be compared (null). */
export const percentText = (value: number | null | undefined): string =>
  typeof value === 'number' ? formatSignedPercent(value) : EMPTY_VALUE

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

export const variationTone = (value: number | null | undefined): string =>
  typeof value === 'number' && value < 0
    ? 'text-rose-700'
    : typeof value === 'number' && value > 0 ? 'text-emerald-700' : 'text-slate-600'

/** The key of an article as the server has it: capitals, no spaces at the ends and one space between words (productsService.normalizeItemKey). */
export function normalizeItemKey(value: string | null | undefined): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().toUpperCase()
}

/** The link of the ficha of an article from its Name or code as another screen has it (inventory, purchases): the key is normalized. */
export const productHrefByName = (name: string, options: { period?: string | null } = {}): string =>
  productHref(normalizeItemKey(name), options)

/**
 * The link of a product: from any screen. The key is the normalized Name of the master (or SALES::BRAND::NAME / AMBIGUOUS::… for what
 * is not in it), so it is always encoded.
 */
export function productHref(itemKey: string, options: { period?: string | null } = {}): string {
  const query = new URLSearchParams()

  if (options.period) {
    query.set('period', options.period)
  }

  const text = query.toString()

  return `/products/${encodeURIComponent(itemKey)}${text ? `?${text}` : ''}`
}

// -- Ficha -----------------------------------------------------------------------------------

export const SIGNAL_KIND_LABELS: Record<ProductSignalKind, string> = {
  out_of_stock: 'Agotado con demanda',
  low_stock: 'Por agotarse',
  decline: 'Caída de venta',
  lost_customers: 'Clientes que dejaron de comprarlo',
  concentration: 'Concentración en un cliente',
  growth: 'Crecimiento de venta',
}

/** The 24 months newest first; the first `visible` ones unless the user asked for all of them. */
export function historyRows(
  series: readonly ProductSeriesMonth[],
  visible: number,
  expanded: boolean,
): ProductSeriesMonth[] {
  const newestFirst = [...series].reverse()

  return expanded ? newestFirst : newestFirst.slice(0, visible)
}

/** The months of the history that are visible before "Ver 24 meses". */
export const HISTORY_VISIBLE_MONTHS = 6

/** Risks first, then opportunities (the server already sends them in that order). */
export const signalsByCategory = (signals: readonly ProductSignal[], category: ProductSignal['category']) =>
  signals.filter((signal) => signal.category === category)

export const COST_HIDDEN_FICHA_NOTE =
  'No tienes acceso a costos de alguna de las marcas de estos meses: la utilidad y el margen se muestran como "—" en ellos.'

export const NO_INVENTORY_NOTE = 'El artículo no está en la última carga de inventario: la existencia se muestra como "—".'

export const EXCLUDED_LABEL = 'Excluida'

export const EXCLUDED_NOTE =
  'Cuenta genérica o del fabricante: se lista, pero no cuenta para la alerta de concentración en un cliente.'

/** The link of the customer ficha (the product is a link from there too). */
export const customerHref = (customerId: string): string => `/customers/${encodeURIComponent(customerId)}`

/** "12.3 %" of the threshold: the rule as the server sends it (never a number written in the screen). */
export const thresholdText = (share: number | null | undefined): string =>
  typeof share === 'number' ? `${Math.round(share * 100)} %` : EMPTY_VALUE

/** "El principal cliente pesa X %; la alerta es desde Y %": the rule as the server sends it. */
export function concentrationLine(customers: ProductFichaCustomers): string {
  const concentration = customers.concentration

  if (!concentration.topCustomer) {
    return 'Sin ventas a clientes con código en los 12 meses.'
  }

  return `${concentration.topCustomer.customerName} pesa ${shareText(concentration.topCustomer.sharePercent)} de la venta de 12 meses del producto; la alerta es desde ${thresholdText(concentration.threshold)}.`
}
