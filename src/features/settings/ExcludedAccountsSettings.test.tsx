// MB-003: Configuración > Cuentas excluidas (administrators only): the list, the
// form with the search of a customer, the explanation of the counts it affects and
// the client of /api/settings/excluded-accounts.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const authenticatedFetch = vi.hoisted(() => vi.fn())

vi.mock('../../shared/http/authenticatedFetch', () => ({
  authenticatedFetch,
}))

import type { ExcludedAccountsResponse } from './excludedAccountsRepository'

import {
  addExcludedAccount,
  loadExcludedAccounts,
  removeExcludedAccount,
  searchExcludedCustomers,
  updateExcludedAccount,
} from './excludedAccountsRepository'

import { ExcludedAccountsView } from './ExcludedAccountsSettings'

import {
  EXCLUDED_ACCOUNTS_EFFECT,
  EXCLUDED_ACCOUNTS_NOTE,
} from './excludedAccountsText'

const text = (html: string) =>
  html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ')

const DATA: ExcludedAccountsResponse = {
  ok: true,
  accounts: [
    { id: '1', brandKey: null, brandLabel: null, scope: 'all', customerId: '001000', customerName: '001000 VENTA PUBLICO GENERAL', note: 'Mostrador', createdAt: '2026-12-01T10:00:00.000Z' },
    { id: '2', brandKey: 'BELDEN', brandLabel: 'BELDEN', scope: 'brand', customerId: 'C-BELDEN', customerName: 'BELDEN INC', note: null, createdAt: '2026-12-01T11:00:00.000Z' },
  ],
  brands: [{ brandKey: 'BELDEN', brandLabel: 'BELDEN' }, { brandKey: 'ZKTECO', brandLabel: 'ZKTECO' }],
  limits: { noteMax: 200, searchMinimum: 2, searchLimit: 20 },
}

const noop = () => {}

const view = (extra: Partial<Parameters<typeof ExcludedAccountsView>[0]> = {}) =>
  renderToStaticMarkup(
    <ExcludedAccountsView
      data={DATA}
      status="success"
      error={null}
      busy={false}
      message={null}
      matches={null}
      searching={false}
      onSearch={noop}
      onAdd={noop}
      onUpdate={noop}
      onRemove={noop}
      onRetry={noop}
      {...extra}
    />,
  )

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

beforeEach(() => {
  authenticatedFetch.mockReset()
  authenticatedFetch.mockImplementation(async () => json({ ok: true }))
})

describe('MB-003 Cuentas excluidas: the screen', () => {
  it('explains what an excluded account leaves out and that its sales still add up', () => {
    const content = text(view())

    expect(content).toContain('Cuentas excluidas')
    expect(content).toContain('Una cuenta excluida deja de contarse en:')

    for (const line of EXCLUDED_ACCOUNTS_EFFECT) {
      expect(content).toContain(line)
    }

    expect(content).toContain(EXCLUDED_ACCOUNTS_NOTE)
    expect(content).toContain('Sus ventas se siguen sumando')
    expect(content).toContain('"por recuperar"')
    expect(content).toContain('"bajan"')
  })

  it('lists the accounts by brand (manufacturers) and for every brand (generic), with the customer and the note', () => {
    const html = view()
    const content = text(html)

    expect(html.match(/data-excluded-account="/g)).toHaveLength(2)
    expect(content).toContain('Todas las marcas')
    expect(content).toContain('001000 VENTA PUBLICO GENERAL')
    expect(content).toContain('Mostrador')
    expect(content).toContain('BELDEN INC')
    expect(content).toContain('C-BELDEN')
    expect(content).toContain('2 cuentas')
    expect(content).toContain('Editar')
    expect(content).toContain('Quitar')
  })

  it('the form: applies to one brand or to all, the brand to choose from and the search by key or name', () => {
    const html = view()
    const content = text(html)

    expect(html).toContain('data-excluded-form="true"')
    expect(content).toContain('Una marca (fabricante)')
    expect(content).toContain('Todas las marcas (cuenta genérica)')
    expect(content).toContain('Elige una marca')
    expect(content).toContain('ZKTECO')
    expect(content).toContain('Buscar al cliente por clave o nombre')
    expect(content).toContain('Elige un cliente de la búsqueda.')
    // Nothing can be added until a customer is chosen.
    expect(html).toMatch(/<button type="submit" disabled=""[^>]*>Agregar<\/button>/)
  })

  it('the result of a search: the customer, its id, its sales and its brands, to choose one', () => {
    const html = view({ matches: [{ customerId: 'C-BELDEN', customerName: 'BELDEN INC', revenue: 120000, brands: ['BELDEN'] }] })
    const content = text(html)

    expect(html).toContain('data-excluded-match="C-BELDEN"')
    expect(content).toContain('BELDEN INC C-BELDEN Ventas $120,000 Marcas: BELDEN')
    expect(content).toContain('Elegir')
  })

  it('a search without results says so', () => {
    expect(text(view({ matches: [] }))).toContain('No se encontró ningún cliente con ventas.')
  })

  it('no accounts yet: every customer counts', () => {
    expect(text(view({ data: { ...DATA, accounts: [] } }))).toContain('Todavía no hay cuentas excluidas: todos los clientes se cuentan.')
  })

  it('shows the message of the last operation and the error of the load', () => {
    expect(text(view({ message: 'Cuenta agregada: deja de contarse como cliente por recuperar.' }))).toContain('Cuenta agregada')
    expect(text(view({ data: null, status: 'error', error: new Error('No se pudo consultar') }))).toContain('No se pudo consultar')
  })

  it('no English words', () => {
    expect(text(view())).not.toMatch(/Executive|Brief|Why|Recommended/i)
  })
})

describe('MB-003 Cuentas excluidas: the client', () => {
  it('reads and writes only /api/settings/excluded-accounts', async () => {
    await loadExcludedAccounts()
    await searchExcludedCustomers('belden', 'BELDEN')
    await searchExcludedCustomers('001000', null)
    await addExcludedAccount({ brandKey: null, customerId: '001000', note: null })
    await updateExcludedAccount('2', { brandKey: 'ZKTECO', note: 'x' })
    await removeExcludedAccount('2')

    const calls = authenticatedFetch.mock.calls.map(([url, init]) => `${(init as RequestInit | undefined)?.method ?? 'GET'} ${String(url)}`)

    expect(calls).toEqual([
      'GET /api/settings/excluded-accounts',
      'GET /api/settings/excluded-accounts/customers?q=belden&brand=BELDEN',
      'GET /api/settings/excluded-accounts/customers?q=001000',
      'POST /api/settings/excluded-accounts',
      'PUT /api/settings/excluded-accounts/2',
      'DELETE /api/settings/excluded-accounts/2',
    ])
    expect(calls.some((call) => call.includes('/api/data'))).toBe(false)
  })

  it('sends the brand (null = every brand), the customer and the note', async () => {
    await addExcludedAccount({ brandKey: 'BELDEN', customerId: 'C-BELDEN', note: 'Fabricante' })

    expect(JSON.parse(String(authenticatedFetch.mock.calls[0]?.[1]?.body))).toEqual({ brandKey: 'BELDEN', customerId: 'C-BELDEN', note: 'Fabricante' })

    await addExcludedAccount({ brandKey: null, customerId: '001000', note: null })

    expect(JSON.parse(String(authenticatedFetch.mock.calls[1]?.[1]?.body))).toEqual({ brandKey: null, customerId: '001000', note: null })
  })

  it('the error of the server is the message (409 already excluded, 403 not an administrator)', async () => {
    authenticatedFetch.mockImplementationOnce(async () => json({ ok: false, error: 'Esa cuenta ya está excluida para esa marca' }, 409))
    await expect(addExcludedAccount({ brandKey: 'BELDEN', customerId: 'C-BELDEN', note: null })).rejects.toThrow('Esa cuenta ya está excluida para esa marca')

    authenticatedFetch.mockImplementationOnce(async () => json(null, 403))
    await expect(loadExcludedAccounts()).rejects.toThrow('La consulta respondió 403')
  })
})
