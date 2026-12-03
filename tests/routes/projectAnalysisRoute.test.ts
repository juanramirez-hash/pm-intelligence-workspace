// PRJ-001: GET /api/projects and GET /api/projects/export (view, scope by brand, validation, paging, the Excel and the
// mount), with the SQL services mocked.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const services = vi.hoisted(() => ({ loadProjectsModule: vi.fn(), loadProjectYearOverYear: vi.fn() }))

vi.mock('../../server/services/projectsService.js', async (importOriginal) => ({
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

import { createProjectAnalysisRouter } from '../../server/routes/projectAnalysis.js'

function buildResponse() {
  const res = { status: vi.fn(), json: vi.fn(), set: vi.fn() }

  res.status.mockReturnValue(res)
  res.json.mockReturnValue(res)
  res.set.mockReturnValue(res)

  return res
}

type Layer = { route?: { path: string, stack: Array<{ handle: (req: unknown, res: ReturnType<typeof buildResponse>) => unknown }> }, handle: (req: unknown, res: ReturnType<typeof buildResponse>, next?: () => void) => unknown }

async function call(path: string, req: Record<string, unknown>) {
  const router = createProjectAnalysisRouter({ query: vi.fn() }) as unknown as { stack: Layer[] }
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
const request = (authUser: unknown, query: Record<string, unknown> = {}) => ({ authUser, query, params: {} })
const bodyOf = (res: ReturnType<typeof buildResponse>) => res.json.mock.calls[0]![0]

const MODULE = {
  projectsImport: { importId: 20, date: '2026-12-01' },
  month: '2026-12',
  window: { periodStatus: 'open' },
  history: { hasHistory: true },
  indicators: { toClose: {} },
  concentration: { top: [] },
  pipeline: [],
  options: {},
  total: 1,
  hasMore: false,
  rows: [{ projectId: 'PROY1', statusCode: '06', statusLabel: '06 Surtido', primaryBrand: { key: 'UNV', label: 'UNV' }, billedBrands: [], contributes: true, entry: 'primary', history: { snapshots: 0 }, concentrationShare: null, concentrationAlert: false }],
}

beforeEach(() => {
  vi.clearAllMocks()
  myDay.loadDataCutoff.mockResolvedValue('2026-12-03')
  services.loadProjectsModule.mockResolvedValue(MODULE)
  services.loadProjectYearOverYear.mockResolvedValue({ period: '2026-12', costHidden: false, yearOverYear: { available: true } })
})

const inputOf = () => services.loadProjectsModule.mock.calls[0]![1]

describe('PRJ-001 scope: Mis marcas / Todas, by brand', () => {
  it('"mine" is the default: the brands of the user', async () => {
    await call('/', request(PM))

    expect(inputOf().brandKeys).toEqual(['UNVUNIVIEW', 'ZKTECO'])
  })

  it('"all" needs team-wide scope: a PM gets 403 and nothing is read', async () => {
    const res = await call('/', request(PM, { view: 'all' }))

    expect(res.status).toHaveBeenCalledWith(403)
    expect(services.loadProjectsModule).not.toHaveBeenCalled()
  })

  it('a team-wide user: "all" reads every brand (null); with assigned brands, "mine" reads them', async () => {
    await call('/', request(ADMIN, { view: 'all' }))
    await call('/', request({ ...ADMIN, brandIds: ['ZKTECO'] }))

    expect(services.loadProjectsModule.mock.calls[0]![1].brandKeys).toBeNull()
    expect(services.loadProjectsModule.mock.calls[1]![1].brandKeys).toEqual(['ZKTECO'])
  })

  it('a brand filter inside the view is passed normalized; outside the view it is a 403', async () => {
    await call('/', request(PM, { brand: 'zkteco' }))
    const outside = await call('/', request(PM, { brand: 'HIKVISION' }))
    const team = await call('/', request(ADMIN, { view: 'all', brand: 'HIKVISION' }))

    expect(services.loadProjectsModule.mock.calls[0]![1].brand).toBe('ZKTECO')
    expect(outside.status).toHaveBeenCalledWith(403)
    expect(team.status).not.toHaveBeenCalled()
  })

  it('no session 401; a scope without commercial access 403; an invalid view or brand 400', async () => {
    expect((await call('/', request(undefined))).status).toHaveBeenCalledWith(401)
    expect((await call('/', request({ ...ADMIN, scope: 'pricing' }))).status).toHaveBeenCalledWith(403)
    expect((await call('/', request(ADMIN, { view: 'otra' }))).status).toHaveBeenCalledWith(400)
    expect((await call('/', request(ADMIN, { brand: '***' }))).status).toHaveBeenCalledWith(400)
  })

  it('the view without brands and without the full scope is a 403', async () => {
    const res = await call('/', request({ ...PM, brandIds: [] }))

    expect(res.status).toHaveBeenCalledWith(403)
  })
})

describe('PRJ-001 month, filters, order and paging', () => {
  it('the month is the one of the cutoff by default; YYYY-MM or "all"; anything else is 400', async () => {
    await call('/', request(ADMIN))
    await call('/', request(ADMIN, { month: '2027-02' }))
    await call('/', request(ADMIN, { month: 'all' }))

    expect(services.loadProjectsModule.mock.calls.map((callItem) => callItem[1].month)).toEqual(['2026-12', '2027-02', 'all'])

    for (const month of ['2026-13', '202612', 'x']) {
      expect((await call('/', request(ADMIN, { month }))).status).toHaveBeenCalledWith(400)
    }
  })

  it('the text of the file travels as it is ("RH### NOMBRE"), with "sin asignar" and the stage', async () => {
    await call('/', request(ADMIN, { pm: 'RH100 ANA PM', bd: '__none__', executive: 'RH300 CARLA', branch: 'CDMX', stage: '05', q: ' torre ' }))

    expect(inputOf().filters).toEqual({ pm: 'RH100 ANA PM', bd: '__none__', executive: 'RH300 CARLA', branch: 'CDMX', stage: '05', q: 'torre' })
  })

  it('an unknown stage, a closed stage (07) or an over-long text is 400', async () => {
    for (const query of [{ stage: '09' }, { stage: '07' }, { pm: 'x'.repeat(201) }]) {
      expect((await call('/', request(ADMIN, query))).status).toHaveBeenCalledWith(400)
    }
  })

  it('order and paging: 50 by default, 500 at most; invalid values are 400', async () => {
    await call('/', request(ADMIN))
    await call('/', request(ADMIN, { sort: 'billed', dir: 'asc', limit: '20', offset: '40' }))

    expect(services.loadProjectsModule.mock.calls[0]![1]).toMatchObject({ sort: 'weighted', direction: 'desc', limit: 50, offset: 0, paged: true })
    expect(services.loadProjectsModule.mock.calls[1]![1]).toMatchObject({ sort: 'billed', direction: 'asc', limit: 20, offset: 40 })

    for (const query of [{ limit: '501' }, { limit: '0' }, { sort: 'x' }, { dir: 'x' }]) {
      expect((await call('/', request(ADMIN, query))).status).toHaveBeenCalledWith(400)
    }
  })

  it('answers the blocks with the rules, the version and no cache', async () => {
    const res = await call('/', request(ADMIN))

    expect(bodyOf(res)).toMatchObject({
      ok: true, view: 'mine', rulesVersion: 'proyectos-v1', dataCutoff: '2026-12-03', month: '2026-12', total: 1, rows: MODULE.rows,
      rules: { lowBilledRatio: 0.1, movedDateDays: 60, concentrationShare: 0.3, noValue: '__none__' },
    })
    expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store')
  })
})

describe('PRJ-001 Excel: the whole list of the filters', () => {
  it('reads every row (not paged) and answers the columns and the rows, with the maximum of an Excel', async () => {
    const res = await call('/export', request(PM, { month: '2026-12', pm: 'RH100 ANA PM' }))

    expect(inputOf()).toMatchObject({ paged: false, brandKeys: ['UNVUNIVIEW', 'ZKTECO'], filters: { pm: 'RH100 ANA PM' } })
    expect(bodyOf(res)).toMatchObject({ ok: true, maxRows: 20000, truncated: false, total: 1, month: '2026-12' })
    expect(bodyOf(res).columns.map((column: { label: string }) => column.label)).toEqual(expect.arrayContaining(['Proyecto', 'Marca principal', 'Marcas facturadas', 'BD', 'PM', '% facturado', 'Ponderado MXN', 'Fecha de corte']))
    expect(bodyOf(res).rows[0]).toMatchObject({ projectId: 'PROY1', primaryBrand: 'UNV', month: '2026-12', cutoff: '2026-12-03' })
  })

  it('a list longer than the maximum is cut and says so', async () => {
    services.loadProjectsModule.mockResolvedValue({ ...MODULE, rows: Array.from({ length: 20001 }, (_, index) => ({ ...MODULE.rows[0], projectId: `P${index}` })) })

    const res = await call('/export', request(ADMIN))

    expect(bodyOf(res)).toMatchObject({ truncated: true, total: 20000 })
    expect(bodyOf(res).rows).toHaveLength(20000)
  })

  it('has the same scope: a PM cannot export "Todas"', async () => {
    expect((await call('/export', request(PM, { view: 'all' }))).status).toHaveBeenCalledWith(403)
  })

  it('there is no cost in a project: the answer never has a profit or a margin', async () => {
    const res = await call('/export', request(PM))

    expect(JSON.stringify(bodyOf(res))).not.toMatch(/gross|profit|utilidad|margen|cost/i)
  })
})

describe('PRJ-001 the mount', () => {
  const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8').replace(/\r\n/g, '\n')

  it('is registered behind a session, with the brand scope of the router, and rate limited', () => {
    expect(read('server', 'registerBusinessRoutes.js')).toMatch(/'\/api\/projects',\s+requireAuth,\s+authenticatedUser,\s+createProjectAnalysisRouter\(pool\)/)
    expect(read('server', 'index.js')).toMatch(/'\/api\/projects',\s+createApiRateLimit\(\)/)
    expect(read('server', 'routes', 'projectAnalysis.js')).toContain('router.use(requireBrandScope)')
  })
})

describe('PRJ-001C GET /api/projects/year-over-year', () => {
  const yearInput = () => services.loadProjectYearOverYear.mock.calls[0]![1]

  it('the same scope as the table: mine by default, "all" only with team-wide scope, a brand inside the view', async () => {
    await call('/year-over-year', request(PM))
    await call('/year-over-year', request(ADMIN, { view: 'all' }))

    expect(services.loadProjectYearOverYear.mock.calls[0]![1].brandKeys).toEqual(['UNVUNIVIEW', 'ZKTECO'])
    expect(services.loadProjectYearOverYear.mock.calls[1]![1].brandKeys).toBeNull()
    expect((await call('/year-over-year', request(PM, { view: 'all' }))).status).toHaveBeenCalledWith(403)
    expect((await call('/year-over-year', request(PM, { brand: 'HIKVISION' }))).status).toHaveBeenCalledWith(403)
    expect((await call('/year-over-year', request(ADMIN, { month: '2026-13' }))).status).toHaveBeenCalledWith(400)
  })

  it('passes the month, the filters of the screen and the cost scope of the user to the read', async () => {
    await call('/year-over-year', request(PM, { month: '2026-11', brand: 'zkteco', pm: 'RH100 ANA PM', bd: '__none__', executive: 'RH300', branch: 'CDMX', stage: '05', q: 'torre' }))

    expect(yearInput()).toMatchObject({
      month: '2026-11',
      brand: 'ZKTECO',
      dataCutoff: '2026-12-03',
      filters: { pm: 'RH100 ANA PM', bd: '__none__', executive: 'RH300', branch: 'CDMX', stage: '05', q: 'torre' },
    })
    // The cost scope is the one of the user (SEC-003D): this PM has no cost access.
    expect(yearInput().costScope).toBeDefined()
  })

  it('answers the comparison with the view, the rules and no cache; without sales loaded it says so', async () => {
    const res = await call('/year-over-year', request(ADMIN))

    expect(bodyOf(res)).toMatchObject({ ok: true, view: 'mine', period: '2026-12', costHidden: false, yearOverYear: { available: true }, dataCutoff: '2026-12-03' })
    expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store')

    myDay.loadDataCutoff.mockResolvedValue(null)

    const empty = await call('/year-over-year', request(ADMIN))

    expect(bodyOf(empty)).toMatchObject({ reason: 'no-sales-data', yearOverYear: null })
  })

  it('no session 401; it is part of the same mount (nothing new to register)', async () => {
    expect((await call('/year-over-year', request(undefined))).status).toHaveBeenCalledWith(401)
  })
})
