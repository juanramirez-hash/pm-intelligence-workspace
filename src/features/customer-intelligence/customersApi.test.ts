// CU-001B: the calls of Clientes (paths, parameters and the explained errors) and the texts of the
// format file. The server decides every figure; here only how they are asked for and read.

import { afterEach, describe, expect, it, vi } from 'vitest'

const authenticatedFetch = vi.fn()

vi.mock('../../shared/http/authenticatedFetch', () => ({
  authenticatedFetch: (...args: unknown[]) => authenticatedFetch(...args),
}))

import {
  CUSTOMER_NOT_FOUND_MESSAGE,
  CustomersApiError,
  customersErrorMessage,
  directoryPath,
  fichaPath,
  loadCustomerDirectory,
  loadCustomerFicha,
} from './api/customersApi'
import {
  brandsCellText,
  customerAttentionChip,
  customerHref,
  directoryRequests,
  historyRows,
} from './format/customersFormat'

afterEach(() => {
  authenticatedFetch.mockReset()
})

const reply = (status: number, body: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
})

describe('CU-001B the directory asks the server for what the screen shows', () => {
  const state = { view: 'mine' as const, period: null, query: '', filter: 'all' as const, sort: 'revenue' as const, offset: 0 }

  it('Mis clientes sends no view (the server default); Todos sends view=all', () => {
    expect(directoryPath(directoryRequests(state).table)).not.toContain('view=')
    expect(directoryPath(directoryRequests({ ...state, view: 'all' }).table)).toContain('view=all')
    expect(directoryPath(directoryRequests({ ...state, view: 'all' }).summary)).toContain('view=all')
  })

  it('the indicators and the Top 10 are one call (summary,top); the table is another, with the page of 50', () => {
    const { summary, table } = directoryRequests({ ...state, query: ' acme ', filter: 'attention', sort: 'decline', offset: 100 })

    expect(directoryPath(summary)).toBe('/api/customers?sections=summary%2Ctop')
    expect(directoryPath(table)).toBe('/api/customers?sections=table&q=acme&filter=attention&sort=decline&limit=50&offset=100')
  })

  it('the period travels when one is chosen; the default order, filter and first page add nothing', () => {
    const path = directoryPath(directoryRequests({ ...state, period: '2026-10' }).table)

    expect(path).toContain('period=2026-10')
    expect(path).not.toContain('sort=')
    expect(path).not.toContain('filter=')
    expect(path).not.toContain('offset=')
  })

  it('the filter "Inactivos y perdidos" is asked as filter=idle; "Requieren atención" as filter=attention', () => {
    const table = (filter: 'all' | 'attention' | 'idle') => directoryPath(directoryRequests({ ...state, filter }).table)

    expect(table('idle')).toContain('filter=idle')
    expect(table('attention')).toContain('filter=attention')
    expect(table('all')).not.toContain('filter=')
  })

  it('every order of the screen is one the server accepts', () => {
    for (const sort of ['revenue', 'growth', 'decline', 'last-purchase'] as const) {
      expect(() => directoryPath(directoryRequests({ ...state, sort }).table)).not.toThrow()
    }
  })

  it('the ficha carries the view, the period and the brand of the URL', () => {
    expect(fichaPath('C 1/2', { view: 'mine' })).toBe('/api/customers/C%201%2F2')
    expect(fichaPath('C-1', { view: 'all', period: '2026-11', brand: 'UNV' })).toBe('/api/customers/C-1?view=all&period=2026-11&brand=UNV')
  })
})

describe('CU-001B errors in plain words', () => {
  it('404 is the message of a customer outside the view, never a bare status', () => {
    expect(customersErrorMessage(404, 'Cliente no encontrado en las marcas de la vista')).toBe(CUSTOMER_NOT_FOUND_MESSAGE)
    expect(CUSTOMER_NOT_FOUND_MESSAGE).not.toMatch(/404/)
  })

  it('403 keeps the message of the server; other statuses say what answered', () => {
    expect(customersErrorMessage(403, 'Marca fuera del alcance del usuario')).toBe('Marca fuera del alcance del usuario')
    expect(customersErrorMessage(500, null)).toBe('La consulta respondió 500')
  })

  it('the ficha call rejects with the status and the clear message when the customer is out of scope', async () => {
    authenticatedFetch.mockResolvedValue(reply(404, { error: 'Cliente no encontrado en las marcas de la vista' }))

    const error = await loadCustomerFicha('C-404', { view: 'mine' }).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(CustomersApiError)
    expect(error).toMatchObject({ status: 404, message: CUSTOMER_NOT_FOUND_MESSAGE })
  })

  it('the directory call returns the answer of the server as it is', async () => {
    authenticatedFetch.mockResolvedValue(reply(200, { ok: true, kpis: null, top10: [], page: { total: 0, hasMore: false, rows: [] } }))

    await expect(loadCustomerDirectory({ view: 'all', sections: ['summary'] })).resolves.toMatchObject({ ok: true })
    expect(authenticatedFetch.mock.calls[0]?.[0]).toBe('/api/customers?view=all&sections=summary')
  })

  it('never reads the /api/data/* datasets', () => {
    expect(directoryPath({ view: 'all', sections: ['summary', 'top', 'table'] })).not.toContain('/api/data')
    expect(fichaPath('C-1', { view: 'all' })).not.toContain('/api/data')
  })
})

describe('CU-001B texts', () => {
  it('the reason chip is the same one of Marcas and Mi día, with the real variation in the drop', () => {
    expect(customerAttentionChip(null, null)).toBeNull()
    // CU-001B-HOTFIX2: only two reasons; Inactivo and Perdido are the status (their chip is the Estado one).
    expect(customerAttentionChip({ code: 'to_recover', label: 'Por recuperar' }, null)).toMatchObject({ kind: 'other', label: 'Por recuperar' })
    expect(customerAttentionChip({ code: 'decline', label: 'Caída' }, -0.423)).toMatchObject({ kind: 'declining', label: 'Caída −42 %' })
    expect(customerAttentionChip({ code: 'decline', label: 'Caída' }, null)?.label).toBe('Caída')
  })

  it('brands cell: count and the first names; "—" without brands', () => {
    expect(brandsCellText({ count: 2, labels: ['UNV', 'ZKTECO'] })).toBe('2 · UNV, ZKTECO')
    expect(brandsCellText({ count: 5, labels: ['A', 'B', 'C'] })).toBe('5 · A, B, C y 2 más')
    expect(brandsCellText({ count: 0, labels: [] })).toBe('—')
    expect(brandsCellText(undefined)).toBe('—')
  })

  it('the link of a customer keeps the brand and the period (?brand= is the one of the product ficha and the drivers)', () => {
    expect(customerHref('C-1')).toBe('/customers/C-1')
    expect(customerHref('C 1', { brand: 'UNV' })).toBe('/customers/C%201?brand=UNV')
    expect(customerHref('C-1', { brand: 'UNV', period: '2026-11' })).toBe('/customers/C-1?brand=UNV&period=2026-11')
  })

  it('the history: the newest months first, 6 visible unless the user asks for all', () => {
    const series = Array.from({ length: 24 }, (_, index) => ({ period: `p${index}` })) as never[]

    expect(historyRows(series, 6, false).map((month: { period: string }) => month.period)).toEqual(['p23', 'p22', 'p21', 'p20', 'p19', 'p18'])
    expect(historyRows(series, 6, true)).toHaveLength(24)
  })
})
