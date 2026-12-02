// C-001B: the demand of the server as the sales rows the model builder reads.

import { describe, expect, it } from 'vitest'

import { buildBusinessDataModel } from '../builders'
import {
  purchasingDemandToSalesRows,
  type PurchasingDemandRow,
} from './purchasingDemand'

const row = (overrides: Partial<PurchasingDemandRow> = {}): PurchasingDemandRow => ({
  period: '2026-03',
  brand: 'UNV',
  productCode: 'P-1',
  productName: 'P-1',
  model: 'P-1',
  quantity: 12,
  revenue: 120,
  lastDate: '2026-03-13',
  ...overrides,
})

describe('C-001B purchasingDemandToSalesRows', () => {
  it('one sales row per demand row: the quantity, the revenue and the latest date; no customer, document nor cost', () => {
    expect(purchasingDemandToSalesRows({ rows: [row()] })).toEqual([{
      date: '2026-03-13',
      brand: 'UNV',
      revenue: 120,
      grossProfit: 0,
      customerId: null,
      customerName: null,
      productName: 'P-1',
      productCode: 'P-1',
      model: 'P-1',
      productStatus: null,
      quantity: 12,
      documentNumber: null,
      location: null,
      salesRep: null,
      currency: null,
    }])
  })

  it('keeps a product without name or model as it came', () => {
    const [mapped] = purchasingDemandToSalesRows({ rows: [row({ productName: null, model: null, productCode: 'X' })] })

    expect(mapped).toMatchObject({ productName: null, model: null, productCode: 'X' })
  })
})

describe('C-001B knownPeriodIds', () => {
  const rows = purchasingDemandToSalesRows({ rows: [row()] })

  it('registers the periods that had sales outside the window as empty periods', () => {
    const model = buildBusinessDataModel(rows, { knownPeriodIds: ['2025-01', '2026-03', '2025-05'] })

    expect([...model.periods.keys()].sort()).toEqual(['2025-01', '2025-05', '2026-03'])
    expect(model.periods.get('2025-05')).toMatchObject({ revenue: 0, quantity: 0, grossProfit: 0 })
    // The period that has rows keeps them.
    expect(model.periods.get('2026-03')!.quantity).toBe(12)
    expect(model.totals.quantity).toBe(12)
  })

  it('invents no product, brand nor sale', () => {
    const model = buildBusinessDataModel(rows, { knownPeriodIds: ['2025-01', '2025-05'] })

    expect(model.productPeriods.size).toBe(1)
    expect(model.brandPeriods.size).toBe(1)
    expect(model.processedRows).toBe(1)
  })

  it('ignores a value that is not a period', () => {
    const model = buildBusinessDataModel(rows, { knownPeriodIds: ['x', '2026-13', '2025-5'] })

    expect([...model.periods.keys()]).toEqual(['2026-03'])
  })

  it('without the option nothing changes', () => {
    expect([...buildBusinessDataModel(rows).periods.keys()]).toEqual(['2026-03'])
  })
})
