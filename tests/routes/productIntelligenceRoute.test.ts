// PR-001A: GET /api/products, GET /api/products/export and GET /api/products/:itemKey (view, scope, validation, cost,
// answer, the Excel, the mount), with the SQL services mocked.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const services = vi.hoisted(() => ({
  loadProductDirectory: vi.fn(),
  loadProductFicha: vi.fn(),
}))

vi.mock('../../server/services/productsService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...services,
}))

const myDay = vi.hoisted(() => ({ loadDataCutoff: vi.fn() }))

vi.mock('../../server/services/myDayService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...myDay,
}))

vi.mock('../../server/services/businessCalendar.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  loadBusinessCalendar: vi.fn(async () => ({ empty: true })),
}))

import { createProductIntelligenceRouter } from '../../server/routes/productIntelligence.js'

function buildResponse() {
  const res = { status: vi.fn(), json: vi.fn(), set: vi.fn() }

  res.status.mockReturnValue(res)
  res.json.mockReturnValue(res)
  res.set.mockReturnValue(res)

  return res
}

type Layer = { route?: { path: string, stack: Array<{ handle: (req: unknown, res: ReturnType<typeof buildResponse>) => unknown }> }, handle: (req: unknown, res: ReturnType<typeof buildResponse>, next?: () => void) => unknown }

async function call(path: string, req: Record<string, unknown>) {
  const router = createProductIntelligenceRouter({ query: vi.fn() }) as unknown as { stack: Layer[] }
  const res = buildResponse()

  for (const layer of router.stack.filter((item) => !item.route)) {
    let proceeded = false

    await layer.handle(req, res, () => { proceeded = true })

    if (!proceeded) {
      return res
    }
  }

  await router.stack.find((layer) => layer.route?.path === path)!.route!.stack[0]!.handle(req, res)

  return res
}

const ADMIN = { id: 1, scope: 'all', brandIds: [], writeAccess: true, costAccess: true }
const PM = { id: 2, scope: 'assigned', brandIds: ['UNV (UNIVIEW)', 'ZKTECO'], writeAccess: true, costAccess: false }
const bodyOf = (res: ReturnType<typeof buildResponse>) => res.json.mock.calls[0]![0]
const directoryRequest = (authUser: unknown, query: Record<string, unknown> = {}) => ({ authUser, query, params: {} })
const fichaRequest = (authUser: unknown, query: Record<string, unknown> = {}, itemKey = 'IPC-A1') => ({ authUser, query, params: { itemKey } })

const ROW = {
  itemKey: 'IPC-A1',
  itemCode: 'IPC-A1',
  model: 'Cámara bala',
  brandLabel: 'UNV (UNIVIEW)',
  brandKey: 'UNVUNIVIEW',
  commercialStatus: 'B',
  state: { code: 'active', label: 'Activo' },
  attention: { code: 'low_stock', label: 'Por agotarse', detail: 'Cobertura de 12 días' },
  available: 12,
  projectsOnHand: 3,
  pendingReceiptUnits: 0,
  coverageDays: 12,
  revenue: 1000,
  previousRevenue: 800,
  variation: 200,
  variationPercentage: 0.25,
  customers: 2,
  lastSaleDate: '2026-11-25',
}

const DIRECTORY = {
  windows: { comparison: { basis: 'equivalent-working-days', currentFrom: '2026-11-01', currentTo: '2026-11-26' }, demand: { from: '2026-08-27', to: '2026-11-26', days: 92, months: 3 } },
  evaluation: { evaluable: true, elapsed: 19, total: 21, minWorkingDays: 10 },
  empty: false,
  inventory: { coverage: { complete: true, source: 'items' }, hasCatalogStatus: true, freshness: { status: 'up-to-date' } },
  kpis: { products: 1, withSales: 1, revenue: 1000 },
  top10: [ROW],
  page: { total: 1, hasMore: false, rows: [ROW] },
}

const FICHA = {
  itemKey: 'IPC-A1',
  windows: { comparison: { basis: 'equivalent-working-days' }, demand: { months: 3 } },
  evaluation: { evaluable: true },
  header: { itemKey: 'IPC-A1', commercialStatus: 'B' },
  kpis: {},
  series: [{ period: '2026-10', costHidden: false }, { period: '2026-11', costHidden: true }],
  inventory: { branches: [] },
  customers: { top: [] },
  signals: [],
}

beforeEach(() => {
  vi.clearAllMocks()
  myDay.loadDataCutoff.mockResolvedValue('2026-11-26')
  services.loadProductDirectory.mockResolvedValue(DIRECTORY)
  services.loadProductFicha.mockResolvedValue(FICHA)
})

describe('PR-001A the view: Mis marcas / Todas', () => {
  it('"mine" is the default: the brands of the user', async () => {
    await call('/', directoryRequest(PM))

    expect(services.loadProductDirectory.mock.calls[0]![1].brandKeys).toEqual(['UNVUNIVIEW', 'ZKTECO'])
  })

  it('"all" needs team-wide scope: a PM gets 403', async () => {
    const res = await call('/', directoryRequest(PM, { view: 'all' }))

    expect(res.status).toHaveBeenCalledWith(403)
    expect(services.loadProductDirectory).not.toHaveBeenCalled()
  })

  it('a team-wide user: "all" and "mine" without assignments read every brand (null)', async () => {
    await call('/', directoryRequest(ADMIN, { view: 'all' }))
    await call('/', directoryRequest(ADMIN))

    expect(services.loadProductDirectory.mock.calls[0]![1].brandKeys).toBeNull()
    expect(services.loadProductDirectory.mock.calls[1]![1].brandKeys).toBeNull()
  })

  it('an invalid view is 400; without a session 401; a scope without commercial access 403', async () => {
    expect((await call('/', directoryRequest(ADMIN, { view: 'otra' }))).status).toHaveBeenCalledWith(400)
    expect((await call('/', directoryRequest(undefined))).status).toHaveBeenCalledWith(401)
    expect((await call('/', directoryRequest({ ...ADMIN, scope: 'pricing' }))).status).toHaveBeenCalledWith(403)
  })
})

describe('PR-001A directory answer and validation', () => {
  it('passes period, search, status A-E, filter, sort and paging, and answers the blocks with the named constants', async () => {
    const res = await call('/', directoryRequest(ADMIN, {
      period: '2026-10', q: ' domo ', status: 'E', filter: 'attention', sort: 'coverage', dir: 'asc', limit: '20', offset: '40', sections: 'summary,table',
    }))
    const input = services.loadProductDirectory.mock.calls[0]![1]

    expect(input).toMatchObject({
      period: '2026-10', q: 'domo', status: 'E', filter: 'attention', sort: 'coverage', direction: 'asc', limit: 20, offset: 40, sections: ['summary', 'table'],
    })
    expect(bodyOf(res)).toMatchObject({
      ok: true,
      view: 'mine',
      period: '2026-10',
      rulesVersion: 'productos-v1',
      comparison: DIRECTORY.windows.comparison,
      declineEvaluation: DIRECTORY.evaluation,
      kpis: DIRECTORY.kpis,
      page: DIRECTORY.page,
      status: 'E',
      rules: { dormantMonths: 2, concentrationShare: 0.5, lowStockCoverageDays: 30, minimumListedAmount: 1000, declineThreshold: -0.15 },
    })
    expect(bodyOf(res).periods).toHaveLength(12)
    expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store')
  })

  it('page of 50 by default, 500 at most; invalid values are 400', async () => {
    await call('/', directoryRequest(ADMIN))

    expect(services.loadProductDirectory.mock.calls[0]![1]).toMatchObject({ limit: 50, offset: 0, filter: 'all', sort: 'revenue', direction: 'desc', status: '' })

    for (const query of [{ limit: '501' }, { limit: '0' }, { filter: 'x' }, { sort: 'x' }, { dir: 'x' }, { status: 'F' }, { status: 'a' }, { sections: 'x' }, { period: '2020-01' }, { q: 'a'.repeat(101) }]) {
      expect((await call('/', directoryRequest(ADMIN, query))).status, JSON.stringify(query)).toHaveBeenCalledWith(400)
    }
  })

  it('every sort the screen offers is accepted', async () => {
    for (const sort of ['revenue', 'growth', 'decline', 'coverage', 'last-sale', 'name']) {
      const res = await call('/', directoryRequest(ADMIN, { sort }))

      expect(res.status, sort).not.toHaveBeenCalled()
    }
  })

  it('the directory carries no profit or cost field (SEC-003D has nothing to hide there)', async () => {
    const res = await call('/', directoryRequest(ADMIN))

    expect(JSON.stringify(bodyOf(res))).not.toMatch(/grossProfit|gross_profit|margin|costHidden/i)
  })

  it('without sales: an answer with no data, not an error', async () => {
    myDay.loadDataCutoff.mockResolvedValue(null)

    expect(bodyOf(await call('/', directoryRequest(ADMIN)))).toMatchObject({ ok: true, period: null, reason: 'no-sales-data', kpis: null })
  })

  it('a period without a comparison window answers with the reason', async () => {
    services.loadProductDirectory.mockResolvedValue({ empty: true, windows: {}, evaluation: {} })

    expect(bodyOf(await call('/', directoryRequest(ADMIN)))).toMatchObject({ ok: true, reason: 'no-comparison-window', kpis: null })
  })

  it('a failure is a 500 without details', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    try {
      services.loadProductDirectory.mockRejectedValue(new Error('boom'))

      const res = await call('/', directoryRequest(ADMIN))

      expect(res.status).toHaveBeenCalledWith(500)
      expect(res.json).toHaveBeenCalledWith({ ok: false, error: 'No se pudo consultar el directorio de productos' })
    } finally {
      log.mockRestore()
    }
  })
})

describe('PR-001A "Descargar Excel"', () => {
  it('asks for the same filters without paging, the whole list up to the maximum plus one (to know if it was cut)', async () => {
    await call('/export', directoryRequest(PM, { q: 'domo', status: 'A', filter: 'attention', sort: 'name', dir: 'asc' }))

    expect(services.loadProductDirectory.mock.calls[0]![1]).toMatchObject({
      brandKeys: ['UNVUNIVIEW', 'ZKTECO'], q: 'domo', status: 'A', filter: 'attention', sort: 'name', direction: 'asc', limit: 20001, offset: 0, sections: ['table'],
    })
  })

  it('the file has the columns and the rows of the screen, decided by the server', async () => {
    const body = bodyOf(await call('/export', directoryRequest(ADMIN)))

    expect(body).toMatchObject({ ok: true, maxRows: 20000, truncated: false, total: 1 })
    expect(body.columns.map((column: { key: string }) => column.key)).toContain('coverageDays')
    expect(body.rows[0]).toMatchObject({ itemCode: 'IPC-A1', commercialStatus: 'B', state: 'Activo', reason: 'Por agotarse', available: 12, revenue: 1000, variationPercentage: 0.25, period: '2026-11', cutoff: '2026-11-26' })
  })

  it('says when the list was cut at the maximum', async () => {
    services.loadProductDirectory.mockResolvedValue({ ...DIRECTORY, page: { total: 20001, hasMore: false, rows: Array.from({ length: 20001 }, () => ROW) } })

    expect(bodyOf(await call('/export', directoryRequest(ADMIN)))).toMatchObject({ truncated: true, total: 20000 })
  })

  it('has the scope and the validation of the directory', async () => {
    expect((await call('/export', directoryRequest(PM, { view: 'all' }))).status).toHaveBeenCalledWith(403)
    expect((await call('/export', directoryRequest(ADMIN, { status: 'Z' }))).status).toHaveBeenCalledWith(400)
  })

  it('without sales: an empty file, not an error', async () => {
    myDay.loadDataCutoff.mockResolvedValue(null)

    expect(bodyOf(await call('/export', directoryRequest(ADMIN)))).toMatchObject({ ok: true, reason: 'no-sales-data', total: 0, rows: [] })
  })
})

describe('PR-001A ficha', () => {
  it('answers the blocks and tells whether any month hides the profit', async () => {
    const res = await call('/:itemKey', fichaRequest(ADMIN))

    expect(bodyOf(res)).toMatchObject({
      ok: true, header: FICHA.header, costHidden: true, rulesVersion: 'productos-v1', inventory: FICHA.inventory, customers: FICHA.customers, signals: [],
    })
    expect(services.loadProductFicha.mock.calls[0]![1]).toMatchObject({ itemKey: 'IPC-A1', brandKeys: null, period: '2026-11' })
  })

  it('the cost scope of the user goes to the service (SEC-003D)', async () => {
    await call('/:itemKey', fichaRequest(PM))

    expect(services.loadProductFicha.mock.calls[0]![1].costScope).toEqual({ mode: 'none' })

    await call('/:itemKey', fichaRequest({ ...PM, costAccess: true }))

    expect(services.loadProductFicha.mock.calls[1]![1].costScope).toEqual({ mode: 'assigned', brandKeys: ['UNVUNIVIEW', 'ZKTECO'] })
  })

  it('an article without sales or stock in the brands of the view is 404', async () => {
    services.loadProductFicha.mockResolvedValue(null)

    const res = await call('/:itemKey', fichaRequest(PM))

    expect(res.status).toHaveBeenCalledWith(404)
    expect(res.json).toHaveBeenCalledWith({ ok: false, error: 'Producto no encontrado en las marcas de la vista' })
  })

  it('"all" is refused to a PM also in the ficha; an invalid period and key are 400', async () => {
    expect((await call('/:itemKey', fichaRequest(PM, { view: 'all' }))).status).toHaveBeenCalledWith(403)
    expect((await call('/:itemKey', fichaRequest(ADMIN, { period: '2010-01' }))).status).toHaveBeenCalledWith(400)
    expect((await call('/:itemKey', fichaRequest(ADMIN, {}, '   '))).status).toHaveBeenCalledWith(400)
    expect((await call('/:itemKey', fichaRequest(ADMIN, {}, 'X'.repeat(201)))).status).toHaveBeenCalledWith(400)
  })
})

describe('PR-001A mount', () => {
  const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8')

  it('behind requireAuth and authenticatedUser, with the rate limit of the other APIs', () => {
    const registered = read('server', 'registerBusinessRoutes.js')
    const block = /app\.use\(\s*'\/api\/products',([\s\S]*?)\n\s*\)/.exec(registered)?.[1] ?? ''

    expect(block.replace(/\s+/g, ' ').trim()).toBe('requireAuth, authenticatedUser, createProductIntelligenceRouter(pool),')
    expect(read('server', 'index.js')).toMatch(/'\/api\/products',\s*createApiRateLimit\(\)/)
  })

  it('the export is declared before the ficha (so "export" is not an article)', () => {
    const source = read('server', 'routes', 'productIntelligence.js')

    expect(source.indexOf("router.get('/export'")).toBeGreaterThan(-1)
    expect(source.indexOf("router.get('/export'")).toBeLessThan(source.indexOf("router.get('/:itemKey'"))
  })

  it('is not /api/data/products (the Product Master keeps its own mount and cost mask)', () => {
    expect(read('server', 'index.js')).toContain("'/api/data/products'")
  })
})
