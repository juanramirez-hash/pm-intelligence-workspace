// MB-004: texts and colors of "Clientes que impulsan la venta". The labels of
// the profile, the kind of sale and the action come from the server (the rules
// file); here only how they look and the short texts of the rows.

import {
  EMPTY_VALUE,
  formatDate,
  formatMoney,
} from '../../my-day/format/myDayFormat'

import type {
  DriverAction,
  DriverCustomerProduct,
  DriverProduct,
  DriverProfile,
  DriverReading,
} from '../api/insightsTypes'

import {
  percentText,
  productLabel,
} from './insightsFormat'

export const DRIVERS_TITLE = 'Clientes que impulsan la venta'

export const DRIVERS_NOTE =
  'Clientes que compran más que en el periodo comparable (sin clientes-fabricante ni cuentas genéricas). '
  + 'Nuevo: primera compra de la marca en el historial cargado. Recuperado: 2+ meses sin compra. Recurrente: compró en 3 de los 6 meses previos. Ocasional: el resto. '
  + 'Las listas muestran desde $1,000; los totales incluyen todo.'

export const DRIVERS_NOT_EVALUABLE =
  'Los clientes que impulsan la venta se evalúan a partir del día hábil 10 del mes.'

export const DRIVER_ACTION_ORDER: readonly DriverAction[] = ['follow_up', 'care', 'one_off']

export const DRIVER_ACTION_LABELS: Record<DriverAction, string> = {
  follow_up: 'Dar seguimiento',
  care: 'Cuidar',
  one_off: 'Venta puntual',
}

export const DRIVER_ACTION_HINTS: Record<DriverAction, string> = {
  follow_up: 'Convertirlo en recurrente',
  care: 'Revisar inventario y precio',
  one_off: 'No proyectar',
}

export const DRIVER_ACTION_CLASSES: Record<DriverAction, string> = {
  follow_up: 'border-orange-200 bg-orange-50 text-orange-700',
  care: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  one_off: 'border-slate-200 bg-slate-50 text-slate-600',
}

export const DRIVER_PROFILE_LABELS: Record<DriverProfile, string> = {
  new: 'Nuevo',
  recovered: 'Recuperado',
  recurrent: 'Recurrente',
  occasional: 'Ocasional',
}

export const DRIVER_READING_CLASSES: Record<DriverReading, string> = {
  trend: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  single_customer: 'border-amber-200 bg-amber-50 text-amber-800',
  few_customers: 'border-slate-200 bg-slate-50 text-slate-600',
}

/** "IPC2124 · NVR301 · SW-08" — the top products of a customer, by key and model. */
export function driverProductsText(products: DriverCustomerProduct[] | null | undefined): string {
  if (!products || products.length === 0) {
    return EMPTY_VALUE
  }

  return products.map((item) => `${productLabel(item.itemCode, item.model)} ${formatMoney(item.growth)}`).join(' · ')
}

/** "6 · 12" — new + recovered, the customers a product brought or brought back. */
export function newOrRecoveredText(product: Pick<DriverProduct, 'profiles'>): string {
  return `${product.profiles.new} / ${product.profiles.recovered}`
}

/** Share of the growth of a product explained by its first customer: "74.0 %". */
export function topShareText(value: number | null | undefined): string {
  return percentText(value)
}

/** "PROY3733, PROY4196" or "—". */
export function projectsText(projects: string[] | null | undefined): string {
  return projects && projects.length > 0 ? projects.join(', ') : EMPTY_VALUE
}

/** The customer page, opened from the brand (the same link as Productos). */
export function customerLink(customerId: string, brandKey: string): string {
  return `/customers/${encodeURIComponent(customerId)}?brand=${encodeURIComponent(brandKey)}`
}

/** Last purchase before the period: "30 oct 2026" or "Sin compra previa". */
export function lastPreviousText(value: string | null | undefined): string {
  return value ? formatDate(value) : 'Sin compra previa'
}
