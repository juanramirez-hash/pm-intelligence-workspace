// CU-001B-HOTFIX1: the tabs Clientes and Productos of the brand page, rendered with sample answers (the data hook is
// replaced, static markup, no network): the note of "Por recuperar" with the real months in BOTH tabs, and the one
// "Descargar Excel" button (the whole list of the active filter, with the cost note).

import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const hook = vi.hoisted(() => ({ data: null as unknown }))

vi.mock('../../my-day/hooks/useMyDayBlock', () => ({
  useMyDayBlock: () => ({ status: 'success', data: hook.data, error: null, reload: () => undefined }),
}))

import type {
  BrandCustomersResponse,
  BrandHeaderResponse,
  BrandListExportResponse,
  BrandProductsResponse,
} from '../api/brandsTypes'
import { loadBrandCustomersExport, loadBrandProductsExport } from '../api/brandsApi'
import {
  buildListSheet,
  listExportFileName,
  listTruncatedNotice,
  runListExport,
} from '../export/exportBrandList'
import { lossWindowNote } from '../format/brandsFormat'
import { BrandContext } from './brandContext'
import { BrandCustomersTab, BrandProductsTab } from './BrandListTabs'

const text = (html: string) =>
  html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ')

const WINDOW = { baseFrom: '2026-08', baseTo: '2026-08', inactiveFrom: '2026-09', inactiveTo: '2026-10' }
const NOTE = 'Por recuperar: compraron en agosto de 2026 y no compraron ni en septiembre ni en octubre de 2026.'

function render(element: ReactElement, { filter, costHidden = false }: { filter: string, costHidden?: boolean }) {
  const header = { costHidden } as unknown as BrandHeaderResponse

  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[`/brands/UNV/x?filter=${filter}`]}>
      <BrandContext.Provider value={{ routeBrand: 'UNVUNIVIEW', period: '2026-11', header }}>
        {element}
      </BrandContext.Provider>
    </MemoryRouter>,
  )
}

const customersAnswer = (filter: string, extra: Partial<BrandCustomersResponse> = {}) => ({
  ok: true,
  brandKey: 'UNVUNIVIEW',
  filter,
  limit: 50,
  offset: 0,
  counts: { activos: 1, 'por-recuperar': 1 },
  hasMore: false,
  rows: [{ customerId: 'C-1', customerName: 'Cliente Uno', baseRevenue: 1000, avgMonthlyRevenue: 500, activeMonths: 2, lastSaleDate: '2026-08-10', revenue: 10, previousRevenue: 5 }],
  ...extra,
}) as unknown as BrandCustomersResponse

const productsAnswer = (filter: string, extra: Partial<BrandProductsResponse> = {}) => ({
  ok: true,
  brandKey: 'UNVUNIVIEW',
  filter,
  limit: 50,
  offset: 0,
  total: 1,
  hasMore: false,
  rows: [{ itemKey: 'P-1', itemCode: 'P-1', model: 'M1', baseRevenue: 900, baseQuantity: 3, revenue: 10, previousRevenue: 5, quantity: 1 }],
  ...extra,
}) as unknown as BrandProductsResponse

describe('CU-001B-HOTFIX1 "Por recuperar" says its real months (never "— y —")', () => {
  it('the sentence: the base month and the 2 complete months without purchases', () => {
    expect(lossWindowNote(WINDOW)).toBe(NOTE)
    expect(lossWindowNote(null)).toBeNull()
    expect(lossWindowNote(undefined)).toBeNull()
  })

  it('a longer base window and a year boundary read right', () => {
    expect(lossWindowNote({ baseFrom: '2026-06', baseTo: '2026-07', inactiveFrom: '2026-08', inactiveTo: '2026-09' }))
      .toBe('Por recuperar: compraron entre junio y julio de 2026 y no compraron ni en agosto ni en septiembre de 2026.')
    expect(lossWindowNote({ baseFrom: '2025-11', baseTo: '2025-11', inactiveFrom: '2025-12', inactiveTo: '2026-01' }))
      .toBe('Por recuperar: compraron en noviembre de 2025 y no compraron ni en diciembre de 2025 ni en enero de 2026.')
  })

  it('tab Clientes shows the months', () => {
    hook.data = customersAnswer('por-recuperar', { lossWindow: WINDOW })

    const out = text(render(<BrandCustomersTab />, { filter: 'por-recuperar' }))

    expect(out).toContain(NOTE)
    expect(out).not.toContain('—  y —')
    expect(out).not.toMatch(/entre — y —/)
  })

  it('tab Productos shows the months too', () => {
    hook.data = productsAnswer('por-recuperar', { lossWindow: WINDOW })

    const out = text(render(<BrandProductsTab />, { filter: 'por-recuperar' }))

    expect(out).toContain(NOTE)
  })

  it('the other filters do not show it', () => {
    hook.data = productsAnswer('vendidos')

    expect(text(render(<BrandProductsTab />, { filter: 'vendidos' }))).not.toContain('Por recuperar: compraron')
  })
})

describe('CU-001B-HOTFIX1 one "Descargar Excel" button in both tabs', () => {
  it.each(['activos', 'por-recuperar', 'suben', 'bajan', 'impulsan'])('Clientes · %s: the button is there', (filter) => {
    hook.data = customersAnswer(filter, { lossWindow: WINDOW })

    const out = render(<BrandCustomersTab />, { filter })

    expect(out).toContain('data-list-export="clientes"')
    expect(text(out)).toContain('Descargar Excel')
  })

  it.each(['vendidos', 'por-recuperar', 'agotados'])('Productos · %s: the button is there', (filter) => {
    hook.data = productsAnswer(filter, { lossWindow: WINDOW })

    const out = render(<BrandProductsTab />, { filter })

    expect(out).toContain('data-list-export="productos"')
    expect(text(out)).toContain('Descargar Excel')
  })

  it('the old per-block button of Impulsan is replaced by the same one (not two buttons)', () => {
    hook.data = customersAnswer('impulsan')

    const out = render(<BrandCustomersTab />, { filter: 'impulsan' })

    expect(out.match(/Descargar Excel/g)).toHaveLength(1)
    expect(out).not.toContain('data-driver-download')
  })

  it('a filter without rows has no button', () => {
    hook.data = customersAnswer('suben', { rows: [] })

    expect(render(<BrandCustomersTab />, { filter: 'suben' })).not.toContain('data-list-export')
  })

  it('without cost access the screens that carry the profit say it is not in the file; the others do not', () => {
    hook.data = customersAnswer('activos')
    expect(text(render(<BrandCustomersTab />, { filter: 'activos', costHidden: true }))).toContain('Sin acceso a costos: el archivo no incluye utilidad bruta.')

    hook.data = customersAnswer('por-recuperar', { lossWindow: WINDOW })
    expect(text(render(<BrandCustomersTab />, { filter: 'por-recuperar', costHidden: true }))).not.toContain('el archivo no incluye utilidad bruta')

    hook.data = productsAnswer('vendidos')
    expect(text(render(<BrandProductsTab />, { filter: 'vendidos', costHidden: true }))).toContain('Sin acceso a costos: el archivo no incluye utilidad bruta.')

    hook.data = productsAnswer('agotados')
    expect(text(render(<BrandProductsTab />, { filter: 'agotados', costHidden: true }))).not.toContain('el archivo no incluye utilidad bruta')
  })
})

describe('CU-001B-HOTFIX1 what the button does', () => {
  const response = (rows: number, extra: Partial<BrandListExportResponse> = {}): BrandListExportResponse => ({
    ok: true,
    brandKey: 'UNVUNIVIEW',
    brandLabel: 'UNV (UNIVIEW)',
    period: '2026-11',
    periods: ['2026-11'],
    dataCutoff: '2026-11-24',
    costHidden: false,
    filter: 'impulsan',
    maxRows: 20000,
    truncated: false,
    columns: [{ key: 'customerId', label: 'Clave' }, { key: 'customerName', label: 'Cliente' }, { key: 'brand', label: 'Marca' }],
    rows: Array.from({ length: rows }, (_, index) => ({ customerId: `C-${index + 1}`, customerName: `Cliente ${index + 1}`, brand: 'UNV (UNIVIEW)' })),
    ...extra,
  } as unknown as BrandListExportResponse)

  it('writes EVERY row the server sent (not the visible page) and tells how many', async () => {
    const write = vi.fn(async (_kind: string, answer: BrandListExportResponse) => ({ fileName: 'x.xlsx', rows: answer.rows.length }))
    const load = vi.fn(async () => response(1234))

    const outcome = await runListExport('clientes', load, write)

    expect(load).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenCalledTimes(1)
    expect(write.mock.calls[0]?.[1].rows).toHaveLength(1234)
    expect(outcome).toEqual({ status: 'done', fileName: 'x.xlsx', rows: 1234, truncated: false, maxRows: 20000 })
  })

  it('a list cut at the maximum is reported', async () => {
    const outcome = await runListExport('productos', async () => response(20000, { truncated: true }), async (_kind, answer) => ({ fileName: 'y.xlsx', rows: answer.rows.length }))

    expect(outcome).toMatchObject({ status: 'done', truncated: true, rows: 20000 })
    expect(listTruncatedNotice(20000)).toContain('20,000')
  })

  it('a failure is a message, not an exception', async () => {
    const outcome = await runListExport('clientes', async () => { throw new Error('La consulta respondió 500') }, vi.fn())

    expect(outcome).toEqual({ status: 'error', message: 'La consulta respondió 500' })
  })

  it('the sheet is the header and one row per customer, in the order of the columns of the server (no cost column to hide)', () => {
    const sheet = buildListSheet(response(3))

    expect(sheet).toHaveLength(4)
    expect(sheet[0]).toEqual(['Clave', 'Cliente', 'Marca'])
    expect(sheet[3]).toEqual(['C-3', 'Cliente 3', 'UNV (UNIVIEW)'])
  })

  it('the file name: tab, filter, brand and period', () => {
    expect(listExportFileName('clientes', 'impulsan', 'UNVUNIVIEW', '2026-11')).toBe('clientes-impulsan-UNVUNIVIEW-2026-11.xlsx')
    expect(listExportFileName('productos', 'por-recuperar', 'UNV (UNIVIEW)', null)).toBe('productos-por-recuperar-UNV_UNIVIEW_-sin-periodo.xlsx')
  })
})

describe('CU-001B-HOTFIX1 the calls of the button ask for the active filter', () => {
  it('the paths of the two exports carry the brand, the period and the filter', async () => {
    const calls: string[] = []

    vi.stubGlobal('fetch', async (input: string) => {
      calls.push(String(input))

      return { ok: true, status: 200, json: async () => ({ ok: true, rows: [], columns: [] }) }
    })

    await loadBrandCustomersExport('UNV (UNIVIEW)', { period: '2026-11', filter: 'impulsan' })
    await loadBrandProductsExport('UNVUNIVIEW', { period: null, filter: 'agotados' })
    vi.unstubAllGlobals()

    expect(calls).toEqual([
      '/api/brands/UNV%20(UNIVIEW)/customers/export?period=2026-11&filter=impulsan',
      '/api/brands/UNVUNIVIEW/products/export?filter=agotados',
    ])
  })
})
