// PR-001A-HOTFIX2: the TOTAL of the period of Productos is ALL the sales of the view (the rule of Marcas), split into the products of the
// table, the articles outside the directory and "Otras ventas sin artículo" (lines that are not a product). Nothing is lost.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import {
  OTHER_SALES_LABEL,
  PRODUCT_RULES,
  assembleProductDirectory,
  buildDirectoryRows,
  buildSalesTotals,
  productWindows,
} from '../../server/services/productRules.js'
import {
  linesWithoutProductQuery,
  loadProductDirectory,
  salesTotalsOf,
} from '../../server/services/productsService.js'
import {
  PERIOD_METRICS_QUERY,
  formatReconciliation,
  periodToReconcile,
  reconcileTotals,
} from '../../server/scripts/reconcileProductsTotal.js'

const CUTOFF = '2026-12-10'
const PERIOD = '2026-12'
const windows = productWindows(PERIOD, CUTOFF, EMPTY_CALENDAR)
const flat = (sql: string) => sql.replace(/\s+/g, ' ')

describe('PR-001A-HOTFIX2 the total is split without losing anything', () => {
  it('total = the table + the articles outside the directory + the lines without article', () => {
    const totals = buildSalesTotals({ total: 1000, previousTotal: 900, listed: 700, previousListed: 650, unlisted: -150, previousUnlisted: -20, unlistedProducts: 3 })

    expect(totals).toMatchObject({ revenue: 1000, previousRevenue: 900, listed: { revenue: 700, previousRevenue: 650 } })
    expect(totals.otherSales).toMatchObject({
      label: 'Otras ventas sin artículo',
      // 1000 - 700 = 300: the articles outside the directory (-150) and the lines that are not an article (450).
      revenue: 300,
      previousRevenue: 250,
      unlisted: { revenue: -150, previousRevenue: -20, products: 3 },
      withoutProduct: { revenue: 450, previousRevenue: 270 },
    })
    expect(OTHER_SALES_LABEL).toBe('Otras ventas sin artículo')
    expect(totals.listed.revenue + totals.otherSales.revenue).toBe(totals.revenue)
  })

  it('money has two decimals and never "-0"', () => {
    const totals = buildSalesTotals({ total: 100.004, previousTotal: 0, listed: 100.001, previousListed: 0, unlisted: 0, previousUnlisted: 0 })

    expect(totals.otherSales.withoutProduct.revenue).toBe(0)
    expect(Object.is(totals.otherSales.withoutProduct.revenue, -0)).toBe(false)
    expect(Object.is(totals.otherSales.previousRevenue, -0)).toBe(false)
    expect(totals.revenue).toBe(100)
  })

  it('the total of the directory is the total of the view (Marcas), the Top 10 share is over it, the variation too', () => {
    const rows = buildDirectoryRows([
      { itemKey: 'A', itemCode: 'A', model: null, description: null, brandKey: 'X', brandLabel: 'X', commercialStatus: 'B', revenue: 600, previousRevenue: 500, currentRows: 2, previousRows: 2, quantity: 1, customers: 1, lastSaleDate: '2026-12-02', demandUnits: 0, lostCustomers: 0, inventory: null },
      { itemKey: 'B', itemCode: 'B', model: null, description: null, brandKey: 'X', brandLabel: 'X', commercialStatus: 'B', revenue: 100, previousRevenue: 100, currentRows: 1, previousRows: 1, quantity: 1, customers: 1, lastSaleDate: '2026-12-02', demandUnits: 0, lostCustomers: 0, inventory: null },
    ], { windows, declineEvaluable: true })
    const totals = buildSalesTotals({ total: 1000, previousTotal: 800, listed: 700, previousListed: 600, unlisted: -100, previousUnlisted: 0, unlistedProducts: 1 })
    const { kpis, top10 } = assembleProductDirectory(rows, { declineEvaluable: true, totals })

    expect(kpis).toMatchObject({ revenue: 1000, previousRevenue: 800, variation: 200, variationPercentage: 0.25, listed: { revenue: 700 } })
    expect(kpis.otherSales).toMatchObject({ revenue: 300, unlisted: { revenue: -100 }, withoutProduct: { revenue: 400 } })
    expect(kpis.top10).toMatchObject({ revenue: 700, sharePercent: 0.7 })
    expect(top10[0].sharePercent).toBe(0.6)
  })

  it('without the total of the sales (a read without it) the total is what the table adds up to', () => {
    const rows = buildDirectoryRows([
      { itemKey: 'A', itemCode: 'A', model: null, description: null, brandKey: 'X', brandLabel: 'X', commercialStatus: null, revenue: 600, previousRevenue: 500, currentRows: 2, previousRows: 2, quantity: 1, customers: 1, lastSaleDate: '2026-12-02', demandUnits: 0, lostCustomers: 0, inventory: null },
    ], { windows, declineEvaluable: true })
    const { kpis } = assembleProductDirectory(rows, { declineEvaluable: true })

    expect(kpis).toMatchObject({ revenue: 600, listed: { revenue: 600 }, otherSales: null })
  })

  it('the note of the indicator tells where the total comes from', () => {
    expect(PRODUCT_RULES.notes.total).toContain('TODA la venta de la vista')
    expect(PRODUCT_RULES.notes.total).toContain('otras ventas sin artículo')
    expect(PRODUCT_RULES.notes.total).toContain('Nada se pierde')
  })
})

describe('PR-001A-HOTFIX2 the read of the total', () => {
  const sale = (key: string, revenue: number, previous: number, universe = true) => ({
    item_key: key, item_code: key, model: null, brand: 'UNV (UNIVIEW)', brand_key: 'UNVUNIVIEW', revenue, current_rows: 1, quantity: 1, customers: 1,
    previous_revenue: previous, previous_rows: 1, last_sale: '2026-12-05', demand_units: 0, demand_revenue: 0, in_universe: universe, commercial_status: 'B', description: null, in_master: true, lost_customers: 0,
  })

  it('salesTotalsOf: the window total is the one of Marcas; what the table does not list is the rest', () => {
    const salesRows = [sale('A', 600, 500), sale('B', 100, 100), sale('NOTA', -150, -20, false), sale('CERO', 0, 0, false)]
    const facts = [
      { itemKey: 'A', revenue: 600, previousRevenue: 500 },
      { itemKey: 'B', revenue: 100, previousRevenue: 100 },
    ]
    const totals = salesTotalsOf({ salesRows, facts, windowTotals: new Map([['current', 1000], ['previous', 800]]) })

    expect(totals).toMatchObject({ revenue: 1000, previousRevenue: 800, listed: { revenue: 700, previousRevenue: 600 } })
    // NOTA (-150) is an article outside the directory; CERO has no revenue in either window (it is not counted as a product).
    expect(totals.otherSales.unlisted).toEqual({ revenue: -150, previousRevenue: -20, products: 1 })
    // 1000 - 700 - (-150) = 450 are lines that are not an article.
    expect(totals.otherSales.withoutProduct).toEqual({ revenue: 450, previousRevenue: 220 })
  })

  it('loadProductDirectory asks for ALL the sales of the window with the function of Marcas and puts it in the indicators', async () => {
    const calls: Array<{ sql: string, values: unknown[] }> = []
    const pool = {
      async query(sql: string, values: unknown[] = []) {
        const text = flat(sql)

        calls.push({ sql: text, values })

        if (text.includes('identity_map') && text.includes('in_universe')) {
          return { rows: [sale('A', 600, 500), sale('NOTA', -150, -20, false)] }
        }

        if (text.includes('CROSS JOIN LATERAL (VALUES')) {
          return { rows: [{ key: 'current', revenue: '1000.50' }, { key: 'previous', revenue: '800' }] }
        }

        return { rows: [] }
      },
    }
    const result = await loadProductDirectory(pool, { brandKeys: null, period: PERIOD, cutoff: '2026-12-16', calendar: EMPTY_CALENDAR })
    const total = calls.find((call) => call.sql.includes('CROSS JOIN LATERAL (VALUES'))!

    // Todas: no brand filter, the two windows of the comparison (the very ones of the table).
    expect(total.sql).not.toContain('brand_key(f.brand)')
    expect(total.values).toEqual(expect.arrayContaining(['current', '2026-12-01', '2026-12-16', 'previous', '2026-11-01']))
    expect(result.kpis).toMatchObject({ revenue: 1000.5, previousRevenue: 800, listed: { revenue: 600 } })
    expect(result.kpis!.otherSales).toMatchObject({ label: 'Otras ventas sin artículo', revenue: 400.5, unlisted: { revenue: -150, products: 1 }, withoutProduct: { revenue: 550.5 } })
  })

  it('a PM total is the one of its brands (the same as Marcas "Mis marcas")', async () => {
    const calls: Array<{ sql: string, values: unknown[] }> = []
    const pool = {
      async query(sql: string, values: unknown[] = []) {
        calls.push({ sql: flat(sql), values })

        return { rows: [] }
      },
    }

    await loadProductDirectory(pool, { brandKeys: ['UNVUNIVIEW'], period: PERIOD, cutoff: '2026-12-16', calendar: EMPTY_CALENDAR })

    const total = calls.find((call) => call.sql.includes('CROSS JOIN LATERAL (VALUES'))!

    expect(total.sql).toContain('brand_key(f.brand) = ANY($1::TEXT[])')
    expect(total.values[0]).toEqual(['UNVUNIVIEW'])
  })

  it('the lines that are not a product, by cause: no brand (only in Todas), no name, code nor model, and the identified ones', () => {
    const all = linesWithoutProductQuery(null, windows)
    const sql = flat(all.text)

    expect(sql).toContain("WHEN NULLIF(BTRIM(f.brand), '') IS NULL THEN 'no_brand'")
    expect(sql).toContain("THEN 'no_identity'")
    expect(sql).toContain("ELSE 'identified'")
    expect(sql).not.toContain('brand_key(f.brand)')
    expect(all.values).toEqual(['2026-12-01', '2026-12-10'])

    const pm = linesWithoutProductQuery(['UNVUNIVIEW'], windows)

    expect(flat(pm.text)).toContain('brand_key(f.brand) = ANY($1::TEXT[])')
    expect(pm.values).toEqual([['UNVUNIVIEW'], '2026-12-01', '2026-12-10'])
  })
})

describe('PR-001A-HOTFIX2 the reconciliation of the total (read only)', () => {
  const kpis = {
    revenue: 1000,
    listed: { revenue: 700 },
    otherSales: { revenue: 300, unlisted: { revenue: -150, products: 2 }, withoutProduct: { revenue: 450 } },
  }
  const lines = [
    { category: 'no_brand', lines: 3, revenue: 300, positive: 300, negative: 0 },
    { category: 'no_identity', lines: 2, revenue: 150, positive: 150, negative: 0 },
    { category: 'identified', lines: 500, revenue: 550, positive: 700, negative: -150 },
  ]
  const unlistedProducts = [
    { itemKey: 'NOTA DE CREDITO', itemCode: 'NOTA DE CREDITO', brand: 'UNV', revenue: -120, lastSale: '2026-01-03' },
    { itemKey: 'DESCUENTO', itemCode: 'DESCUENTO', brand: 'ZKTECO', revenue: -30, lastSale: null },
  ]

  it('says both numbers and that they agree, and explains the rest line by line (nothing unexplained)', () => {
    const result = reconcileTotals({ kpis, windowRevenue: 1000, periodMetrics: { withBrand: 700, withoutBrand: 300 }, lines, unlistedProducts })

    expect(result.difference).toBe(0)
    expect(result.marcas).toMatchObject({ windowRevenue: 1000, periodWithBrand: 700, periodWithoutBrand: 300, periodTotal: 1000 })
    expect(result.otherSales).toMatchObject({ withoutProduct: 450, noBrand: { lines: 3, revenue: 300 }, noIdentity: { lines: 2, revenue: 150 }, unexplained: 0 })
    expect(result.unlisted).toMatchObject({ revenue: -150, products: 2, negative: -150, positive: 0 })
    expect(result.topUnlisted.map((item) => item.itemKey)).toEqual(['NOTA DE CREDITO', 'DESCUENTO'])
  })

  it('a difference with Marcas or an unexplained line is flagged, never hidden', () => {
    const result = reconcileTotals({ kpis: { ...kpis, revenue: 1000 }, windowRevenue: 998.5, periodMetrics: { withBrand: 700, withoutBrand: 298 }, lines: [{ category: 'no_brand', lines: 1, revenue: 100, positive: 100, negative: 0 }], unlistedProducts: [] })
    const text = formatReconciliation(result, { scope: 'todas las marcas', period: '2026-11', from: '2026-11-01', to: '2026-11-30' })

    expect(result.difference).toBe(1.5)
    expect(result.otherSales.unexplained).toBe(350)
    expect(text).toContain('✗ REVISAR')
  })

  it('prints the table in Spanish: the Productos total, the three numbers of Marcas, the split and the articles outside the directory', () => {
    const result = reconcileTotals({ kpis, windowRevenue: 1000, periodMetrics: { withBrand: 700, withoutBrand: 300 }, lines, unlistedProducts })
    const text = formatReconciliation(result, { scope: 'todas las marcas', period: '2026-11', from: '2026-11-01', to: '2026-11-30', limit: 1 })

    expect(text).toContain('Total del periodo · Productos contra Marcas · todas las marcas · 2026-11 (2026-11-01 a 2026-11-30)')
    expect(text).toContain('Productos · total del directorio')
    expect(text).toContain('$1,000.00')
    expect(text).toContain('✓ el total de Productos es el de Marcas')
    expect(text).toContain('Otras ventas sin artículo: líneas que no son un producto')
    expect(text).toContain('sin marca (3 líneas)')
    expect(text).toContain('sin nombre, código ni modelo (2 líneas)')
    expect(text).toContain('Artículos fuera del directorio (2)')
    expect(text).toContain('NOTA DE CREDITO')
    expect(text).not.toContain('DESCUENTO')
  })

  it('the period is YYYY-MM or the month of the cutoff; the sum of the brand pages is a SELECT of the month', () => {
    expect(periodToReconcile(null, '2026-12-03')).toBe('2026-12')
    expect(periodToReconcile('2026-11', '2026-12-03')).toBe('2026-11')
    expect(() => periodToReconcile('nov', '2026-12-03')).toThrow('--period debe ser YYYY-MM')
    expect(flat(PERIOD_METRICS_QUERY)).toContain('FROM brand_period_metrics WHERE period_id = $1')
  })

  it('is read only and has no copy of the rules: the total and the universe come from the reads of the endpoint', () => {
    const source = readFileSync(join(process.cwd(), 'server', 'scripts', 'reconcileProductsTotal.js'), 'utf8')

    expect(source).toContain('openReadOnlyPool')
    expect(source).not.toMatch(/from '\.\.\/db\/pool\.js'/)
    expect(source).not.toMatch(/\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+(TABLE|INDEX|VIEW)|DROP\s+|ALTER\s+TABLE|TRUNCATE)\b/i)
    expect(source).toContain('loadProductDirectory')
    expect(source).toContain('loadWindowRevenue')
    expect(source).toContain('mergeDirectoryFacts')
  })
})
