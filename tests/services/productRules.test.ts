// PR-001A: the rules of "Productos" (server/services/productRules.js): the state, the availability of Mi día with the
// commercial stock, the attention, the directory (indicators, Top 10, filters, orders), the concentration in one customer
// with the real sale of each customer, the signals with their "Crear acción" bodies and the 24-month series.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import { MY_DAY_RULES } from '../../server/services/myDayRules.js'
import { MY_DAY_AVAILABILITY_RULES, isProjectsWarehouse as isProjectsWarehouseOfMiDia, resolveSalesWindow } from '../../server/services/myDayAvailabilityRules.js'
import { BRAND_INTELLIGENCE_RULES } from '../../server/services/brandIntelligenceRules.js'
import { PRODUCT_EXPORT_COLUMNS, productExportRow } from '../../server/services/productExport.js'
import {
  PRODUCT_RULES,
  assembleProductDirectory,
  attentionOf,
  availabilityByItem,
  buildDirectoryRows,
  buildProductSeries,
  buildProductSignals,
  concentrationOf,
  isProjectsWarehouse,
  monthsBetween,
  productState,
  productWindows,
} from '../../server/services/productRules.js'

const CUTOFF = '2026-12-10'
const WINDOW = resolveSalesWindow(CUTOFF)!

type Inventory = { catalogStatus: string | null, onHand: number, projectsOnHand: number, pendingReceiptUnits: number, positions: number | null }

const fact = (overrides: Record<string, unknown> = {}) => ({
  itemKey: 'IPC-A1',
  itemCode: 'IPC-A1',
  model: 'Cámara bala',
  description: 'Cámara IP bala 2MP exterior',
  brandKey: 'UNVUNIVIEW',
  brandLabel: 'UNV (UNIVIEW)',
  commercialStatus: 'B',
  revenue: 1000,
  previousRevenue: 1000,
  currentRows: 3,
  previousRows: 3,
  quantity: 10,
  customers: 2,
  lastSaleDate: '2026-12-05',
  demandUnits: 0,
  lostCustomers: 0,
  inventory: null as Inventory | null,
  ...overrides,
})

const stock = (overrides: Partial<Inventory> = {}): Inventory => ({
  catalogStatus: 'DE LINEA',
  onHand: 100,
  projectsOnHand: 0,
  pendingReceiptUnits: 0,
  positions: 3,
  ...overrides,
})

describe('PR-001A the named constants are the ones that already exist (no new numbers)', () => {
  it('reuses the decline, the minimum amount, the coverage, the window and the catalog status of the other screens', () => {
    expect(PRODUCT_RULES.declineThreshold).toBe(MY_DAY_RULES.attentionDeclineThreshold)
    expect(PRODUCT_RULES.declineThreshold).toBe(-0.15)
    expect(PRODUCT_RULES.minimumListedAmount).toBe(BRAND_INTELLIGENCE_RULES.minimumListedAmount)
    expect(PRODUCT_RULES.lowStockCoverageDays).toBe(MY_DAY_AVAILABILITY_RULES.lowStockCoverageDays)
    expect(PRODUCT_RULES.lowStockCoverageDays).toBe(30)
    expect(PRODUCT_RULES.demandWindowMonths).toBe(MY_DAY_AVAILABILITY_RULES.salesWindowMonths)
    expect(PRODUCT_RULES.catalogStatus).toBe('DE LINEA')
    expect(PRODUCT_RULES.lostCustomers).toBe(MY_DAY_RULES.lostCustomers)
  })

  it('the decisions of Juan are constants with a name: 2 months, status E, 50 %, the warehouse of the projects', () => {
    expect(PRODUCT_RULES.dormantMonths).toBe(2)
    expect(PRODUCT_RULES.newCommercialStatus).toBe('E')
    expect(PRODUCT_RULES.concentrationShare).toBe(0.5)
    expect(PRODUCT_RULES.universeMonths).toBe(12)
    expect(PRODUCT_RULES.projectsWarehouse).toContain('002 CDMX : PROYECTOS')
    expect(PRODUCT_RULES.attentionPrecedence).toEqual(['out_of_stock', 'low_stock', 'decline', 'to_recover'])
  })

  it('the Product Health, the fixed probabilities, the BCG, the adoption and the Radar are not rules of the server', () => {
    const source = readFileSync(join(process.cwd(), 'server', 'services', 'productRules.js'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')

    expect(source).not.toMatch(/healthScore|bcg|adoption|radar|recoveryProbability/i)
  })
})

describe('PR-001A the state of the product', () => {
  it('Nuevo is the status E of the master, whatever its sales', () => {
    expect(productState({ commercialStatus: 'E', lastSaleDate: null, period: '2026-12' })).toBe('new')
    expect(productState({ commercialStatus: 'E', lastSaleDate: '2025-01-10', period: '2026-12' })).toBe('new')
  })

  it('Activo is a sale in the last 2 months (the period and the one before); Dormido is 2 months or more without a sale', () => {
    expect(productState({ commercialStatus: 'A', lastSaleDate: '2026-12-02', period: '2026-12' })).toBe('active')
    expect(productState({ commercialStatus: 'A', lastSaleDate: '2026-11-30', period: '2026-12' })).toBe('active')
    expect(productState({ commercialStatus: 'A', lastSaleDate: '2026-10-31', period: '2026-12' })).toBe('dormant')
    expect(productState({ commercialStatus: null, lastSaleDate: '2025-06-01', period: '2026-12' })).toBe('dormant')
  })

  it('PR-001A-HOTFIX1: the status E is Nuevo ALWAYS in the rows of the directory, with or without a sale in the last 2 months', () => {
    const windows = productWindows('2026-12', CUTOFF, EMPTY_CALENDAR)
    const rows = buildDirectoryRows([
      fact({ itemKey: 'E1', itemCode: 'E1', commercialStatus: 'E', lastSaleDate: '2026-12-02' }),
      fact({ itemKey: 'E2', itemCode: 'E2', commercialStatus: 'E', lastSaleDate: '2026-03-02', revenue: 0, previousRevenue: 0, currentRows: 0, customers: 0 }),
      fact({ itemKey: 'E3', itemCode: 'E3', commercialStatus: 'E', lastSaleDate: null, revenue: 0, previousRevenue: 0, currentRows: 0, customers: 0 }),
      fact({ itemKey: 'D1', itemCode: 'D1', commercialStatus: 'D', lastSaleDate: '2026-03-02', revenue: 0, previousRevenue: 0, currentRows: 0, customers: 0 }),
    ], { windows, declineEvaluable: true })

    expect(rows.map((row: { itemKey: string, state: { code: string } }) => [row.itemKey, row.state.code])).toEqual([['E1', 'new'], ['E2', 'new'], ['E3', 'new'], ['D1', 'dormant']])
  })

  it('without any sale it is Dormido, and the A-E status is only a separate attribute', () => {
    expect(productState({ commercialStatus: 'A', lastSaleDate: null, period: '2026-12' })).toBe('dormant')
    expect(productState({ commercialStatus: null, lastSaleDate: '2026-12-01', period: '2026-12' })).toBe('active')
    expect(monthsBetween('2026-09', '2026-12')).toBe(3)
  })
})

describe('PR-001A the warehouse of the projects is not commercial', () => {
  it('PR-001A-HOTFIX1: the warehouse of the projects is ONE rule for Mi día and Productos (the same names, the same function)', () => {
    expect(PRODUCT_RULES.projectsWarehouse).toBe(MY_DAY_AVAILABILITY_RULES.projectsWarehouse)
    expect(isProjectsWarehouse).toBe(isProjectsWarehouseOfMiDia)
    expect(MY_DAY_AVAILABILITY_RULES.projectsWarehouse).toEqual(['PROYECTOS', '002 CDMX : PROYECTOS'])
  })

  it('knows it by the importer alias and by the NetSuite name, without capitals nor repeated spaces', () => {
    for (const name of ['PROYECTOS', '002 CDMX : PROYECTOS', ' 002  cdmx :  proyectos ']) {
      expect(isProjectsWarehouse(name), name).toBe(true)
    }

    for (const name of ['CEDIS CDMX', 'VENTAS CDMX', '002 CDMX : CEDIS', '']) {
      expect(isProjectsWarehouse(name), name).toBe(false)
    }
  })

  it('an article with stock only in the projects warehouse is out of stock for the commercial rules', () => {
    // The read gives the COMMERCIAL existence (the projects warehouse apart): 0 here, 50 apart.
    const facts = [fact({ itemKey: 'P1', itemCode: 'P1', demandUnits: 90, inventory: stock({ onHand: 0, projectsOnHand: 50 }) })]
    const availability = availabilityByItem(facts, WINDOW, CUTOFF)

    expect(availability.get('P1')).toMatchObject({ kind: 'out-of-stock', hasDemand: true, coverageDays: null })
  })

  it('the coverage does not count the projects warehouse either', () => {
    // 91 days of window and 91 units: 1 unit a day. Commercial 20 -> 20 days (low stock); 200 apart do not change it.
    const facts = [fact({ itemKey: 'P2', itemCode: 'P2', demandUnits: WINDOW.days, inventory: stock({ onHand: 20, projectsOnHand: 200 }) })]

    expect(availabilityByItem(facts, WINDOW, CUTOFF).get('P2')).toMatchObject({ kind: 'low-stock', coverageDays: 20 })
  })
})

describe('PR-001A the availability is the one of Mi día', () => {
  const availability = (inventory: Inventory | null, demandUnits: number) =>
    availabilityByItem([fact({ itemKey: 'X', itemCode: 'X', demandUnits, inventory })], WINDOW, CUTOFF).get('X') ?? null

  it('de línea, existence 0: agotado; with demand it is "con demanda", without it is not', () => {
    expect(availability(stock({ onHand: 0 }), 30)).toMatchObject({ kind: 'out-of-stock', hasDemand: true })
    expect(availability(stock({ onHand: 0 }), 0)).toMatchObject({ kind: 'out-of-stock', hasDemand: false })
    // A net sale <= 0 (returns) is no demand.
    expect(availability(stock({ onHand: 0 }), -4)).toMatchObject({ kind: 'out-of-stock', hasDemand: false })
  })

  it('coverage of 30 days or less is low stock; one day more is not', () => {
    expect(availability(stock({ onHand: 30 }), WINDOW.days)).toMatchObject({ kind: 'low-stock', coverageDays: 30 })
    expect(availability(stock({ onHand: 31 }), WINDOW.days)).toMatchObject({ kind: null, coverageDays: 31 })
  })

  it('only the articles de línea are classified (the coverage is still told)', () => {
    expect(availability(stock({ catalogStatus: 'DESCONTINUADO', onHand: 0 }), 30)).toMatchObject({ kind: null })
    expect(availability(stock({ catalogStatus: null, onHand: 10 }), WINDOW.days)).toMatchObject({ kind: null, coverageDays: 10 })
  })

  it('an article that is not in the latest inventory has no availability (missing, not 0)', () => {
    expect(availability(null, 50)).toBeNull()
    expect(availability(stock({ onHand: 50 }), 0)).toMatchObject({ kind: null, coverageDays: null })
  })
})

describe('PR-001A "requieren atención"', () => {
  const base = { revenue: 10_000, previousRevenue: 10_000, declineEvaluable: true }

  it('the first that applies: agotado con demanda, por agotarse, caída, clientes por recuperar', () => {
    expect(attentionOf({ ...base, availabilityKind: 'out-of-stock', hasDemand: true, lostCustomers: 2 })).toBe('out_of_stock')
    expect(attentionOf({ ...base, availabilityKind: 'low-stock', hasDemand: true, revenue: 5000 })).toBe('low_stock')
    expect(attentionOf({ ...base, revenue: 8000, lostCustomers: 3 })).toBe('decline')
    expect(attentionOf({ ...base, lostCustomers: 1 })).toBe('to_recover')
    expect(attentionOf(base)).toBeNull()
  })

  it('agotado WITHOUT demand is not attention', () => {
    expect(attentionOf({ ...base, availabilityKind: 'out-of-stock', hasDemand: false })).toBeNull()
  })

  it('the decline is -15 % or worse, never before business day 10 of an open month, and needs a base', () => {
    expect(attentionOf({ ...base, revenue: 8500 })).toBe('decline')
    expect(attentionOf({ ...base, revenue: 8501 })).toBeNull()
    expect(attentionOf({ ...base, revenue: 100, declineEvaluable: false })).toBeNull()
    expect(attentionOf({ ...base, previousRevenue: 0, revenue: 0 })).toBeNull()
  })

  it('PR-001A-HOTFIX1: the decline also needs a drop of at least the minimum listed amount ($1,000), as in Clientes', () => {
    // -45 % but only $900 less: not attention. -33 % and exactly $1,000 less: attention.
    expect(attentionOf({ revenue: 1100, previousRevenue: 2000, declineEvaluable: true })).toBeNull()
    expect(attentionOf({ revenue: 2000, previousRevenue: 3000, declineEvaluable: true })).toBe('decline')
    expect(attentionOf({ revenue: 2001, previousRevenue: 3000, declineEvaluable: true })).toBeNull()
    expect(PRODUCT_RULES.minimumListedAmount).toBe(1000)
  })
})

describe('PR-001A the directory', () => {
  const windows = productWindows('2026-12', CUTOFF, EMPTY_CALENDAR)
  const facts = [
    fact({ itemKey: 'A', itemCode: 'A-100', model: 'Domo', description: 'Domo PTZ', revenue: 5000, previousRevenue: 4000, customers: 4, commercialStatus: 'A', inventory: stock({ onHand: 500 }), demandUnits: 91 }),
    fact({ itemKey: 'B', itemCode: 'B-200', model: 'Bala', description: 'Cámara bala', revenue: 3000, previousRevenue: 6000, customers: 2, commercialStatus: 'B', inventory: stock({ onHand: 10 }), demandUnits: 91 }),
    fact({ itemKey: 'C', itemCode: 'C-300', model: 'Grabador', description: 'NVR 16 canales', revenue: 0, previousRevenue: 0, currentRows: 0, previousRows: 0, customers: 0, commercialStatus: null, lastSaleDate: '2026-08-01', inventory: stock({ onHand: 0 }), demandUnits: 30 }),
    fact({ itemKey: 'D', itemCode: 'D-400', model: null, description: null, revenue: 800, previousRevenue: 800, customers: 1, commercialStatus: 'E', inventory: null, lostCustomers: 2 }),
  ]
  const rows = buildDirectoryRows(facts, { windows, declineEvaluable: true })
  const directory = (options: Record<string, unknown> = {}) => assembleProductDirectory(rows, { declineEvaluable: true, ...options })

  it('every row has the columns of the table: key, model, brand, A-E, state, reason, stock, coverage, sale, variation, customers, last sale', () => {
    const row = directory().page.rows.find((item: { itemKey: string }) => item.itemKey === 'B')

    expect(row).toMatchObject({
      itemCode: 'B-200',
      model: 'Bala',
      brandLabel: 'UNV (UNIVIEW)',
      commercialStatus: 'B',
      state: { code: 'active', label: 'Activo' },
      attention: { code: 'low_stock' },
      available: 10,
      coverageDays: 10,
      revenue: 3000,
      previousRevenue: 6000,
      variationPercentage: -0.5,
      customers: 2,
      lastSaleDate: '2026-12-05',
    })
    expect(row.rawVariation).toBeUndefined()
    expect(row.currentRows).toBeUndefined()
  })

  it('the states: Nuevo (E), Activo and Dormido; the status A-E is apart', () => {
    const byKey = Object.fromEntries(directory().page.rows.map((row: { itemKey: string, state: { code: string }, commercialStatus: string | null }) => [row.itemKey, [row.state.code, row.commercialStatus]]))

    expect(byKey).toEqual({ A: ['active', 'A'], B: ['active', 'B'], C: ['dormant', null], D: ['new', 'E'] })
  })

  it('an article that is not in the inventory has "—" (null) in the stock columns, never 0', () => {
    const row = directory().page.rows.find((item: { itemKey: string }) => item.itemKey === 'D')

    expect(row.available).toBeNull()
    expect(row.coverageDays).toBeNull()
    expect(row.pendingReceiptUnits).toBeNull()
  })

  it('the indicators: with sale in the period, sale, Top 10 share, agotados con demanda and por agotarse', () => {
    const { kpis } = directory()

    expect(kpis).toMatchObject({
      products: 4,
      withSales: 3,
      revenue: 8800,
      previousRevenue: 10800,
      outOfStockWithDemand: 1,
      lowStock: 1,
      stateCounts: { new: 1, active: 2, dormant: 1 },
      statusCounts: { A: 1, B: 1, C: 0, D: 0, E: 1, none: 1 },
    })
    expect(kpis.top10.revenue).toBe(8800)
    expect(kpis.top10.sharePercent).toBe(1)
    expect(kpis.attentionProducts).toBe(3)
    expect(kpis.attentionByReason).toEqual({ out_of_stock: 1, low_stock: 1, decline: 0, to_recover: 1 })
  })

  it('the Top 10 is by sale of the period with its share of the total', () => {
    const { top10 } = directory()

    expect(top10.map((row: { itemKey: string }) => row.itemKey)).toEqual(['A', 'B', 'D'])
    expect(top10[0].sharePercent).toBeCloseTo(5000 / 8800)
  })

  it('"requieren atención" keeps the rows with a reason; "—" is a row with none', () => {
    const attention = directory({ filter: 'attention' }).page

    expect(attention.total).toBe(3)
    expect(attention.rows.map((row: { itemKey: string }) => row.itemKey).sort()).toEqual(['B', 'C', 'D'])
    expect(directory().page.rows.find((row: { itemKey: string }) => row.itemKey === 'A').attention).toBeNull()
  })

  it('filters by the status A-E and searches the key, the model and the description without accents', () => {
    expect(directory({ status: 'E' }).page.rows.map((row: { itemKey: string }) => row.itemKey)).toEqual(['D'])
    expect(directory({ q: 'camara' }).page.rows.map((row: { itemKey: string }) => row.itemKey)).toEqual(['B'])
    expect(directory({ q: 'ptz' }).page.rows.map((row: { itemKey: string }) => row.itemKey)).toEqual(['A'])
    expect(directory({ q: 'c-300' }).page.rows.map((row: { itemKey: string }) => row.itemKey)).toEqual(['C'])
  })

  it('the orders: sale, growth, decline, coverage (the lowest first, "—" always last), last sale and name', () => {
    const keys = (options: Record<string, unknown>) => directory(options).page.rows.map((row: { itemKey: string }) => row.itemKey)

    expect(keys({})).toEqual(['A', 'B', 'D', 'C'])
    expect(keys({ sort: 'growth' })[0]).toBe('A')
    expect(keys({ sort: 'decline' })[0]).toBe('B')
    expect(keys({ sort: 'coverage' })).toEqual(['B', 'A', 'C', 'D'].filter((key) => key !== 'C' && key !== 'D').concat(['C', 'D']))
    expect(keys({ sort: 'coverage', direction: 'asc' }).slice(0, 2)).toEqual(['A', 'B'])
    expect(keys({ sort: 'name' })).toEqual(['A', 'B', 'C', 'D'])
  })

  it('pages the table', () => {
    const page = directory({ limit: 2, offset: 2 }).page

    expect(page).toMatchObject({ total: 4, hasMore: false })
    expect(page.rows).toHaveLength(2)
    expect(directory({ limit: 2, offset: 0 }).page.hasMore).toBe(true)
  })

  it('before business day 10 of an open month the variation is "—" but the decline is not judged', () => {
    const early = buildDirectoryRows(facts, { windows, declineEvaluable: false })
    const result = assembleProductDirectory(early, { declineEvaluable: false })
    const row = result.page.rows.find((item: { itemKey: string }) => item.itemKey === 'B')

    expect(row.variation).toBeNull()
    expect(row.variationPercentage).toBeNull()
    expect(row.attention.code).toBe('low_stock')
    expect(result.kpis.variation).toBeNull()
    // The order still uses the real difference.
    expect(assembleProductDirectory(early, { declineEvaluable: false, sort: 'decline' }).page.rows[0].itemKey).toBe('B')
  })

  it('the Excel has the columns of the table and the same figures, with the period and the cutoff on every row', () => {
    const row = directory().page.rows.find((item: { itemKey: string }) => item.itemKey === 'B')
    const exported = productExportRow(row, { period: '2026-12', cutoff: CUTOFF })

    expect(PRODUCT_EXPORT_COLUMNS.map((column) => column.label)).toEqual(expect.arrayContaining(['Clave', 'Modelo', 'Marca', 'Estatus A–E', 'Estado', 'Motivo', 'Disponible', 'Cobertura (días)', 'Venta', 'Variación %', 'Clientes', 'Última venta', 'Periodo', 'Fecha de corte']))
    expect(exported).toMatchObject({ itemCode: 'B-200', commercialStatus: 'B', state: 'Activo', reason: 'Por agotarse', available: 10, revenue: 3000, variationPercentage: -0.5, period: '2026-12', cutoff: CUTOFF })
    expect(Object.keys(exported)).toEqual(PRODUCT_EXPORT_COLUMNS.map((column) => column.key))
    // A missing stock is empty, never 0; no profit in the file.
    expect(productExportRow(directory().page.rows.find((item: { itemKey: string }) => item.itemKey === 'D'), { period: '2026-12', cutoff: CUTOFF }).available).toBeNull()
    expect(JSON.stringify(PRODUCT_EXPORT_COLUMNS)).not.toMatch(/gross|utilidad|margen|costo/i)
  })
})

describe('PR-001A the concentration in ONE customer, with the real sale of each customer', () => {
  const customers = [
    { customerId: 'C1', customerName: 'Cliente 1', revenue: 600, excluded: false },
    { customerId: 'C2', customerName: 'Cliente 2', revenue: 300, excluded: false },
    { customerId: 'C3', customerName: 'Cliente 3', revenue: 100, excluded: false },
  ]

  it('one alert when a customer weighs 50 % or more of the 12-month sale of the product', () => {
    expect(concentrationOf(customers, 1000)).toMatchObject({ alert: true, threshold: 0.5, topCustomer: { customerId: 'C1', sharePercent: 0.6 } })
    expect(concentrationOf(customers.map((customer) => ({ ...customer, revenue: customer.revenue * 0.8 })), 1000).alert).toBe(false)
    // Exactly 50 % is an alert.
    expect(concentrationOf([{ customerId: 'C1', customerName: 'C', revenue: 500, excluded: false }], 1000).alert).toBe(true)
  })

  it('the denominator is the whole sale of the product (the sales with no customer code count)', () => {
    expect(concentrationOf(customers, 2000).topCustomer?.sharePercent).toBe(0.3)
    expect(concentrationOf(customers, 2000).alert).toBe(false)
  })

  it('an excluded account (manufacturer or generic) never triggers it: the first customer that is not excluded counts', () => {
    const result = concentrationOf([{ customerId: 'MOSTRADOR', customerName: 'Mostrador', revenue: 900, excluded: true }, ...customers], 1000)

    expect(result.topCustomer?.customerId).toBe('C1')
    expect(result.alert).toBe(true)
    expect(concentrationOf([{ customerId: 'MOSTRADOR', customerName: 'Mostrador', revenue: 900, excluded: true }], 1000)).toMatchObject({ alert: false, topCustomer: null })
  })

  it('without sale there is no share and no alert', () => {
    expect(concentrationOf([], 0)).toMatchObject({ alert: false, topCustomer: null })
    expect(concentrationOf(customers, 0)).toMatchObject({ alert: false })
  })
})

describe('PR-001A the signals of the ficha and their "Crear acción" bodies', () => {
  const product = { itemKey: 'IPC-A1', itemCode: 'IPC-A1', model: 'Cámara bala' }
  const quiet = {
    product,
    period: '2026-12',
    brandLabel: 'UNV (UNIVIEW)',
    declineEvaluable: true,
    stock: null,
    inventory: null,
    monthlyDemandRevenue: 4000,
    current: { revenue: 1000, previousRevenue: 1000 },
    concentration: concentrationOf([], 0),
    lost: { count: 0, baseRevenue: 0, top: [] },
  }

  it('a quiet product has no signal', () => {
    expect(buildProductSignals(quiet)).toEqual([])
  })

  it('the six signals, each with its rule code, horizon, brand and the product as the origin entity', () => {
    const signals = buildProductSignals({
      ...quiet,
      stock: { kind: 'out-of-stock', hasDemand: true, coverageDays: null, avgDailyUnits: 1, avgMonthlyUnits: 30, netUnits: 91 },
      current: { revenue: 5000, previousRevenue: 1000 },
      concentration: concentrationOf([{ customerId: 'C1', customerName: 'Cliente 1', revenue: 600, excluded: false }], 1000),
      lost: { count: 2, baseRevenue: 3000, top: [{ customerId: 'C9', customerName: 'Cliente 9', baseRevenue: 2000 }, { customerId: 'C8', customerName: 'Cliente 8', baseRevenue: 1000 }] },
    })
    const lowStock = buildProductSignals({
      ...quiet,
      stock: { kind: 'low-stock', hasDemand: true, coverageDays: 12.5, avgDailyUnits: 2, avgMonthlyUnits: 60, netUnits: 182 },
      inventory: { onHand: 25 },
      current: { revenue: 700, previousRevenue: 2000 },
    })

    expect(signals.map((signal) => signal.ruleCode).sort()).toEqual([
      'product.concentration',
      'product.growth',
      'product.lost-customers',
      'product.out-of-stock',
    ])
    expect(lowStock.map((signal) => signal.ruleCode).sort()).toEqual(['product.decline', 'product.low-stock'])

    for (const signal of [...signals, ...lowStock]) {
      expect(signal.create).toMatchObject({
        brandId: 'UNV (UNIVIEW)',
        periodId: '2026-12',
        origin: 'rule',
        originEntityType: 'product',
        originEntityId: 'IPC-A1',
        originRuleCode: signal.ruleCode,
      })
      expect(['immediate', 'short', 'medium']).toContain(signal.create.horizon)
      expect(['revenue', 'units']).toContain(signal.create.metricKind)
    }
  })

  it('the risks come first, the largest impact first, then the opportunity', () => {
    const signals = buildProductSignals({
      ...quiet,
      stock: { kind: 'out-of-stock', hasDemand: true, coverageDays: null, avgDailyUnits: 1, avgMonthlyUnits: 30, netUnits: 91 },
      monthlyDemandRevenue: 100,
      current: { revenue: 5000, previousRevenue: 1000 },
      lost: { count: 1, baseRevenue: 3000, top: [{ customerId: 'C9', customerName: 'Cliente 9', baseRevenue: 3000 }] },
    })

    expect(signals.map((signal) => signal.id)).toEqual(['lost-customers', 'out-of-stock', 'growth'])
  })

  it('agotado WITHOUT demand gives no signal; the decline and the growth wait for business day 10', () => {
    expect(buildProductSignals({ ...quiet, stock: { kind: 'out-of-stock', hasDemand: false, coverageDays: null, avgDailyUnits: 0, avgMonthlyUnits: 0, netUnits: 0 } })).toEqual([])
    expect(buildProductSignals({ ...quiet, declineEvaluable: false, current: { revenue: 100, previousRevenue: 1000 } })).toEqual([])
    expect(buildProductSignals({ ...quiet, declineEvaluable: false, current: { revenue: 9000, previousRevenue: 1000 } })).toEqual([])
  })

  it('PR-001A-HOTFIX1: the decline signal needs the minimum drop too', () => {
    expect(buildProductSignals({ ...quiet, current: { revenue: 1100, previousRevenue: 2000 } })).toEqual([])
    expect(buildProductSignals({ ...quiet, current: { revenue: 2000, previousRevenue: 3000 } }).map((signal) => signal.id)).toEqual(['decline'])
  })

  it('the growth needs the minimum amount and +15 %; the concentration alert needs 50 %', () => {
    expect(buildProductSignals({ ...quiet, current: { revenue: 1500, previousRevenue: 1000 } })).toEqual([])
    expect(buildProductSignals({ ...quiet, current: { revenue: 1150, previousRevenue: 1000 } })).toEqual([])
    expect(buildProductSignals({ ...quiet, current: { revenue: 2600, previousRevenue: 2000 } })).toEqual([])
    expect(buildProductSignals({ ...quiet, current: { revenue: 2600, previousRevenue: 1000 } }).map((signal) => signal.id)).toEqual(['growth'])
    expect(buildProductSignals({ ...quiet, concentration: concentrationOf([{ customerId: 'C1', customerName: 'C', revenue: 490, excluded: false }], 1000) })).toEqual([])
  })
})

describe('PR-001A the 24 months of the series', () => {
  it('24 months oldest first; a month without sales is missing data (null), never 0', () => {
    const series = buildProductSeries('2026-12', [{ period: '2026-12', revenue: 1000, grossProfit: 250, costHidden: false, quantity: 10, customers: 3 }])

    expect(series).toHaveLength(24)
    expect(series[0]!.period).toBe('2025-01')
    expect(series[23]).toMatchObject({ period: '2026-12', hasSales: true, revenue: 1000, grossProfit: 250, margin: 0.25, quantity: 10, customers: 3 })
    expect(series[10]).toMatchObject({ hasSales: false, revenue: null, grossProfit: null, margin: null, quantity: null, customers: null })
  })

  it('without cost access the profit and the margin are null (never 0), the sale stays', () => {
    const [last] = buildProductSeries('2026-12', [{ period: '2026-12', revenue: 1000, grossProfit: null, costHidden: true, quantity: 10, customers: 3 }]).slice(-1)

    expect(last).toMatchObject({ revenue: 1000, grossProfit: null, margin: null, costHidden: true })
  })
})

describe('PR-001A the windows are the ones of Clientes plus the demand of Mi día', () => {
  it('the period, the comparable window, "por recuperar", the 12-month universe, the year and the 3 months of demand', () => {
    const windows = productWindows('2026-12', CUTOFF, EMPTY_CALENDAR)

    expect(windows.comparison).toMatchObject({ currentFrom: '2026-12-01', currentTo: '2026-12-10' })
    expect(windows.loss).toMatchObject({ baseFrom: '2026-09', inactiveFrom: '2026-10', inactiveTo: '2026-11' })
    expect(windows.universe).toEqual({ from: '2026-01', to: '2026-12' })
    expect(windows.year.current).toEqual({ from: '2025-12', to: '2026-11' })
    expect(windows.demand).toMatchObject({ to: CUTOFF, months: 3 })
  })
})
