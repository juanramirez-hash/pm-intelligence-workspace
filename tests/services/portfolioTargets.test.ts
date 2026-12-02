// EX-001-HOTFIX1: margin target and gross profit target of the portfolio, against the brand
// page, with REAL targets in brand_targets (an in-memory table that answers both SQL
// statements). The earlier parity tests mocked `grossMargin: null` on both sides, so they did
// not see that the brand page carried the margin target and the portfolio did not.
//
//   - one brand: the portfolio is the brand page, exactly (margin and gross profit);
//   - several brands: the margin is weighted by the revenue target (not averaged);
//   - incomplete coverage: null (margin and gross profit, each by its own coverage).

import { describe, expect, it } from 'vitest'

import {
  seriesDifferences,
} from '../../server/scripts/simulateMyDayViews.js'

import {
  buildMonthlySeries,
} from '../../server/services/brandRules.js'

import {
  annualTargetFrom,
  loadPortfolioTargetsRange,
  loadTargetsRange,
} from '../../server/services/brandsService.js'

import {
  memoryTargetsPool,
  type MemoryTarget,
} from '../helpers/memoryBrandTargets'

const TARGETS: MemoryTarget[] = [
  // BELDEN: 08 consistent; 09 gross profit and margin loaded independently (300 / 1200 is not 0.2);
  // 10 only the revenue target.
  { brand: 'BELDEN', period: '2026-08', revenue: 1000, grossProfit: 200, margin: 0.2 },
  { brand: 'BELDEN', period: '2026-09', revenue: 1200, grossProfit: 300, margin: 0.2 },
  { brand: 'BELDEN', period: '2026-10', revenue: 1000, grossProfit: null, margin: null },
  // An OLDER row of BELDEN 08 with another margin: the latest row of each brand and month rules.
  { brand: 'BELDEN', period: '2026-08', revenue: 900, grossProfit: 90, margin: 0.9, updatedAt: -5 },
  // UNV: 08 complete; 09 margin but no gross profit; 10 complete.
  { brand: 'UNVUNIVIEW', period: '2026-08', revenue: 3000, grossProfit: 1200, margin: 0.4 },
  { brand: 'UNVUNIVIEW', period: '2026-09', revenue: 2000, grossProfit: null, margin: 0.3 },
  { brand: 'UNVUNIVIEW', period: '2026-10', revenue: 1500, grossProfit: 600, margin: 0.4 },
  // ZKTECO: a margin but NO revenue target in 08: it is not a brand with a revenue target.
  { brand: 'ZKTECO', period: '2026-08', revenue: null, grossProfit: null, margin: 0.5 },
]

const pool = memoryTargetsPool(TARGETS)

const seriesOf = (targetRows: unknown[]) => buildMonthlySeries({
  endPeriod: '2026-10',
  months: 4,
  metricRows: [],
  targetRows,
  cutoff: '2026-10-31',
})

const portfolio = (brandKeys: string[] | null) => loadPortfolioTargetsRange(pool, brandKeys, '2026-07', '2026-10')
const brandPage = (brandKey: string) => loadTargetsRange(pool, brandKey, '2026-07', '2026-10')
const monthOf = (rows: Array<{ periodId: string }>, periodId: string) => rows.find((row) => row.periodId === periodId)

describe('EX-001-HOTFIX1 a portfolio of one brand is the brand page, with a margin target', () => {
  it.each(['BELDEN', 'UNVUNIVIEW', 'ZKTECO'])('%s: the same target rows, margin and gross profit included', async (brand) => {
    const fromBrandPage = await brandPage(brand)
    const fromPortfolio = await portfolio([brand])

    expect(fromPortfolio).toEqual(fromBrandPage)
  })

  it('carries the stored margin (0.2) on both sides, the case the earlier tests did not have', async () => {
    expect(monthOf(await brandPage('BELDEN'), '2026-08')).toMatchObject({ revenue: 1000, grossProfit: 200, grossMargin: 0.2 })
    expect(monthOf(await portfolio(['BELDEN']), '2026-08')).toMatchObject({ revenue: 1000, grossProfit: 200, grossMargin: 0.2 })
  })

  it('does not infer: margin 0.2 with a gross profit of 300 over 1200 (0.25) stays 0.2; missing stays null', async () => {
    const rows = await portfolio(['BELDEN'])

    expect(monthOf(rows, '2026-09')).toMatchObject({ grossProfit: 300, grossMargin: 0.2 })
    expect(monthOf(rows, '2026-10')).toMatchObject({ revenue: 1000, grossProfit: null, grossMargin: null })
  })

  it.each(['BELDEN', 'UNVUNIVIEW', 'ZKTECO'])('%s: the 24-month series of the brand page and of the portfolio match in every target field', async (brand) => {
    const differences = seriesDifferences(
      seriesOf(await brandPage(brand)),
      seriesOf(await portfolio([brand])),
    )

    expect(differences).toEqual([])
  })
})

describe('EX-001-HOTFIX1 several brands: the margin is weighted by the revenue target', () => {
  it('08: margin = (1000 x 0.2 + 3000 x 0.4) / 4000 = 0.35 and gross profit = 200 + 1200', async () => {
    const august = monthOf(await portfolio(['BELDEN', 'UNVUNIVIEW']), '2026-08')

    expect(august).toMatchObject({ revenue: 4000, grossProfit: 1400 })
    expect(august?.grossMargin).toBeCloseTo(0.35, 12)
  })

  it('margins are NOT averaged: the simple average of 0.2 and 0.4 would be 0.3', async () => {
    expect((await portfolio(['BELDEN', 'UNVUNIVIEW'])).find((row) => row.periodId === '2026-08')?.grossMargin).not.toBeCloseTo(0.3, 3)
  })

  it('the latest row of each brand and month rules (the older margin 0.9 of BELDEN is ignored)', async () => {
    expect(monthOf(await portfolio(['BELDEN']), '2026-08')).toMatchObject({ revenue: 1000, grossMargin: 0.2 })
  })

  it('a brand with a margin but no revenue target (ZKTECO 08) does not block nor weigh', async () => {
    const august = monthOf(await portfolio(['BELDEN', 'UNVUNIVIEW', 'ZKTECO']), '2026-08')

    expect(august?.grossMargin).toBeCloseTo(0.35, 12)
    expect(august).toMatchObject({ revenue: 4000, grossProfit: 1400 })
  })

  it('Todas (no brand filter) uses every target loaded, with the same rule', async () => {
    const august = monthOf(await portfolio(null), '2026-08')

    expect(august?.grossMargin).toBeCloseTo(0.35, 12)
    expect(august?.grossProfit).toBe(1400)
  })
})

describe('EX-001-HOTFIX1 incomplete coverage is null, for the margin and for the gross profit', () => {
  it('09: UNV has a margin but no gross profit target -> gross profit null; the margin is weighted (0.2625)', async () => {
    const september = monthOf(await portfolio(['BELDEN', 'UNVUNIVIEW']), '2026-09')

    expect(september).toMatchObject({ revenue: 3200, grossProfit: null })
    // (1200 x 0.2 + 2000 x 0.3) / 3200
    expect(september?.grossMargin).toBeCloseTo(0.2625, 12)
  })

  it('10: BELDEN has a revenue target but no margin and no gross profit target -> both null', async () => {
    expect(monthOf(await portfolio(['BELDEN', 'UNVUNIVIEW']), '2026-10')).toMatchObject({
      revenue: 2500,
      grossProfit: null,
      grossMargin: null,
    })
  })

  it('a month nobody has a target in does not exist (no row, never a 0)', async () => {
    expect(monthOf(await portfolio(['BELDEN', 'UNVUNIVIEW']), '2026-07')).toBeUndefined()
  })

  it('with one brand more in the set, a missing figure makes the whole figure null (not a partial sum)', async () => {
    // BELDEN alone has gross profit 300 in 09; with UNV (no gross profit) the sum would be a partial 300.
    expect(monthOf(await portfolio(['BELDEN']), '2026-09')?.grossProfit).toBe(300)
    expect(monthOf(await portfolio(['BELDEN', 'UNVUNIVIEW']), '2026-09')?.grossProfit).toBeNull()
  })
})

describe('EX-001-HOTFIX1 what did not change', () => {
  it('the revenue target and the annual quota are the same sums as before', async () => {
    const rows = await portfolio(['BELDEN', 'UNVUNIVIEW'])

    expect(rows.map((row) => row.revenue)).toEqual([4000, 3200, 2500])
    expect(annualTargetFrom(rows, 2026)).toEqual({ revenue: 9700, monthsWithTarget: 3 })
  })

  it('the series of a portfolio shows the margin target of several brands in the target of each month', async () => {
    const series = seriesOf(await portfolio(['BELDEN', 'UNVUNIVIEW']))
    const august = series.find((month: { periodId: string }) => month.periodId === '2026-08')

    expect(august?.target).toMatchObject({ revenue: 4000, grossProfit: 1400 })
    expect(august?.target.grossMargin).toBeCloseTo(0.35, 12)
  })

  it('the cost still hides them: no cost access -> null margin and gross profit target', async () => {
    const hidden = buildMonthlySeries({
      endPeriod: '2026-10',
      months: 4,
      metricRows: [],
      targetRows: await portfolio(['BELDEN', 'UNVUNIVIEW']),
      cutoff: '2026-10-31',
      costVisible: false,
    })
    const august = hidden.find((month: { periodId: string }) => month.periodId === '2026-08')

    expect(august?.target).toEqual({ revenue: 4000, grossProfit: null, grossMargin: null })
  })
})
