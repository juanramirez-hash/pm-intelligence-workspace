// MB-003: Configuración > Cuentas excluidas (administrators only): list, search of
// a customer, add, edit and remove accounts by brand (manufacturers) and for every
// brand (generic accounts, brand_key NULL).

import { readFileSync } from 'node:fs'

import { beforeEach, describe, expect, it, vi } from 'vitest'

const services = vi.hoisted(() => ({
  loadAllBrandKeys: vi.fn(),
  loadBrandLabels: vi.fn(),
}))

vi.mock('../../server/services/brandsService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  loadAllBrandKeys: services.loadAllBrandKeys,
}))

vi.mock('../../server/services/myDayService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  loadBrandLabels: services.loadBrandLabels,
}))

import {
  EXCLUDED_ACCOUNT_LIMITS,
  createSettingsExcludedAccountsRouter,
  customerSearchQuery,
  likePattern,
  validateBrandKey,
  validateNote,
} from '../../server/routes/excludedAccounts.js'

interface TestRequest {
  query?: Record<string, string>
  params?: Record<string, string>
  body?: unknown
  authUser?: { id: number }
}

function buildResponse() {
  const res = { status: vi.fn(), json: vi.fn(), set: vi.fn() }

  res.status.mockReturnValue(res)
  res.json.mockReturnValue(res)
  res.set.mockReturnValue(res)

  return res
}

type Handler = (req: TestRequest, res: ReturnType<typeof buildResponse>, next?: () => void) => unknown
type Layer = { route?: { path: string, methods: Record<string, boolean>, stack: Array<{ handle: Handler }> }, handle: Handler }

async function call(pool: unknown, method: string, path: string, input: TestRequest = {}) {
  const router = createSettingsExcludedAccountsRouter(pool)
  const req: TestRequest = { query: {}, params: {}, authUser: { id: 3 }, ...input }
  const stack = (router as unknown as { stack: Layer[] }).stack
  const res = buildResponse()

  for (const layer of stack.filter((item) => !item.route)) {
    layer.handle(req, res, () => {})
  }

  const route = stack.find((layer) => layer.route?.path === path && layer.route.methods[method])?.route

  if (!route) {
    throw new Error(`${method} ${path} was not found`)
  }

  await route.stack[0]!.handle(req, res)

  return res
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const body = (res: ReturnType<typeof buildResponse>) => res.json.mock.calls[0]?.[0] as Record<string, any>
const statusOf = (res: ReturnType<typeof buildResponse>) => res.status.mock.calls[0]?.[0] as number | undefined

const ROWS = [
  { id: 1, brand_key: null, customer_id: '001000', customer_name: 'VENTA PUBLICO GENERAL', note: 'Mostrador', created_at: new Date('2026-12-01T10:00:00Z') },
  { id: 2, brand_key: 'BELDEN', customer_id: 'C-BELDEN', customer_name: 'BELDEN INC', note: null, created_at: new Date('2026-12-01T11:00:00Z') },
]

function fakePool(options: { customer?: Array<Record<string, unknown>>, insert?: Array<Record<string, unknown>>, current?: Array<Record<string, unknown>>, update?: Array<Record<string, unknown>>, remove?: Array<Record<string, unknown>>, search?: Array<Record<string, unknown>>, updateError?: unknown } = {}) {
  const query = vi.fn(async (sql: string) => {
    if (sql.includes('INSERT INTO brand_manufacturer_customers')) {
      return { rows: options.insert ?? [{ ...ROWS[1], id: 9 }] }
    }

    if (sql.includes('UPDATE brand_manufacturer_customers')) {
      if (options.updateError) {
        throw options.updateError
      }

      return { rows: options.update ?? [{ ...ROWS[1], note: 'Cambio' }] }
    }

    if (sql.includes('DELETE FROM brand_manufacturer_customers')) {
      return { rows: options.remove ?? [{ id: 2 }] }
    }

    if (sql.includes('SELECT id, brand_key, note FROM brand_manufacturer_customers')) {
      return { rows: options.current ?? [{ id: 2, brand_key: 'BELDEN', note: null }] }
    }

    if (sql.includes('FROM brand_manufacturer_customers')) {
      return { rows: ROWS }
    }

    if (sql.includes('ARRAY_AGG(DISTINCT m.brand_key)')) {
      return { rows: options.search ?? [{ customer_id: 'C-BELDEN', customer_name: 'BELDEN INC', revenue: '120000', brands: ['BELDEN'] }] }
    }

    if (sql.includes('MIN(customer_name) AS customer_name FROM brand_customer_period_metrics')) {
      return { rows: options.customer ?? [{ customer_name: 'BELDEN INC' }] }
    }

    throw new Error(`unexpected SQL: ${sql.slice(0, 70)}`)
  })

  return { query }
}

beforeEach(() => {
  vi.clearAllMocks()
  services.loadAllBrandKeys.mockResolvedValue(['BELDEN', 'ZKTECO'])
  services.loadBrandLabels.mockResolvedValue(new Map([['BELDEN', 'BELDEN'], ['ZKTECO', 'ZKTECO']]))
})

describe('MB-003 excluded accounts: helpers', () => {
  it('a brand is null (every brand) or a normalized key; anything else is a 400', () => {
    expect(validateBrandKey(null)).toBeNull()
    expect(validateBrandKey('')).toBeNull()
    expect(validateBrandKey(undefined)).toBeNull()
    expect(validateBrandKey('unv (uniview)')).toBe('UNVUNIVIEW')
    expect(() => validateBrandKey(5)).toThrow('Marca inválida')
    expect(() => validateBrandKey('***')).toThrow('Marca inválida')
  })

  it('the note is trimmed text up to 200 characters, or null', () => {
    expect(validateNote('  Mostrador  ')).toBe('Mostrador')
    expect(validateNote('   ')).toBeNull()
    expect(validateNote(null)).toBeNull()
    expect(() => validateNote('x'.repeat(EXCLUDED_ACCOUNT_LIMITS.noteMax + 1))).toThrow('máximo 200')
    expect(() => validateNote(5)).toThrow('texto')
  })

  it('the search pattern escapes % and _ (they are literal) and the SQL is a SELECT over the sales aggregate', () => {
    expect(likePattern('50%_x')).toBe('%50\\%\\_x%')

    const { sql, params } = customerSearchQuery('belden', 'BELDEN')

    expect(params).toEqual(['%belden%', 'BELDEN', 20])
    expect(sql.replace(/\s+/g, ' ')).toContain('FROM brand_customer_period_metrics m')
    expect(sql.replace(/\s+/g, ' ')).toContain("(m.customer_id ILIKE $1 OR m.customer_name ILIKE $1)")
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/)
  })
})

describe('MB-003 excluded accounts: list', () => {
  it('lists the accounts (generic first), with the brands to choose from; no cache', async () => {
    const res = await call(fakePool(), 'get', '/')
    const json = body(res)

    expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store')
    expect(json.accounts).toEqual([
      { id: '1', brandKey: null, brandLabel: null, scope: 'all', customerId: '001000', customerName: 'VENTA PUBLICO GENERAL', note: 'Mostrador', createdAt: '2026-12-01T10:00:00.000Z' },
      { id: '2', brandKey: 'BELDEN', brandLabel: 'BELDEN', scope: 'brand', customerId: 'C-BELDEN', customerName: 'BELDEN INC', note: null, createdAt: '2026-12-01T11:00:00.000Z' },
    ])
    expect(json.brands).toEqual([{ brandKey: 'BELDEN', brandLabel: 'BELDEN' }, { brandKey: 'ZKTECO', brandLabel: 'ZKTECO' }])
  })
})

describe('MB-003 excluded accounts: search of a customer', () => {
  it('needs at least 2 characters', async () => {
    expect(statusOf(await call(fakePool(), 'get', '/customers', { query: { q: 'a' } }))).toBe(400)
    expect(statusOf(await call(fakePool(), 'get', '/customers', { query: {} }))).toBe(400)
  })

  it('finds the customers of the sales by id or name, with their sales and brands', async () => {
    const pool = fakePool()
    const res = await call(pool, 'get', '/customers', { query: { q: 'belden', brand: 'belden' } })

    expect(body(res).customers).toEqual([{ customerId: 'C-BELDEN', customerName: 'BELDEN INC', revenue: 120000, brands: ['BELDEN'] }])
    expect(pool.query.mock.calls[0]?.[1]).toEqual(['%belden%', 'BELDEN', 20])
  })
})

describe('MB-003 excluded accounts: add', () => {
  it('a manufacturer of a brand: 201 with the row', async () => {
    const pool = fakePool()
    const res = await call(pool, 'post', '/', { body: { brandKey: 'BELDEN', customerId: 'C-BELDEN', note: ' Fabricante ' } })

    expect(statusOf(res)).toBe(201)
    expect(body(res).account).toMatchObject({ brandKey: 'BELDEN', scope: 'brand', customerId: 'C-BELDEN' })
    expect(pool.query.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO'))?.[1]).toEqual(['BELDEN', 'C-BELDEN', 'BELDEN INC', 'Fabricante', 3])
  })

  it('a generic account for every brand (no brand = NULL)', async () => {
    const pool = fakePool({ insert: [{ ...ROWS[0], id: 10 }] })
    const res = await call(pool, 'post', '/', { body: { brandKey: null, customerId: '001000' } })

    expect(statusOf(res)).toBe(201)
    expect(body(res).account).toMatchObject({ brandKey: null, scope: 'all', brandLabel: null })
    expect(pool.query.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO'))?.[1]?.[0]).toBeNull()
  })

  it('a customer that is not in the sales is a 400', async () => {
    expect(statusOf(await call(fakePool({ customer: [{ customer_name: null }] }), 'post', '/', { body: { customerId: 'X' } }))).toBe(400)
    expect(statusOf(await call(fakePool(), 'post', '/', { body: {} }))).toBe(400)
    expect(statusOf(await call(fakePool(), 'post', '/', { body: { customerId: 'X', brandKey: '***' } }))).toBe(400)
  })

  it('an account already excluded is a 409 with a clear message', async () => {
    const brand = await call(fakePool({ insert: [] }), 'post', '/', { body: { brandKey: 'BELDEN', customerId: 'C-BELDEN' } })
    const all = await call(fakePool({ insert: [] }), 'post', '/', { body: { customerId: '001000' } })

    expect(statusOf(brand)).toBe(409)
    expect(body(brand).error).toBe('Esa cuenta ya está excluida para esa marca')
    expect(body(all).error).toBe('Esa cuenta ya está excluida para todas las marcas')
  })
})

describe('MB-003 excluded accounts: edit and remove', () => {
  it('edits the note and the brand', async () => {
    const res = await call(fakePool(), 'put', '/:id', { params: { id: '2' }, body: { note: 'Cambio', brandKey: null } })

    expect(statusOf(res)).toBeUndefined()
    expect(body(res).account.note).toBe('Cambio')
  })

  it('an unknown account is 404, no changes is 400, an invalid id is 400', async () => {
    expect(statusOf(await call(fakePool({ current: [] }), 'put', '/:id', { params: { id: '2' }, body: { note: 'x' } }))).toBe(404)
    expect(statusOf(await call(fakePool(), 'put', '/:id', { params: { id: '2' }, body: {} }))).toBe(400)
    expect(statusOf(await call(fakePool(), 'put', '/:id', { params: { id: 'abc' }, body: { note: 'x' } }))).toBe(400)
  })

  it('moving it to a brand where the customer is already excluded is a 409', async () => {
    const res = await call(fakePool({ updateError: Object.assign(new Error('duplicate'), { code: '23505' }) }), 'put', '/:id', { params: { id: '2' }, body: { brandKey: 'ZKTECO' } })

    expect(statusOf(res)).toBe(409)
    expect(body(res).error).toBe('Esa cuenta ya está excluida para esa marca')
  })

  it('removes an account, 404 when it is not there', async () => {
    expect(body(await call(fakePool(), 'delete', '/:id', { params: { id: '2' } }))).toEqual({ ok: true, removed: '2' })
    expect(statusOf(await call(fakePool({ remove: [] }), 'delete', '/:id', { params: { id: '2' } }))).toBe(404)
  })
})

describe('MB-003 excluded accounts: administrators only', () => {
  it('the router is mounted behind requireAdmin', () => {
    const source = readFileSync('server/index.js', 'utf8')
    const mount = source.slice(source.indexOf("'/api/settings/excluded-accounts'"))

    expect(mount.slice(0, 220)).toMatch(/requireAuth,\s+authenticatedUser,\s+requireAdmin,\s+createSettingsExcludedAccountsRouter\(pool\)/)
  })
})
