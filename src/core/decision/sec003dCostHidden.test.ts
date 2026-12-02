// SEC-003D: when the sales came without the gross profit (the user has no cost access) the
// decision engines and view models never compute nor show a profit or a margin: no "$0", no 0 %.
// With cost access nothing changes.

import { describe, expect, it } from 'vitest'

import type { NormalizedSalesRow } from '../../features/data-center/importers/sales/salesTypes'
import { buildBusinessDataModel, BusinessRepository } from '../business'
import { CustomerDecisionEngine } from './customers/customerDecisionEngine'
import { buildCustomerWorkspaceViewModel } from './customers/customerWorkspaceViewModel'
import { ProductDecisionEngine } from './products/productDecisionEngine'
import { buildProductWorkspaceViewModel } from './products/productWorkspaceViewModel'
import { HIDDEN_COST_CELL, NO_COST_ACCESS_TEXT } from './costLabels'

function row(date: string, revenue: number, grossProfit: number, documentNumber: string): NormalizedSalesRow {
  return {
    date,
    brand: 'UNV',
    revenue,
    grossProfit,
    customerId: '100001',
    customerName: 'Cliente Uno',
    model: 'IPC-A',
    quantity: 1,
    documentNumber,
    location: 'CDMX',
    salesRep: 'Ana',
    currency: 'MXN',
  }
}

// What the server sends without cost access: grossProfit null, which the client keeps as 0.
const WITH_COST = [row('2026-01-05', 1000, 300, 'F1'), row('2026-02-10', 600, 180, 'F2')]
const WITHOUT_COST = WITH_COST.map((item) => ({ ...item, grossProfit: 0 }))

const repository = (rows: NormalizedSalesRow[], salesCostHidden: boolean) =>
  new BusinessRepository(buildBusinessDataModel(rows), { salesCostHidden })

const json = (value: unknown) => JSON.stringify(value)

describe('SEC-003D customer decision without cost access', () => {
  it('with cost access it is the same as before: profit and margin computed', () => {
    const decision = new CustomerDecisionEngine(repository(WITH_COST, false)).evaluate('100001', '2026-02')
    const view = buildCustomerWorkspaceViewModel(decision!)
    const card = view.cards.find((item) => item.id === 'gross-profit')

    expect(decision?.costHidden).toBe(false)
    expect(decision?.totalGrossProfit).toBe(480)
    expect(decision?.grossMargin).toBeCloseTo(0.3, 5)
    expect(card?.value).not.toBe(NO_COST_ACCESS_TEXT)
    expect(card?.helper).toMatch(/^Margen \d/)
  })

  it('without it: margin null, "Sin acceso a costos" in the card and "—" in the timeline (never $0 nor 0 %)', () => {
    const decision = new CustomerDecisionEngine(repository(WITHOUT_COST, true)).evaluate('100001', '2026-02')
    const view = buildCustomerWorkspaceViewModel(decision!)
    const card = view.cards.find((item) => item.id === 'gross-profit')

    expect(decision?.costHidden).toBe(true)
    expect(decision?.grossMargin).toBeNull()
    expect(card).toMatchObject({ value: NO_COST_ACCESS_TEXT, helper: 'Margen —' })
    expect(view.timeline.every((item) => item.grossProfitLabel === HIDDEN_COST_CELL && item.marginLabel === HIDDEN_COST_CELL)).toBe(true)
    expect(json(card)).not.toMatch(/\$\s?0(?![0-9,])|0\.0\s?%|0 %/)
    // The revenue side is untouched.
    expect(decision?.totalRevenue).toBe(1600)
  })
})

describe('SEC-003D product decision without cost access', () => {
  const evaluate = (rows: NormalizedSalesRow[], hidden: boolean) =>
    new ProductDecisionEngine(repository(rows, hidden)).evaluate('IPC-A', '2026-02')

  it('with cost access the margin is computed as before', () => {
    const decision = evaluate(WITH_COST, false)

    expect(decision?.costHidden).toBe(false)
    expect(decision?.grossMargin).toBeCloseTo(0.3, 5)
  })

  it('without it: no margin, and the view model shows "Sin acceso a costos" / "—"', () => {
    const decision = evaluate(WITHOUT_COST, true)
    const view = buildProductWorkspaceViewModel(decision!, new Map())
    const card = view.cards.find((item) => item.id === 'gross-profit')

    expect(decision?.costHidden).toBe(true)
    expect(decision?.grossMargin).toBeNull()
    expect(card).toMatchObject({ value: NO_COST_ACCESS_TEXT, helper: 'Margen —' })
    expect(view.timeline.every((item) => item.grossProfitLabel === HIDDEN_COST_CELL && item.marginLabel === HIDDEN_COST_CELL)).toBe(true)
  })
})
