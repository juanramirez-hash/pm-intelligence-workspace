// SEC-003D: the ONE mask of profit and margin (server/services/costMasking.js).

import { describe, expect, it } from 'vitest'

import {
  isCostAction,
  isCostKey,
  maskActionEventsForCost,
  maskActionForCost,
  maskCostFields,
} from '../../server/services/costMasking.js'

describe('SEC-003D maskCostFields', () => {
  const row = {
    brandKey: 'UNV',
    revenue: 1000,
    grossProfit: 250,
    grossMargin: 0.25,
    previousRevenue: 800,
    previousGrossProfit: 200,
    previousGrossMargin: 0.25,
    marginVariation: 0,
    target: { revenue: 1200, grossProfit: 300, grossMargin: 0.25, workingDays: 21 },
    forecast: { close: 1100, scenarios: { expected: { revenue: 1100 } } },
  }

  it('with cost access it returns the value as it is (the same object)', () => {
    expect(maskCostFields(row, true)).toBe(row)
  })

  it('without it: every profit and margin is null, at any depth (never 0); revenue is untouched', () => {
    const hidden = maskCostFields(row, false) as typeof row

    expect(hidden).toMatchObject({
      brandKey: 'UNV',
      revenue: 1000,
      previousRevenue: 800,
      grossProfit: null,
      grossMargin: null,
      previousGrossProfit: null,
      previousGrossMargin: null,
      marginVariation: null,
      target: { revenue: 1200, grossProfit: null, grossMargin: null, workingDays: 21 },
      forecast: { close: 1100, scenarios: { expected: { revenue: 1100 } } },
    })
    expect(JSON.stringify(hidden)).not.toMatch(/"(gross|margin|profit)[A-Za-z]*":[0-9-]/i)
  })

  it('does not change the original and works on arrays, snake_case rows and a portfolio', () => {
    const copy = JSON.parse(JSON.stringify(row))

    maskCostFields(row, false)

    expect(row).toEqual(copy)
    expect(maskCostFields([{ gross_profit: '10', base_gross_profit: 5, revenue: 3 }], false))
      .toEqual([{ gross_profit: null, base_gross_profit: null, revenue: 3 }])
    expect(maskCostFields({ target_gross_profit: 1, gross_profit_gap: 2, gross_margin_mom: 0.1, previous_gross_margin: 0.2, revenue_gap: 9 }, false))
      .toEqual({ target_gross_profit: null, gross_profit_gap: null, gross_margin_mom: null, previous_gross_margin: null, revenue_gap: 9 })
  })

  it('leaves what is not an object as it is (numbers, texts, null, dates)', () => {
    const date = new Date('2026-01-01')

    expect(maskCostFields(5, false)).toBe(5)
    expect(maskCostFields('grossProfit', false)).toBe('grossProfit')
    expect(maskCostFields(null, false)).toBeNull()
    expect(maskCostFields(date, false)).toBe(date)
  })

  it('the key decides: cost figures yes, revenue and counts no', () => {
    for (const key of ['grossProfit', 'gross_profit', 'baseGrossProfit', 'target_gross_margin', 'marginVariation', 'previous_gross_margin']) {
      expect(isCostKey(key), key).toBe(true)
    }

    for (const key of ['revenue', 'previousRevenue', 'target_revenue', 'customers', 'documents', 'quantity', 'attainment', 'costHidden']) {
      expect(isCostKey(key), key).toBe(false)
    }
  })
})

describe('SEC-003D actions with a cost figure', () => {
  const margin = {
    id: 7,
    brand_key: 'UNV',
    title: 'Proteger el margen',
    description: 'El margen del mes es 18 % contra el 25 % del objetivo.',
    metric_kind: 'revenue',
    origin_rule_code: 'inteligencia.margen-bajo-objetivo',
    baseline_value: 0.18,
    target_value: 0.25,
    result_value: null,
    evidence: { actual: 0.18, target: 0.25 },
    status: 'open',
  }
  const profit = { ...margin, id: 8, title: 'Subir la utilidad', description: 'Texto del PM', metric_kind: 'gross_profit', origin_rule_code: 'inteligencia.caida-de-venta', baseline_value: 5000, target_value: 8000, result_value: 6000 }
  const plain = { ...margin, id: 9, title: 'Recuperar clientes', metric_kind: 'revenue', origin_rule_code: 'inteligencia.clientes-por-recuperar', baseline_value: 100, target_value: 200 }

  it('detects the actions that carry cost figures: a profit or margin metric, or the margin rule', () => {
    expect(isCostAction(margin)).toBe(true)
    expect(isCostAction(profit)).toBe(true)
    expect(isCostAction({ ...plain, metric_kind: 'gross_margin' })).toBe(true)
    expect(isCostAction(plain)).toBe(false)
  })

  it('with cost access, or when it carries no cost figure, the action is returned as it is', () => {
    expect(maskActionForCost(margin, true)).toBe(margin)
    expect(maskActionForCost(plain, false)).toBe(plain)
  })

  it('without cost access: the figures and the evidence go null; the description only for the margin rule', () => {
    const hiddenMargin = maskActionForCost(margin, false) as Record<string, unknown>
    const hiddenProfit = maskActionForCost(profit, false) as Record<string, unknown>

    expect(hiddenMargin).toMatchObject({
      title: 'Proteger el margen',
      status: 'open',
      baseline_value: null,
      target_value: null,
      result_value: null,
      evidence: null,
      description: null,
      costHidden: true,
    })
    expect(hiddenProfit).toMatchObject({
      baseline_value: null,
      target_value: null,
      result_value: null,
      evidence: null,
      description: 'Texto del PM',
      costHidden: true,
    })
  })

  it('the payload of the events of a masked action goes empty', () => {
    const events = [{ id: 1, event_type: 'result_recorded', payload: { result: 6000 }, note: 'ok' }]

    expect(maskActionEventsForCost(events, true)).toEqual([{ id: 1, event_type: 'result_recorded', payload: {}, note: 'ok' }])
    expect(maskActionEventsForCost(events, false)).toBe(events)
  })
})
