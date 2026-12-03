// CU-001: GET /api/customers and GET /api/customers/:customerId (view, scope, validation, cost,
// answer, mount), with the SQL services mocked.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const services = vi.hoisted(() => ({
  loadCustomerDirectory: vi.fn(),
  loadCustomerFicha: vi.fn(),
}))

vi.mock('../../server/services/customersService.js', async (importOriginal) => ({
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

import { createCustomerIntelligenceRouter } from '../../server/routes/customerIntelligence.js'

function buildResponse() {
  const res = { status: vi.fn(), json: vi.fn(), set: vi.fn() }

  res.status.mockReturnValue(res)
  res.json.mockReturnValue(res)
  res.set.mockReturnValue(res)

  return res
}

type Layer = { route?: { path: string, stack: Array<{ handle: (req: unknown, res: ReturnType<typeof buildResponse>) => unknown }> }, handle: (req: unknown, res: ReturnType<typeof buildResponse>, next?: () => void) => unknown }

async function call(path: string, req: Record<string, unknown>) {
  const router = createCustomerIntelligenceRouter({ query: vi.fn() }) as unknown as { stack: Layer[] }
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
const fichaRequest = (authUser: unknown, query: Record<string, unknown> = {}, customerId = 'C-1') => ({ authUser, query, params: { customerId } })

const DIRECTORY = {
  windows: { comparison: { basis: 'equivalent-working-days', currentFrom: '2026-11-01', currentTo: '2026-11-26' } },
  evaluation: { evaluable: true, elapsed: 19, total: 21, minWorkingDays: 10 },
  empty: false,
  kpis: { activeCustomers: 1, revenue: 100 },
  top10: [],
  page: { total: 1, hasMore: false, rows: [{ customerId: 'C-1' }] },
}

const FICHA = {
  customerId: 'C-1',
  windows: { comparison: { basis: 'equivalent-working-days' } },
  evaluation: { evaluable: true },
  brand: null,
  header: { customerId: 'C-1' },
  kpis: {},
  series: [{ period: '2026-10', costHidden: false }, { period: '2026-11', costHidden: true }],
  brandMix: [],
  products: { top: [], left: [] },
  signals: [],
}

beforeEach(() => {
  vi.clearAllMocks()
  myDay.loadDataCutoff.mockResolvedValue('2026-11-26')
  services.loadCustomerDirectory.mockResolvedValue(DIRECTORY)
  services.loadCustomerFicha.mockResolvedValue(FICHA)
})

describe('CU-001 the view: Mis clientes / Todos', () => {
  it('"mine" is the default: the brands of the user', async () => {
    await call('/', directoryRequest(PM))

    expect(services.loadCustomerDirectory.mock.calls[0]![1].brandKeys).toEqual(['UNVUNIVIEW', 'ZKTECO'])
  })

  it('"all" needs team-wide scope: a PM gets 403', async () => {
    const res = await call('/', directoryRequest(PM, { view: 'all' }))

    expect(res.status).toHaveBeenCalledWith(403)
    expect(services.loadCustomerDirectory).not.toHaveBeenCalled()
  })

  it('a team-wide user: "all" and "mine" without assignments read every brand (null)', async () => {
    await call('/', directoryRequest(ADMIN, { view: 'all' }))
    await call('/', directoryRequest(ADMIN))

    expect(services.loadCustomerDirectory.mock.calls[0]![1].brandKeys).toBeNull()
    expect(services.loadCustomerDirectory.mock.calls[1]![1].brandKeys).toBeNull()
  })

  it('a team-wide user with assigned brands sees them in "mine"', async () => {
    await call('/', directoryRequest({ ...ADMIN, brandIds: ['ZKTECO'] }))

    expect(services.loadCustomerDirectory.mock.calls[0]![1].brandKeys).toEqual(['ZKTECO'])
  })

  it('an invalid view is 400; without a session 401; a scope without commercial access 403', async () => {
    expect((await call('/', directoryRequest(ADMIN, { view: 'otra' }))).status).toHaveBeenCalledWith(400)
    expect((await call('/', directoryRequest(undefined))).status).toHaveBeenCalledWith(401)
    expect((await call('/', directoryRequest({ ...ADMIN, scope: 'pricing' }))).status).toHaveBeenCalledWith(403)
  })
})

describe('CU-001 directory answer and validation', () => {
  it('passes period, search, filter, sort and paging, and answers the blocks', async () => {
    const res = await call('/', directoryRequest(ADMIN, {
      period: '2026-10', q: ' peña ', filter: 'attention', sort: 'decline', dir: 'asc', limit: '20', offset: '40', sections: 'summary,table',
    }))
    const input = services.loadCustomerDirectory.mock.calls[0]![1]

    expect(input).toMatchObject({
      period: '2026-10', q: 'peña', filter: 'attention', sort: 'decline', direction: 'asc', limit: 20, offset: 40, sections: ['summary', 'table'],
    })
    expect(bodyOf(res)).toMatchObject({
      ok: true, view: 'mine', period: '2026-10', rulesVersion: 'clientes-v1',
      comparison: DIRECTORY.windows.comparison, declineEvaluation: DIRECTORY.evaluation, kpis: DIRECTORY.kpis, page: DIRECTORY.page,
    })
    expect(bodyOf(res).periods).toHaveLength(12)
    expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store')
  })

  it('CU-001B-HOTFIX2: the filter "idle" (Inactivos y perdidos) is accepted and passed to the read', async () => {
    const res = await call('/', directoryRequest(ADMIN, { filter: 'idle' }))

    expect(res.status).not.toHaveBeenCalled()
    expect(services.loadCustomerDirectory.mock.calls[0]![1]).toMatchObject({ filter: 'idle' })
  })

  it('page of 50 by default, 500 at most; invalid values are 400', async () => {
    await call('/', directoryRequest(ADMIN))

    expect(services.loadCustomerDirectory.mock.calls[0]![1]).toMatchObject({ limit: 50, offset: 0, filter: 'all', sort: 'revenue', direction: 'desc' })

    for (const query of [{ limit: '501' }, { limit: '0' }, { filter: 'x' }, { sort: 'x' }, { dir: 'x' }, { sections: 'x' }, { period: '2020-01' }, { q: 'a'.repeat(101) }]) {
      expect((await call('/', directoryRequest(ADMIN, query))).status, JSON.stringify(query)).toHaveBeenCalledWith(400)
    }
  })

  it('the directory carries no profit or cost field', async () => {
    const res = await call('/', directoryRequest(ADMIN))

    expect(JSON.stringify(bodyOf(res))).not.toMatch(/grossProfit|gross_profit|margin|costHidden/i)
  })

  it('without sales: an answer with no data, not an error', async () => {
    myDay.loadDataCutoff.mockResolvedValue(null)

    expect(bodyOf(await call('/', directoryRequest(ADMIN)))).toMatchObject({ ok: true, period: null, reason: 'no-sales-data', kpis: null })
  })

  it('a failure is a 500 without details', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    try {
      services.loadCustomerDirectory.mockRejectedValue(new Error('boom'))

      const res = await call('/', directoryRequest(ADMIN))

      expect(res.status).toHaveBeenCalledWith(500)
      expect(res.json).toHaveBeenCalledWith({ ok: false, error: 'No se pudo consultar el directorio de clientes' })
    } finally {
      log.mockRestore()
    }
  })
})

describe('CU-001 ficha', () => {
  it('answers the blocks and tells whether any month hides the profit', async () => {
    const res = await call('/:customerId', fichaRequest(ADMIN))

    expect(bodyOf(res)).toMatchObject({
      ok: true, header: FICHA.header, visibleMonths: 6, costHidden: true, brand: null, rulesVersion: 'clientes-v1',
    })
    expect(services.loadCustomerFicha.mock.calls[0]![1]).toMatchObject({ customerId: 'C-1', brandKeys: null, brand: null, period: '2026-11' })
  })

  it('the cost scope of the user goes to the service (SEC-003D)', async () => {
    await call('/:customerId', fichaRequest(PM))

    expect(services.loadCustomerFicha.mock.calls[0]![1].costScope).toEqual({ mode: 'none' })

    await call('/:customerId', fichaRequest({ ...PM, costAccess: true }))

    expect(services.loadCustomerFicha.mock.calls[1]![1].costScope).toEqual({ mode: 'assigned', brandKeys: ['UNVUNIVIEW', 'ZKTECO'] })
  })

  it('a customer without sales in the brands of the view is 404', async () => {
    services.loadCustomerFicha.mockResolvedValue(null)

    const res = await call('/:customerId', fichaRequest(PM))

    expect(res.status).toHaveBeenCalledWith(404)
    expect(res.json).toHaveBeenCalledWith({ ok: false, error: 'Cliente no encontrado en las marcas de la vista' })
  })

  it('a brand outside the view is 403, an invalid one 400, one inside goes to the service', async () => {
    expect((await call('/:customerId', fichaRequest(PM, { brand: 'HIKVISION' }))).status).toHaveBeenCalledWith(403)
    expect((await call('/:customerId', fichaRequest(PM, { brand: '###' }))).status).toHaveBeenCalledWith(400)
    expect(services.loadCustomerFicha).not.toHaveBeenCalled()

    await call('/:customerId', fichaRequest(PM, { brand: 'zkteco' }))

    expect(services.loadCustomerFicha.mock.calls[0]![1].brand).toBe('ZKTECO')

    // A team-wide user may filter by any brand.
    await call('/:customerId', fichaRequest(ADMIN, { brand: 'HIKVISION' }))

    expect(services.loadCustomerFicha.mock.calls[1]![1].brand).toBe('HIKVISION')
  })

  it('a team-wide "all" is refused to a PM also in the ficha', async () => {
    expect((await call('/:customerId', fichaRequest(PM, { view: 'all' }))).status).toHaveBeenCalledWith(403)
  })

  it('an empty or invalid period and customer are 400', async () => {
    expect((await call('/:customerId', fichaRequest(ADMIN, { period: '2010-01' }))).status).toHaveBeenCalledWith(400)
    expect((await call('/:customerId', fichaRequest(ADMIN, {}, '   '))).status).toHaveBeenCalledWith(400)
  })
})

describe('CU-001 mount', () => {
  const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8')

  it('behind requireAuth and authenticatedUser, with the rate limit of the other APIs', () => {
    const registered = read('server', 'registerBusinessRoutes.js')
    const block = /app\.use\(\s*'\/api\/customers',([\s\S]*?)\n\s*\)/.exec(registered)?.[1] ?? ''

    expect(block.replace(/\s+/g, ' ').trim()).toBe('requireAuth, authenticatedUser, createCustomerIntelligenceRouter(pool),')
    expect(read('server', 'index.js')).toMatch(/'\/api\/customers',\s*createApiRateLimit\(\)/)
  })

  it('is not the dataset route: /api/data/customers is a different mount', () => {
    expect(read('server', 'index.js')).toContain("'/api/data/customers'")
  })
})

describe('CU-001 "Todas" with a team-wide scope: every brand, with or without a PM', () => {
  it('the ficha of a team-wide user reads every brand (null) and passes the PM of each brand through', async () => {
    services.loadCustomerFicha.mockResolvedValue({
      ...FICHA,
      brandMix: [
        { brandKey: 'TECNOSINERGIA', pmLabel: 'PM Uno', canCreateAction: true, createActionDisabledReason: null },
        { brandKey: 'INTERLOGIX', pmLabel: '—', canCreateAction: false, createActionDisabledReason: 'La marca no tiene un PM activo asignado.' },
      ],
    })

    const res = await call('/:customerId', fichaRequest(ADMIN, { view: 'all' }))

    expect(services.loadCustomerFicha.mock.calls[0]![1].brandKeys).toBeNull()
    expect(bodyOf(res).brandMix[1]).toMatchObject({ pmLabel: '—', canCreateAction: false })
  })

  it('no brand is excluded by name anywhere in the server (the brand lists come from the sales and the targets)', () => {
    const { readdirSync } = require('node:fs') as typeof import('node:fs')
    const offenders: string[] = []

    for (const folder of ['routes', 'services', 'middleware']) {
      const dir = join(process.cwd(), 'server', folder)

      for (const file of readdirSync(dir).filter((name) => name.endsWith('.js'))) {
        if (/TECNOSINERGIA|INTERLOGIX/i.test(readFileSync(join(dir, file), 'utf8'))) {
          offenders.push(`${folder}/${file}`)
        }
      }
    }

    expect(offenders).toEqual([])
  })
})
