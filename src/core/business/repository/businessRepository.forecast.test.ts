import {
  describe,
  expect,
  it,
} from 'vitest'

import {
  buildBusinessDataModel,
} from '../builders'

import {
  BusinessRepository,
} from './businessRepository'

import type {
  NormalizedSalesRow,
} from '../../../features/data-center/importers/sales/salesTypes'

const rows: NormalizedSalesRow[] = [
  '2026-01-15',
  '2026-02-15',
  '2026-03-15',
].map((date) => ({
  date,
  brand: 'UNV',
  revenue: 100,
  grossProfit: 25,
  customerId: 'C-1',
  customerName: 'Cliente Uno',
  productName: 'CI111UNI21',
  productCode: 'CI111UNI21',
  model: 'IPC-A',
  quantity: 1,
  documentNumber: `F-${date}`,
  location: 'CDMX',
  salesRep: null,
  currency: 'MXN',
}))

describe('FW-003 BusinessRepository Forecast Inventory integration', () => {
  it('publica inteligencia de cobertura sin inventar stock cuando falta la fuente', () => {
    const repository = new BusinessRepository(
      buildBusinessDataModel(
        rows,
        {
          brandTargets: [
            {
              brandId: 'UNV',
              periodId: '2026-03',
              targetRevenue: 500,
              workingDays: 22,
            },
          ],
        },
      ),
    )

    const report =
      repository.forecast.getInventoryIntelligenceReport()

    expect(report.methodologyVersion).toBe(
      'forecast-inventory-v1',
    )
    expect(report.status).toBe('partial')
    expect(report.summary.stockoutRisks).toBe(0)
  })
})

// MB-002B: Compras reads the inventory intelligence through
// BusinessRepository.purchasingForecast; repository.forecast is only that.
describe('MB-002B BusinessRepository forecast after the cleanup', () => {
  it('repository.forecast only exposes the inventory intelligence', () => {
    const repository = new BusinessRepository(
      buildBusinessDataModel(rows),
    )
    const api = repository.forecast as unknown as Record<string, unknown>

    expect(typeof api.getInventoryIntelligenceReport).toBe('function')

    for (const removed of ['getFoundation', 'getProjectAwareReport', 'getPortfolioBaselineProjection', 'getSeries']) {
      expect(api[removed], removed).toBeUndefined()
    }

    expect(
      (repository as unknown as Record<string, unknown>).getProjectAwareForecastReport,
    ).toBeUndefined()
  })

  it('Compras still gets its forecast report, built from the same inventory intelligence', () => {
    const repository = new BusinessRepository(
      buildBusinessDataModel(rows),
    )
    const purchasing = repository.getPurchasingForecastReport()

    expect(repository.purchasingForecast.getReport()).toEqual(purchasing)
    expect(purchasing.items).toEqual([])
    expect(purchasing.summary).toBeDefined()
  })
})
