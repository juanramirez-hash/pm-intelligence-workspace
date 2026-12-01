// MB-003: texts and pure helpers of the brand "Inteligencia" (Spanish; amounts
// without cents; a missing value is "—", never 0).

import {
  EMPTY_VALUE,
  formatInteger,
  formatMoney,
} from '../../my-day/format/myDayFormat'

import type {
  BrandTabId,
} from '../../brands/api/brandsTypes'

import type {
  ActionProbability,
  HealthBand,
  HealthComponent,
  HealthState,
  Outlook,
  SignalRow,
} from '../api/insightsTypes'

export const BAND_LABELS: Record<HealthBand, string> = {
  green: 'Verde',
  amber: 'Ámbar',
  red: 'Rojo',
}

export const BAND_CLASSES: Record<HealthBand, string> = {
  green: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-700',
  red: 'border-rose-200 bg-rose-50 text-rose-700',
}

export const BAND_DOT_CLASSES: Record<HealthBand, string> = {
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  red: 'bg-rose-500',
}

export const STATE_LABELS: Record<HealthState, string> = {
  stable: 'Estable',
  attention: 'Atención',
  risk: 'Riesgo',
}

export const STATE_CLASSES: Record<HealthState, string> = {
  stable: BAND_CLASSES.green,
  attention: BAND_CLASSES.amber,
  risk: BAND_CLASSES.red,
}

export const OUTLOOK_LABELS: Record<Outlook, string> = {
  alta: 'Alta',
  posible: 'Posible',
  improbable: 'Improbable',
}

export const TAB_LABELS: Partial<Record<BrandTabId, string>> = {
  ventas: 'Ventas',
  clientes: 'Clientes',
  productos: 'Productos',
  pronostico: 'Pronóstico',
}

export const SIGNAL_TYPE_LABELS = {
  risk: 'Riesgo',
  opportunity: 'Oportunidad',
} as const

export const COST_HIDDEN_NOTE =
  'No tienes acceso a costos de esta marca: el margen no se muestra.'

export const AFTER_CUTOFF_NOTE =
  'Mes posterior al corte de datos: aún no hay venta para evaluar.'

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** 0.224 -> "22.4 %"; "—" when missing. */
export function percentText(value: number | null | undefined): string {
  return isNumber(value) ? `${(value * 100).toFixed(1)} %` : EMPTY_VALUE
}

/** 0.05 -> "+5.0 %", -0.087 -> "-8.7 %". */
export function signedPercentText(value: number | null | undefined): string {
  if (!isNumber(value)) {
    return EMPTY_VALUE
  }

  return `${value > 0 ? '+' : ''}${(value * 100).toFixed(1)} %`
}

/** 5.5 -> "+5.5 pts" (difference in percentage points of the margin). */
export function pointsText(value: number | null | undefined): string {
  if (!isNumber(value)) {
    return EMPTY_VALUE
  }

  return `${value > 0 ? '+' : ''}${value.toFixed(1)} pts`
}

/**
 * The figure of a health light: "$285 vs $300, -5.0 %" (sales), "90 vs 100, -10.0 %"
 * (customers and products) and the margin in POINTS: "22.4 % vs 16.9 %, +5.5 pts".
 */
export function componentDatum(item: HealthComponent): string {
  if (item.costHidden) {
    return COST_HIDDEN_NOTE
  }

  if (item.band === null || item.current === null || item.comparison === null) {
    return 'Sin dato para comparar'
  }

  if (item.key === 'margin') {
    return `${percentText(item.current)} vs ${percentText(item.comparison)}, ${pointsText(item.points)}`
  }

  const format = item.key === 'revenue' ? formatMoney : formatInteger

  return `${format(item.current)} vs ${format(item.comparison)}, ${signedPercentText(item.variation)}`
}

/** The probability of an action: the observed rate with its observations, the outlook or "—". */
export function probabilityText(probability: ActionProbability | null | undefined): string {
  if (!probability) {
    return EMPTY_VALUE
  }

  if (probability.kind === 'historical') {
    return `${(probability.rate * 100).toFixed(1)} % (tasa de ${formatInteger(probability.observations)} observaciones)`
  }

  return OUTLOOK_LABELS[probability.state] ?? EMPTY_VALUE
}

/**
 * "KEY · MODEL" of a product ("CB02BBEL03 · 5302UE 008U1000"); only the key when it
 * has no model (or the model is the key); only the model without a key; "—" with none.
 */
export function productLabel(code: string | null | undefined, model: string | null | undefined): string {
  const key = (code ?? '').trim()
  const name = (model ?? '').trim()

  if (key && name && name.toUpperCase() !== key.toUpperCase()) {
    return `${key} · ${name}`
  }

  return key || name || EMPTY_VALUE
}

/** Name of a listed row (customer, product with key and model, project or item). */
export function rowName(row: SignalRow): string {
  if (row.label) {
    return row.label
  }

  if (row.customerName) {
    return row.customerName
  }

  if (row.itemCode || row.model) {
    return productLabel(row.itemCode, row.model)
  }

  return row.name ?? row.projectId ?? row.customerId ?? row.itemKey ?? EMPTY_VALUE
}

/** Amount of a listed row, whatever the signal calls it. */
export function rowAmount(row: SignalRow): number | null {
  return row.value ?? row.baseRevenue ?? row.decline ?? row.monthlyRevenue ?? row.amount ?? null
}

/** The message of the error of "Crear acción", in plain words. */
export function createActionErrorMessage(status: number, message: string): string {
  if (status === 409) {
    return `No se pudo crear la acción: ${message}. Pide a un administrador que deje un solo PM activo en la marca.`
  }

  if (status === 403) {
    return 'No tienes permiso para crear acciones.'
  }

  return message
}
