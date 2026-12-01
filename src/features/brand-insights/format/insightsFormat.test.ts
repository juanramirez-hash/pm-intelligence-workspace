// MB-003: texts of the brand "Inteligencia" (Spanish, no cents, missing as "—").

import { describe, expect, it } from 'vitest'

import type { HealthComponent } from '../api/insightsTypes'

import {
  BAND_LABELS,
  COST_HIDDEN_NOTE,
  OUTLOOK_LABELS,
  STATE_LABELS,
  componentDatum,
  createActionErrorMessage,
  percentText,
  pointsText,
  productLabel,
  probabilityText,
  rowAmount,
  rowName,
  signedPercentText,
} from './insightsFormat'

const component = (extra: Partial<HealthComponent>): HealthComponent => ({
  key: 'revenue',
  label: 'Venta',
  basis: 'Últimos 3 meses cerrados',
  current: 285000,
  comparison: 300000,
  variation: -0.05,
  band: 'green',
  ...extra,
})

describe('MB-003 labels', () => {
  it('in Spanish: the bands, the health states and the outlook', () => {
    expect(BAND_LABELS).toEqual({ green: 'Verde', amber: 'Ámbar', red: 'Rojo' })
    expect(STATE_LABELS).toEqual({ stable: 'Estable', attention: 'Atención', risk: 'Riesgo' })
    expect(OUTLOOK_LABELS).toEqual({ alta: 'Alta', posible: 'Posible', improbable: 'Improbable' })
  })

  it('the old English words are not used', () => {
    const text = JSON.stringify([BAND_LABELS, STATE_LABELS, OUTLOOK_LABELS, COST_HIDDEN_NOTE])

    expect(text).not.toMatch(/Executive|Score|Brief|Why|AI Commercial|Recommended/i)
  })
})

describe('MB-003 figures', () => {
  it('percentages with one decimal, with sign when they are variations, "—" when missing', () => {
    expect(percentText(0.224)).toBe('22.4 %')
    expect(percentText(null)).toBe('—')
    expect(signedPercentText(0.05)).toBe('+5.0 %')
    expect(signedPercentText(-0.087)).toBe('-8.7 %')
    expect(signedPercentText(0)).toBe('0.0 %')
    expect(signedPercentText(null)).toBe('—')
  })

  it('the margin is shown in POINTS: "22.4 % vs 16.9 %, +5.5 pts"', () => {
    expect(pointsText(5.5)).toBe('+5.5 pts')
    expect(pointsText(-2.25)).toBe('-2.3 pts')
    expect(pointsText(null)).toBe('—')
    expect(componentDatum(component({ key: 'margin', label: 'Margen', current: 0.224, comparison: 0.169, variation: 0.325, points: 5.5 })))
      .toBe('22.4 % vs 16.9 %, +5.5 pts')
  })

  it('sales in pesos without cents, customers and products as counts, each with its variation', () => {
    expect(componentDatum(component({}))).toBe('$285,000 vs $300,000, -5.0 %')
    expect(componentDatum(component({ key: 'customers', current: 90, comparison: 100, variation: -0.1 }))).toBe('90 vs 100, -10.0 %')
  })

  it('without a comparison or without costs it says so, it does not show 0', () => {
    expect(componentDatum(component({ band: null, current: null, comparison: null, variation: null }))).toBe('Sin dato para comparar')
    expect(componentDatum(component({ key: 'margin', band: null, current: null, comparison: null, variation: null, costHidden: true })))
      .toBe('No tienes acceso a costos de esta marca: el margen no se muestra.')
  })

  it('the probability of an action: the rate with its observations, the outlook or "—"', () => {
    expect(probabilityText({ kind: 'historical', rate: 0.25, observations: 40 })).toBe('25.0 % (tasa de 40 observaciones)')
    expect(probabilityText({ kind: 'outlook', state: 'posible' })).toBe('Posible')
    expect(probabilityText(null)).toBe('—')
  })

  it('a product is "KEY · MODEL"; the key alone without a model; the model alone without a key', () => {
    expect(productLabel('CB02BBEL03', '5302UE 008U1000')).toBe('CB02BBEL03 · 5302UE 008U1000')
    expect(productLabel('CB02BBEL03', null)).toBe('CB02BBEL03')
    expect(productLabel('FDSD012P9', 'FDSD012P9')).toBe('FDSD012P9')
    expect(productLabel(null, 'FDSD012P9')).toBe('FDSD012P9')
    expect(productLabel(null, null)).toBe('—')
    expect(rowName({ itemCode: 'CB02BBEL03', model: '5302UE 008U1000', monthlyRevenue: 900 })).toBe('CB02BBEL03 · 5302UE 008U1000')
    expect(rowName({ label: 'Lo que dijo el servidor', itemCode: 'X' })).toBe('Lo que dijo el servidor')
    expect(rowAmount({ value: 12, baseRevenue: 99 })).toBe(12)
  })

  it('rows: the name and the amount of whatever the signal lists', () => {
    expect(rowName({ customerName: 'Cliente Uno', baseRevenue: 1500 })).toBe('Cliente Uno')
    expect(rowName({ itemCode: 'P-1', model: null, monthlyRevenue: 900 })).toBe('P-1')
    expect(rowName({ itemCode: 'P-1', model: 'M-1', monthlyRevenue: 900 })).toBe('P-1 · M-1')
    expect(rowName({ projectId: 'P-0301', name: null })).toBe('P-0301')
    expect(rowName({})).toBe('—')
    expect(rowAmount({ baseRevenue: 1500 })).toBe(1500)
    expect(rowAmount({ decline: 30000 })).toBe(30000)
    expect(rowAmount({ monthlyRevenue: 900 })).toBe(900)
    expect(rowAmount({ amount: 500000 })).toBe(500000)
    expect(rowAmount({})).toBeNull()
  })

  it('the error of "Crear acción" is clear: 409 (no PM or several), 403 (no permission), the rest as the server says', () => {
    expect(createActionErrorMessage(409, 'La marca BELDEN no tiene un PM activo asignado')).toContain('La marca BELDEN no tiene un PM activo asignado')
    expect(createActionErrorMessage(409, 'La marca BELDEN tiene múltiples PM activos asignados')).toContain('múltiples PM activos')
    expect(createActionErrorMessage(409, 'x')).toContain('un solo PM activo')
    expect(createActionErrorMessage(403, 'Write access required')).toBe('No tienes permiso para crear acciones.')
    expect(createActionErrorMessage(500, 'No se pudo crear la acción')).toBe('No se pudo crear la acción')
  })
})
