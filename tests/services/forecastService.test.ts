// MB-002: the month close assembled from facts, the SQL builders and the
// loading orchestration, with a fake pool (no PostgreSQL).

import { describe, expect, it, vi } from 'vitest'

import {
  BUSINESS_CALENDAR_SEED,
  createBusinessCalendar,
} from '../../server/services/businessCalendar.js'

import {
  assembleForecast,
  billedAfterImportQuery,
  buildQuality,
  computeForecast,
  datasetPeriodsQuery,
  exchangeRatesQuery,
  loadProjectSplit,
  pipelineProjectsQuery,
  projectSplitQuery,
  resolveHistory,
  unmatchedDocumentsQuery,
} from '../../server/services/forecastService.js'

import {
  resolvePeriodWindow,
} from '../../server/services/myDayRules.js'

const calendar = createBusinessCalendar([...BUSINESS_CALENDAR_SEED])
const OPEN = resolvePeriodWindow('2026-11', '2026-11-26', calendar)
const CLOSED = resolvePeriodWindow('2026-09', '2026-11-26', calendar)
const NOW = new Date('2026-11-27T12:00:00Z')

// 13 consecutive months with sales: 2025-11 .. 2026-11.
const DATASET = Array.from({ length: 13 }, (_, index) => {
  const date = new Date(Date.UTC(2025, 10 + index, 1))

  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
})

const history = (brandKey: string, revenue: number, projectRevenue = 0) =>
  DATASET.slice(6, 12).map((periodId) => ({
    periodId, brandKey, revenue, grossProfit: revenue * 0.2, projectRevenue, projectGrossProfit: projectRevenue * 0.2,
  }))

const SPLIT = [
  // November 2026 to the 26th.
  { periodId: '2026-11', brandKey: 'BELDEN', revenue: 4_000_000, grossProfit: 780_000, projectRevenue: 400_000, projectGrossProfit: 60_000 },
  { periodId: '2026-11', brandKey: 'UNVUNIVIEW', revenue: 900_000, grossProfit: 90_000, projectRevenue: 0, projectGrossProfit: 0 },
  { periodId: '2026-11', brandKey: 'GEOVISION', revenue: 0, grossProfit: 0, projectRevenue: 0, projectGrossProfit: 0 },
  ...history('BELDEN', 4_000_000, 400_000),
  ...history('UNVUNIVIEW', 1_000_000),
]

const project = (overrides: Record<string, unknown>) => ({
  projectId: 'P-1',
  name: 'Proyecto',
  brandLabel: 'BELDEN',
  brandKey: 'BELDEN',
  statusCode: '06',
  statusLabel: '06 Surtido parcialmente',
  stage: 'mature',
  closingProbability: 0.1,
  estimatedBillingDate: '2026-11-30',
  currency: 'USD',
  amountToClose: 50_000,
  customerName: 'Cliente',
  ...overrides,
})

const PROJECTS = [
  project({ projectId: 'P-06', amountToClose: 50_000 }),
  project({ projectId: 'P-05', statusCode: '05', statusLabel: '05 Esperando OC', currency: 'MXN', amountToClose: 1_000_000 }),
  project({ projectId: 'P-EUR', currency: 'EUR', amountToClose: 10_000 }),
  project({ projectId: 'P-03', statusCode: '03', stage: 'potential', closingProbability: 0.4, amountToClose: 200_000 }),
  project({ projectId: 'P-04U', statusCode: '04', stage: 'potential', brandKey: 'UNVUNIVIEW', brandLabel: 'UNV', amountToClose: 90_000 }),
  project({ projectId: 'P-NOBRAND', brandKey: null, brandLabel: null, amountToClose: 5_000 }),
  project({ projectId: 'P-OTHER', brandKey: 'HIKVISION', brandLabel: 'HIKVISION', amountToClose: 77_000 }),
]

const RATES = new Map([['MXN', 1], ['USD', 18.5]])

const base = {
  period: '2026-11',
  window: OPEN,
  dataCutoff: '2026-11-26',
  brandKeys: ['BELDEN', 'UNVUNIVIEW', 'GEOVISION'],
  labels: new Map([['BELDEN', 'BELDEN'], ['UNVUNIVIEW', 'UNV (UNIVIEW)'], ['GEOVISION', 'GEOVISION']]),
  targets: new Map([['BELDEN', { revenue: 6_000_000 }], ['UNVUNIVIEW', { revenue: 1_500_000 }]]),
  splitRows: SPLIT,
  datasetPeriods: DATASET,
  projects: PROJECTS,
  rates: RATES,
  billed: new Map<string, number>(),
  projectsImport: { uploadedAt: '2026-11-25T15:00:00.000Z' },
  documents: { conflict: 0, pendingCutoff: 0, missingSales: 0 },
  outOfStock: { counts: new Map([['BELDEN', 3]]), reason: null },
  costScope: { mode: 'all' },
  now: NOW,
}

const brandOf = (result: ReturnType<typeof assembleForecast>, key: string) => result.byBrand.get(key)!

describe('MB-002 assembly: the close of a brand', () => {
  const result = assembleForecast(base)
  const belden = brandOf(result, 'BELDEN')

  it('real sales split in transactional and billed projects, equal to the total', () => {
    expect(belden.revenue).toBe(4_000_000)
    expect(belden.transactional).toBe(3_600_000)
    expect(belden.project).toBe(400_000)
  })

  it('pipeline: 06 weighs 80 %, 05 weighs 60 %, the project without exchange rate is left out', () => {
    // P-06: 50,000 USD x 18.5 = 925,000 x 0.8 = 740,000. P-05: 1,000,000 MXN x 0.6 = 600,000.
    expect(belden.pipelineWeighted).toBe(1_340_000)
    expect(belden.pipelineRaw).toBe(1_925_000)
  })

  it('close = real + pace x remaining + weighted pipeline, and it differs from the pace of the total sales', () => {
    // Pace 3,600,000 / 18 x 2 = 400,000.
    expect(belden.paceRemaining).toBeCloseTo(400_000, 6)
    expect(belden.close).toBeCloseTo(4_000_000 + 400_000 + 1_340_000, 6)
    expect(belden.close).not.toBeCloseTo((4_000_000 / 18) * 20, 0)
    expect(belden.attainment).toBeCloseTo(5_740_000 / 6_000_000, 10)
    expect(belden.gap).toBeCloseTo(260_000, 6)
    // MB-002-HOTFIX1: the total needed to reach the quota, the weighted projects are not subtracted.
    expect(belden.neededDaily).toBe(1_000_000)
  })

  it('scenarios scale only the unrealized part with the confidence spread', () => {
    const unrealized = belden.close! - belden.revenue

    expect(belden.spread).toBeGreaterThanOrEqual(0.05)
    expect(belden.spread).toBeLessThanOrEqual(0.2)
    expect(belden.scenarios.expected.revenue).toBe(belden.close)
    expect(belden.scenarios.conservative.revenue).toBeCloseTo(belden.revenue + unrealized * (1 - belden.spread), 6)
    expect(belden.scenarios.accelerated.revenue).toBeCloseTo(belden.revenue + unrealized * (1 + belden.spread), 6)
    expect(belden.confidence.level).toBe('high')
  })

  it('a brand without pipeline closes with its own pace; one without quota has no attainment', () => {
    const unv = brandOf(result, 'UNVUNIVIEW')

    expect(unv.pipelineWeighted).toBe(0)
    expect(unv.close).toBeCloseTo(900_000 + (900_000 / 18) * 2, 6)
    const geo = brandOf(result, 'GEOVISION')

    expect(geo.close).toBe(0)
    expect(geo.attainment).toBeNull()
    expect(geo.gap).toBeNull()
  })

  it('the brand rows list only brands with sales or quota, by gap', () => {
    expect(result.brands.map((brand) => brand.brandKey)).toEqual(['UNVUNIVIEW', 'BELDEN'])
    // UNV falls 500,000 short of its quota, BELDEN 260,000: the largest gap first.
    // GEOVISION has neither: it is not listed, but Mi día can still read it.
    expect(result.byBrand.has('GEOVISION')).toBe(true)
    expect(result.brands[0]!.gap).toBeGreaterThanOrEqual(result.brands[1]!.gap!)
  })

  it('out of stock with demand by brand; "—" (null) without inventory, never 0', () => {
    expect(belden.outOfStockWithDemand).toBe(3)
    expect(brandOf(result, 'UNVUNIVIEW').outOfStockWithDemand).toBe(0)

    const without = assembleForecast({ ...base, outOfStock: { counts: null, reason: 'no-inventory-data' } })

    expect(brandOf(without, 'BELDEN').outOfStockWithDemand).toBeNull()
    expect(without.portfolio.outOfStockWithDemand).toBeNull()
    expect(without.outOfStock.reason).toBe('no-inventory-data')
  })
})

describe('MB-002 assembly: portfolio', () => {
  it('is the sum of the brands: real, pace, pipeline, close and quota', () => {
    const result = assembleForecast(base)
    const sum = (pick: (brand: ReturnType<typeof brandOf>) => number) =>
      ['BELDEN', 'UNVUNIVIEW', 'GEOVISION'].reduce((total, key) => total + pick(brandOf(result, key)), 0)

    expect(result.portfolio.revenue).toBe(4_900_000)
    expect(result.portfolio.close).toBeCloseTo(sum((brand) => brand.close!), 6)
    expect(result.portfolio.pipelineWeighted).toBe(1_340_000)
    expect(result.portfolio.target).toBe(7_500_000)
    expect(result.portfolio.attainment).toBeCloseTo(result.portfolio.close! / 7_500_000, 10)
    expect(result.portfolio.brands).toBe(3)
  })

  it('"Todas" adds the pipeline of projects without a brand; "Mis marcas" does not', () => {
    const mine = assembleForecast(base)
    const all = assembleForecast({ ...base, includeUnattributed: true, allBrands: true })

    // P-NOBRAND: 5,000 USD x 18.5 x 0.8 = 74,000.
    expect(all.portfolio.pipelineWeighted - mine.portfolio.pipelineWeighted).toBe(74_000)
    expect(mine.projects.included.map((row) => row.projectId)).not.toContain('P-NOBRAND')
    expect(all.projects.included.map((row) => row.projectId)).toContain('P-NOBRAND')
  })

  it('never lists a project of a brand outside the scope', () => {
    const result = assembleForecast(base)
    const ids = [...result.projects.included, ...result.projects.opportunity].map((row) => row.projectId)

    expect(ids).not.toContain('P-OTHER')
  })
})

describe('MB-002 assembly: projects', () => {
  const result = assembleForecast(base)

  it('lists what enters the close (05-06) by amount, with stage probability and the file probability as information', () => {
    expect(result.projects.included.map((row) => row.projectId)).toEqual(['P-05', 'P-06', 'P-EUR'].sort((a, b) => {
      const amount = (id: string) => (id === 'P-05' ? 1_000_000 : id === 'P-06' ? 925_000 : 0)

      return amount(b) - amount(a)
    }))

    const p06 = result.projects.included.find((row) => row.projectId === 'P-06')!

    expect(p06).toMatchObject({
      contribution: 'included', entersClose: true, stageProbability: 0.8, closingProbability: 0.1,
      amountMxn: 925_000, netMxn: 925_000, weightedMxn: 740_000,
    })
    expect(result.projects.included.find((row) => row.projectId === 'P-05')).toMatchObject({ stageProbability: 0.6, weightedMxn: 600_000 })
  })

  it('a project without exchange rate is listed as excluded and adds nothing', () => {
    const eur = result.projects.included.find((row) => row.projectId === 'P-EUR')!

    expect(eur).toMatchObject({ contribution: 'missing-rate', entersClose: false, weightedMxn: 0, amountMxn: null })
  })

  it('the opportunity 03-04 stays out of the close, with its amount and closing_probability', () => {
    const opportunity = result.projects.opportunity

    expect(opportunity.map((row) => row.projectId)).toEqual(['P-03', 'P-04U'])
    expect(opportunity[0]).toMatchObject({
      contribution: 'opportunity', entersClose: false, closingProbability: 0.4, amountMxn: 200_000 * 18.5, weightedMxn: null,
    })
    expect(result.projects.totals.opportunityMxn).toBe((200_000 + 90_000) * 18.5)
    // Not a cent of it is in the close.
    expect(brandOf(result, 'UNVUNIVIEW').pipelineWeighted).toBe(0)
  })

  it('takes out what the project billed after the last import, minimum 0', () => {
    const billed = new Map([['P-06', 100_000], ['P-05', 5_000_000]])
    const net = assembleForecast({ ...base, billed })
    const rows = net.projects.included

    expect(rows.find((row) => row.projectId === 'P-06')).toMatchObject({ billedAfterImportMxn: 100_000, netMxn: 825_000, weightedMxn: 660_000 })
    expect(rows.find((row) => row.projectId === 'P-05')).toMatchObject({ netMxn: 0, weightedMxn: 0 })
    expect(brandOf(net, 'BELDEN').pipelineWeighted).toBe(660_000)
  })

  it('a closed month, or no remaining days: the projects are listed but nothing enters the close', () => {
    for (const window of [CLOSED, resolvePeriodWindow('2026-11', '2026-11-30', calendar)]) {
      const closed = assembleForecast({ ...base, window })
      const p06 = closed.projects.included.find((row) => row.projectId === 'P-06')!

      expect(closed.projects.included.length).toBeGreaterThan(0)
      expect(p06.entersClose).toBe(false)
      expect(p06.contribution).toBe('no-remaining-days')
      expect(brandOf(closed, 'BELDEN').pipelineWeighted).toBe(0)
      expect(brandOf(closed, 'BELDEN').close).toBe(4_000_000)
    }
  })

  it('without a projects import the pipeline is not added', () => {
    const result2 = assembleForecast({ ...base, projectsImport: null })

    expect(brandOf(result2, 'BELDEN').pipelineWeighted).toBe(0)
    expect(result2.projects.included.find((row) => row.projectId === 'P-06')?.contribution).toBe('no-projects-import')
    expect(result2.quality.items.map((item) => item.code)).toContain('no-projects-import')
  })

  it('a project without currency is reported apart from a missing rate', () => {
    const result3 = assembleForecast({ ...base, projects: [project({ projectId: 'P-NOCUR', currency: null })] })

    expect(result3.projects.included[0]?.contribution).toBe('missing-currency')
    expect(result3.quality.items.map((item) => item.code)).toContain('missing-currency')
  })
})

describe('MB-002 assembly: the scope and the cost', () => {
  it('gross profit is null plus costHidden without cost access (never 0)', () => {
    const hidden = assembleForecast({ ...base, costScope: { mode: 'none' } })
    const belden = brandOf(hidden, 'BELDEN')

    expect(belden.grossProfit).toBeNull()
    expect(belden.costHidden).toBe(true)
    expect(hidden.portfolio.grossProfit).toBeNull()
    expect(hidden.portfolio.costHidden).toBe(true)
    expect(JSON.stringify(hidden.brands)).not.toMatch(/"grossProfit":\{/)
    // Revenue stays.
    expect(belden.revenue).toBe(4_000_000)
  })

  it('shows gross profit with cost access: real + transactional pace (the pipeline adds none)', () => {
    const belden = brandOf(assembleForecast(base), 'BELDEN')

    // Real 780,000; pace of the transactional GP: 720,000 / 18 x 2 = 80,000.
    expect(belden.grossProfit).toEqual({ actual: 780_000, projected: 860_000 })
    expect(belden.costHidden).toBe(false)
  })

  it('cost access to only some brands hides the portfolio, not the brands that are visible', () => {
    const partial = assembleForecast({ ...base, costScope: { mode: 'assigned', brandKeys: ['BELDEN'] } })

    expect(brandOf(partial, 'BELDEN').grossProfit).not.toBeNull()
    expect(brandOf(partial, 'UNVUNIVIEW').grossProfit).toBeNull()
    expect(partial.portfolio.costHidden).toBe(true)
  })
})

describe('MB-002 assembly: history and spread', () => {
  it('uses the last 6 closed periods, the consecutive check and the seasonal reference', () => {
    const resolved = resolveHistory('2026-11', DATASET)

    expect(resolved.lookback).toEqual(DATASET.slice(6, 12))
    expect(resolved.consecutive).toBe(true)
    expect(resolved.hasSeasonalReference).toBe(true)
    expect(resolveHistory('2026-11', DATASET.filter((period) => period !== '2026-03')).consecutive).toBe(false)
    expect(resolveHistory('2026-11', DATASET.slice(3)).hasSeasonalReference).toBe(false)
  })

  it('a volatile brand gets a wider spread than a stable one', () => {
    const volatile = DATASET.slice(6, 12).map((periodId, index) => ({
      periodId, brandKey: 'BELDEN', revenue: index % 2 === 0 ? 500_000 : 7_000_000, grossProfit: 0, projectRevenue: 0, projectGrossProfit: 0,
    }))
    const stable = assembleForecast(base)
    const unstable = assembleForecast({
      ...base,
      splitRows: [...SPLIT.filter((row) => !(row.brandKey === 'BELDEN' && row.periodId !== '2026-11')), ...volatile],
    })

    expect(brandOf(unstable, 'BELDEN').spread).toBeGreaterThan(brandOf(stable, 'BELDEN').spread)
  })

  it('a closed month has no spread', () => {
    expect(brandOf(assembleForecast({ ...base, window: CLOSED }), 'BELDEN').spread).toBe(0)
  })
})

describe('MB-002 quality line: only what changes the number', () => {
  it('is empty when nothing affects the close', () => {
    const quality = buildQuality({ included: [], projectsImport: { uploadedAt: '2026-11-25T10:00:00Z' }, documents: { conflict: 0, pendingCutoff: 0, missingSales: 0 }, now: NOW })

    expect(quality).toEqual({ affectsClose: false, items: [], link: { label: 'Centro de datos', path: '/data-center' } })
  })

  it('warns when the last projects import has more than 7 days', () => {
    const stale = buildQuality({ included: [], projectsImport: { uploadedAt: '2026-11-19T10:00:00Z' }, documents: null, now: NOW })
    const sevenDays = buildQuality({ included: [], projectsImport: { uploadedAt: '2026-11-20T10:00:00Z' }, documents: null, now: NOW })

    expect(stale.items).toEqual([{ code: 'projects-stale', count: 8, message: 'La última carga de proyectos tiene 8 días: los proyectos por facturar pueden estar desactualizados.' }])
    expect(sevenDays.affectsClose).toBe(false)
  })

  it('warns of a mature project of the month without exchange rate (and that it is not added)', () => {
    const result = assembleForecast(base)
    const item = result.quality.items.find((candidate) => candidate.code === 'missing-exchange-rate')

    expect(item?.count).toBe(1)
    expect(item?.message).toBe('1 proyecto 05–06 del mes sin tipo de cambio (EUR→MXN): no se suma al cierre.')
    expect(result.quality.affectsClose).toBe(true)
  })

  it('project invoices that do not reconcile or are in conflict are only a notice', () => {
    const result = assembleForecast({ ...base, projects: [], documents: { conflict: 2, pendingCutoff: 1, missingSales: 1 } })
    const item = result.quality.items.find((candidate) => candidate.code === 'unmatched-project-documents')

    expect(item?.count).toBe(4)
    expect(item?.message).toContain('no se suman ni se restan')
    // They change nothing in the numbers.
    expect(result.portfolio.close).toBe(assembleForecast({ ...base, projects: [] }).portfolio.close)
  })
})

describe('MB-002 SQL', () => {
  const brandKeys = ['BELDEN', 'UNVUNIVIEW']
  const queries = [
    projectSplitQuery('2026-05-01', '2026-11-26', brandKeys),
    pipelineProjectsQuery('2026-11-01', '2026-11-30', brandKeys, true),
    billedAfterImportQuery('2026-11-25', '2026-11-26', ['P-1']),
    exchangeRatesQuery('2026-11'),
    unmatchedDocumentsQuery('2026-11-01', '2026-11-30', '2026-10-01', '2026-11-26', brandKeys, false),
    datasetPeriodsQuery(),
  ]

  it('sends brands, dates and ids as parameters, never inside the text', () => {
    for (const query of queries) {
      expect(query.sql).not.toContain('BELDEN')
      expect(query.sql).not.toMatch(/2026-1[01]-\d\d/)
      expect(query.sql).not.toContain("'P-1'")

      const placeholders = [...new Set(query.sql.match(/\$\d+/g) ?? [])].map((item) => Number(item.slice(1)))

      expect(Math.max(0, ...placeholders)).toBe(query.params.length)
    }
  })

  it('the split reads one month window with the brand filter of the index and the project documents rule', () => {
    const { sql, params } = queries[0]!

    expect(params).toEqual(['2026-05-01', '2026-11-26', brandKeys])
    expect(sql).toContain('f.sale_date BETWEEN $1::DATE AND $2::DATE')
    expect(sql).toContain('brand_key(f.brand) = ANY($3::TEXT[])')
    expect(sql).toContain('FILTER (WHERE d.document_number IS NOT NULL)')
    // Active (not voided) documents whose number belongs to ONE active document.
    expect(sql).toContain('NOT is_voided')
    expect(sql).toContain('HAVING COUNT(*) = 1')
    expect(sql).toContain('FROM project_billings')
    // Same normalization of the document number as the reconciliation.
    expect(sql).toContain("REGEXP_REPLACE(UPPER(BTRIM(COALESCE(f.document_number, ''))), '[[:space:]]+', ' ', 'g')")
    expect(sql).toContain('GROUP BY s.period_id, s.brand_key')
  })

  it('the pipeline reads mature and potential projects of the billing month, never duplicates', () => {
    const { sql, params } = queries[1]!

    expect(params).toEqual(['2026-11-01', '2026-11-30', brandKeys, true])
    expect(sql).toContain("p.forecast_stage IN ('mature', 'potential')")
    expect(sql).toContain('NOT p.is_duplicate')
    expect(sql).toContain('p.estimated_billing_date BETWEEN $1::DATE AND $2::DATE')
    expect(sql).toContain('brand_key(p.primary_brand) IS NULL')
  })

  it('what the project billed is read after the import date only, from the sales of that range', () => {
    const { sql, params } = queries[2]!

    expect(params).toEqual(['2026-11-25', '2026-11-26', ['P-1']])
    const flatSql = sql.replace(/\s+/g, ' ')

    expect(flatSql).toContain('billing_date > $1::DATE')
    expect(flatSql).toContain('f.sale_date BETWEEN $1::DATE AND $2::DATE')
    expect(flatSql).toContain('project_id = ANY($3::TEXT[])')
    // Narrowed: only the document numbers of those projects are read.
    expect(flatSql).toContain('FROM candidate_numbers')
  })

  it('exchange rates are read to MXN of the period', () => {
    expect(queries[3]).toEqual({
      sql: expect.stringContaining("target_currency = 'MXN'"),
      params: ['2026-11'],
    })
  })

  it('it only reads', () => {
    for (const query of queries) {
      expect(query.sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE)\b/)
    }
  })

  it('loads the split rows as numbers', async () => {
    const query = vi.fn(async () => ({
      rows: [{ period_id: '2026-11', brand_key: 'BELDEN', revenue: '10.5', gross_profit: '2', project_revenue: '4', project_gross_profit: '1' }],
    }))

    expect(await loadProjectSplit({ query }, '2026-11-01', '2026-11-26', ['BELDEN'])).toEqual([
      { periodId: '2026-11', brandKey: 'BELDEN', revenue: 10.5, grossProfit: 2, projectRevenue: 4, projectGrossProfit: 1 },
    ])
  })
})

describe('MB-002 orchestration', () => {
  function fakePool() {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM brand_period_metrics') && sql.includes('DISTINCT period_id')) {
        return { rows: DATASET.map((period_id) => ({ period_id })) }
      }

      if (sql.includes('FROM brand_period_metrics')) {
        return { rows: [{ brand_key: 'BELDEN', brand_label: 'BELDEN' }] }
      }

      if (sql.includes('FROM brand_targets')) {
        return { rows: [{ brand_key: 'BELDEN', target_revenue: '6000000', target_gross_profit: null, target_gross_margin: null, working_days: 20 }] }
      }

      if (sql.includes('FROM sales_facts f') && sql.includes('project_documents d') && sql.includes('GROUP BY s.period_id')) {
        return { rows: [{ period_id: '2026-11', brand_key: 'BELDEN', revenue: '4000000', gross_profit: '780000', project_revenue: '400000', project_gross_profit: '60000' }] }
      }

      if (sql.includes('FROM projects p')) {
        return { rows: [{ project_id: 'P-06', name: 'Proyecto', primary_brand: 'BELDEN', brand_key: 'BELDEN', status_code: '06', status_label: '06', forecast_stage: 'mature', closing_probability: '0.1', estimated_billing_date: '2026-11-30', currency: 'usd', amount_to_close: '50000', customer_name: 'C' }] }
      }

      if (sql.includes('FROM exchange_rates')) {
        return { rows: [{ source_currency: 'USD', rate: '18.5' }] }
      }

      if (sql.includes('FROM data_imports')) {
        return { rows: [{ dataset_type: 'projects', id: '9', uploaded_at: new Date('2026-11-25T15:00:00Z') }] }
      }

      if (sql.includes('SUM(s.revenue) AS billed')) {
        return { rows: [{ project_id: 'P-06', billed: '100000' }] }
      }

      if (sql.includes('FROM month_documents')) {
        return { rows: [{ conflict: '0', pending_cutoff: '0', missing_sales: '0' }] }
      }

      return { rows: [] }
    })

    return { query }
  }

  it('loads and assembles: the close, the billed-after-import rule and no inventory', async () => {
    const pool = fakePool()
    const result = await computeForecast({
      pool,
      period: '2026-11',
      dataCutoff: '2026-11-26',
      calendar,
      brandKeys: ['BELDEN'],
      costScope: { mode: 'all' },
      now: NOW,
    })
    const belden = result.byBrand.get('BELDEN')!

    // 50,000 USD x 18.5 = 925,000 less 100,000 billed after the import (25 Nov) x 0.8.
    expect(belden.pipelineWeighted).toBe(660_000)
    expect(belden.close).toBeCloseTo(4_000_000 + 400_000 + 660_000, 6)
    expect(result.methodology).toBe('cierre-v1')
    expect(result.workingDays).toMatchObject({ elapsed: 18, total: 20, remaining: 2 })
    expect(result.outOfStock.reason).toBe('no-inventory-data')

    // The import date goes to the billed query as the local date of the import.
    const billedCall = pool.query.mock.calls.find((call) => String(call[0]).includes('SUM(s.revenue) AS billed')) as unknown as [string, unknown[]]

    expect(billedCall[1]).toEqual(['2026-11-25', '2026-11-26', ['P-06']])
  })

  it('does not read the history of a closed month', async () => {
    const pool = fakePool()

    await computeForecast({ pool, period: '2026-09', dataCutoff: '2026-11-26', calendar, brandKeys: ['BELDEN'], costScope: { mode: 'all' }, now: NOW })

    const splitCall = pool.query.mock.calls.find((call) => String(call[0]).includes('GROUP BY s.period_id')) as unknown as [string, unknown[]]

    expect(splitCall[1][0]).toBe('2026-09-01')
    expect(splitCall[1][1]).toBe('2026-09-30')
  })

  it('does not read sales of a period after the data cutoff', async () => {
    const pool = fakePool()
    const result = await computeForecast({ pool, period: '2026-12', dataCutoff: '2026-11-26', calendar, brandKeys: ['BELDEN'], costScope: { mode: 'all' }, now: NOW })

    expect(pool.query.mock.calls.some((call) => String(call[0]).includes('GROUP BY s.period_id'))).toBe(false)
    expect(result.byBrand.get('BELDEN')!.close).toBeNull()
  })
})

describe('PRJ-001A the close counts only the projects of the latest load', () => {
  it('the pipeline query keeps only the projects whose import is the latest completed projects import', () => {
    const { sql } = pipelineProjectsQuery('2026-12-01', '2026-12-31', ['UNVUNIVIEW'], true)

    expect(sql).toContain("p.import_id = (")
    expect(sql).toContain("i.dataset_type = 'projects' AND i.status = 'completed'")
    expect(sql).toContain('ORDER BY i.completed_at DESC NULLS LAST, i.id DESC')
    // The same ordering as loadLatestImports (the import the freshness of the pipeline is read from).
    expect(sql).toContain('LIMIT 1')
  })

  it('every pipeline of the close (Mi día, Pronóstico, brand, Inteligencia) reads the projects through that one query', async () => {
    const { readFileSync } = await import('node:fs')
    const source = readFileSync('server/services/forecastService.js', 'utf8')

    // The only read of the pipeline of projects (the other mention is the brand of an invoice, a LEFT JOIN).
    expect(source.match(/FROM projects p/g)).toHaveLength(1)
    expect(source).toContain("projectInLatestImportSql('p')")
  })
})
