// PRJ-001B: the URL state of the screen (the filters, the month, the order and the page live in the URL), the links
// from the month close, the calls to the server (the same filters for the table and the Excel) and the texts of a row.

import { afterEach, describe, expect, it, vi } from 'vitest'

const authenticatedFetch = vi.fn()

vi.mock('../../shared/http/authenticatedFetch', () => ({
  authenticatedFetch: (...args: unknown[]) => authenticatedFetch(...args),
}))

import {
  ProjectsApiError,
  exportPath,
  listPath,
  loadProjects,
  loadProjectsExport,
  projectsErrorMessage,
} from './api/projectsApi'
import type { ProjectRow } from './api/projectsTypes'
import { projectsFileName } from './export/exportProjects'
import {
  DEFAULT_URL_STATE,
  SORT_OPTIONS,
  billedPercentageText,
  formatUsd,
  hasActiveFilters,
  historyNote,
  historyText,
  parseProjectsSearch,
  patchProjectsState,
  projectAmountText,
  projectsHref,
  projectsRequest,
  projectsSearchParams,
  rowNotices,
  sortOptionId,
  viewOfSearch,
} from './format/projectsFormat'
import { runListExport } from '../brands/export/exportBrandList'

afterEach(() => {
  authenticatedFetch.mockReset()
})

const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body })
const parse = (query: string) => parseProjectsSearch(new URLSearchParams(query))

describe('PRJ-001B the URL carries the month, the filters, the order and the page', () => {
  it('a URL becomes the state; an empty one is the default (the month of the cutoff is the server\'s)', () => {
    expect(parse('')).toEqual(DEFAULT_URL_STATE)
    expect(parse('month=2026-12&brand=ZKTECO&pm=RH100%20ANA%20PM&bd=__none__&executive=RH300&branch=CDMX&stage=05&q=torre&sort=billed&dir=asc&offset=100')).toEqual({
      month: '2026-12', brand: 'ZKTECO', pm: 'RH100 ANA PM', bd: '__none__', executive: 'RH300', branch: 'CDMX', stage: '05', q: 'torre', sort: 'billed', dir: 'asc', offset: 100,
    })
  })

  it('the state becomes a URL with only what is not the default, and it comes back the same (the links and "volver" work)', () => {
    const state = parse('month=all&pm=RH100%20ANA%20PM&stage=06&q=%20torre%20&sort=moved&dir=desc&offset=50')
    const params = projectsSearchParams(state)

    expect(params.toString()).toBe('month=all&pm=RH100+ANA+PM&stage=06&q=torre&sort=moved&dir=desc&offset=50')
    expect(parseProjectsSearch(params)).toEqual({ ...state, q: 'torre' })
    expect(projectsSearchParams(DEFAULT_URL_STATE).toString()).toBe('')
  })

  it('anything invalid falls back to its default: a pasted link never breaks the screen', () => {
    expect(parse('month=2026-13&stage=09&sort=hack&dir=sideways&offset=-5&brand=' + 'x'.repeat(300))).toEqual(DEFAULT_URL_STATE)
    expect(parse('offset=abc').offset).toBe(0)
    expect(parse('month=all').month).toBe('all')
  })

  it('the view is not part of the URL of the state (it is the shared one); a link may open it on a view', () => {
    expect(projectsSearchParams({ ...DEFAULT_URL_STATE, month: '2026-12' }).has('view')).toBe(false)
    expect(viewOfSearch(new URLSearchParams('view=all'))).toBe('all')
    expect(viewOfSearch(new URLSearchParams('view=mine'))).toBe('mine')
    expect(viewOfSearch(new URLSearchParams('view=otra'))).toBeNull()
    expect(viewOfSearch(new URLSearchParams(''))).toBeNull()
  })

  it('a change of a filter, the month or the order starts again on the first page; a change of page keeps it', () => {
    const state = { ...DEFAULT_URL_STATE, offset: 100 }

    expect(patchProjectsState(state, { pm: 'RH100' }).offset).toBe(0)
    expect(patchProjectsState(state, { month: '2027-01' }).offset).toBe(0)
    expect(patchProjectsState(state, { sort: 'billed', dir: 'asc' }).offset).toBe(0)
    expect(patchProjectsState(state, { offset: 150 }).offset).toBe(150)
  })

  it('"filters on" means a filter, not the month nor the order', () => {
    expect(hasActiveFilters(DEFAULT_URL_STATE)).toBe(false)
    const monthAndOrder = { ...DEFAULT_URL_STATE, month: '2027-01', sort: 'name' as const, dir: 'asc' as const }

    expect(hasActiveFilters(monthAndOrder)).toBe(false)
    expect(hasActiveFilters({ ...DEFAULT_URL_STATE, q: ' ' })).toBe(false)
    expect(hasActiveFilters({ ...DEFAULT_URL_STATE, branch: 'CDMX' })).toBe(true)
  })

  it('every order of the screen is one the server accepts (and the select finds its option)', () => {
    for (const option of SORT_OPTIONS) {
      expect(['weighted', 'amount', 'billing-date', 'billed', 'moved', 'name']).toContain(option.sort)
      expect(sortOptionId(option.sort, option.dir)).toBe(option.id)
    }

    expect(sortOptionId('weighted', 'asc')).toBe('weighted')
  })
})

describe('PRJ-001B "Ver proyectos del mes": the links from the close', () => {
  it('open /projects with the month and the view of the screen that links', () => {
    expect(projectsHref({ month: '2026-12', view: 'all' })).toBe('/projects?month=2026-12&view=all')
    expect(projectsHref({ month: '2026-12', view: 'mine' })).toBe('/projects?month=2026-12&view=mine')
  })

  it('from the brand page: the brand and the month', () => {
    expect(projectsHref({ month: '2026-11', brand: 'UNVUNIVIEW', view: 'all' })).toBe('/projects?month=2026-11&brand=UNVUNIVIEW&view=all')
    expect(projectsHref({ month: '2026-11', brand: 'STREAMAX - MERIVA' })).toBe('/projects?month=2026-11&brand=STREAMAX+-+MERIVA')
  })

  it('a missing or invalid month is left out (the screen opens on the month of the cutoff)', () => {
    expect(projectsHref({})).toBe('/projects')
    expect(projectsHref({ month: null, view: null })).toBe('/projects')
    expect(projectsHref({ month: 'nov' })).toBe('/projects')
  })

  it('the link opens the state the screen reads: month and brand', () => {
    const [, query] = projectsHref({ month: '2026-12', brand: 'ZKTECO', view: 'all' }).split('?')

    expect(parse(query!)).toMatchObject({ month: '2026-12', brand: 'ZKTECO' })
    expect(viewOfSearch(new URLSearchParams(query))).toBe('all')
  })
})

describe('PRJ-001B the calls: the table and the Excel ask for the same filters', () => {
  const state = parse('month=2026-12&brand=ZKTECO&pm=RH100%20ANA%20PM&stage=05&q=%20torre%20&sort=billed&dir=asc&offset=100')

  it('the table: the page of 50 from the offset; view=all only when it is "all"', () => {
    expect(listPath(projectsRequest(state, 'mine'))).toBe('/api/projects?month=2026-12&brand=ZKTECO&pm=RH100+ANA+PM&stage=05&q=torre&sort=billed&dir=asc&limit=50&offset=100')
    expect(listPath(projectsRequest(DEFAULT_URL_STATE, 'all'))).toBe('/api/projects?view=all&limit=50')
    expect(listPath(projectsRequest(DEFAULT_URL_STATE, 'mine'))).toBe('/api/projects?limit=50')
  })

  it('the Excel: the same filters, without paging (the server sends the whole list)', () => {
    const request = projectsRequest(state, 'all')
    const table = new URLSearchParams(listPath(request).split('?')[1])
    const file = new URLSearchParams(exportPath(request).split('?')[1])

    expect(exportPath(request).startsWith('/api/projects/export?')).toBe(true)
    expect(file.has('limit')).toBe(false)
    expect(file.has('offset')).toBe(false)

    for (const key of ['view', 'month', 'brand', 'pm', 'bd', 'executive', 'branch', 'stage', 'q', 'sort', 'dir']) {
      expect(file.get(key), key).toBe(table.get(key))
    }
  })

  it('the text of the file travels as it is, with the "sin asignar" token', () => {
    expect(listPath(projectsRequest({ ...DEFAULT_URL_STATE, pm: '__none__', bd: 'RH200 BETO BD' }, 'mine'))).toContain('pm=__none__&bd=RH200+BETO+BD')
  })

  it('never reads the /api/data/* datasets', () => {
    expect(listPath(projectsRequest(state, 'all'))).not.toContain('/api/data')
    expect(exportPath(projectsRequest(state, 'all'))).not.toContain('/api/data')
  })

  it('answers what the server answers; a failure is a message, not a bare status', async () => {
    authenticatedFetch.mockResolvedValueOnce(reply(200, { ok: true, rows: [] }))
    await expect(loadProjects(projectsRequest(DEFAULT_URL_STATE, 'all'))).resolves.toMatchObject({ ok: true })
    expect(authenticatedFetch.mock.calls[0]?.[0]).toBe('/api/projects?view=all&limit=50')

    authenticatedFetch.mockResolvedValueOnce(reply(403, { error: 'Marca fuera del alcance del usuario' }))

    const error = await loadProjects(projectsRequest({ ...DEFAULT_URL_STATE, brand: 'HIKVISION' }, 'mine')).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ProjectsApiError)
    expect(error).toMatchObject({ status: 403, message: 'Marca fuera del alcance del usuario' })
    expect(projectsErrorMessage(403, null)).toBe('No tienes acceso a esta vista o a esta marca.')
    expect(projectsErrorMessage(400, null)).toBe('Alguno de los filtros no es válido.')
    expect(projectsErrorMessage(500, null)).toBe('La consulta respondió 500')
  })

  it('the Excel call goes to /api/projects/export', async () => {
    authenticatedFetch.mockResolvedValueOnce(reply(200, { ok: true, columns: [], rows: [] }))
    await loadProjectsExport(projectsRequest(DEFAULT_URL_STATE, 'mine'))

    expect(authenticatedFetch.mock.calls[0]?.[0]).toBe('/api/projects/export')
  })
})

describe('PRJ-001B Excel: the whole list the server sent', () => {
  const answer = (rows: number, extra: Record<string, unknown> = {}) => ({
    ok: true as const,
    month: '2026-12',
    dataCutoff: '2026-12-03',
    maxRows: 20000,
    truncated: false,
    total: rows,
    columns: [{ key: 'projectId', label: 'Proyecto' }],
    rows: Array.from({ length: rows }, (_, index) => ({ projectId: `P${index}` })),
    ...extra,
  })

  it('writes EVERY row (not the visible page) and tells how many', async () => {
    const write = vi.fn(async (_kind: string, response: { rows: unknown[] }) => ({ fileName: 'x.xlsx', rows: response.rows.length }))
    const outcome = await runListExport('proyectos', async () => answer(777), write)

    expect(write.mock.calls[0]?.[0]).toBe('proyectos')
    expect(outcome).toEqual({ status: 'done', fileName: 'x.xlsx', rows: 777, truncated: false, maxRows: 20000 })
  })

  it('a list cut at the maximum is reported; a failure is a message', async () => {
    const cut = await runListExport('proyectos', async () => answer(20000, { truncated: true }), async (_kind, response) => ({ fileName: 'y.xlsx', rows: response.rows.length }))
    const failed = await runListExport('proyectos', async () => { throw new Error('La consulta respondió 500') }, vi.fn())

    expect(cut).toMatchObject({ status: 'done', truncated: true })
    expect(failed).toEqual({ status: 'error', message: 'La consulta respondió 500' })
  })

  it('the file name: the month and the cutoff', () => {
    expect(projectsFileName('2026-12', '2026-12-03')).toBe('proyectos-2026-12-corte-2026-12-03.xlsx')
    expect(projectsFileName('all', '2026-12-03')).toBe('proyectos-todos-los-meses-corte-2026-12-03.xlsx')
    expect(projectsFileName('2026-12', null)).toBe('proyectos-2026-12.xlsx')
  })
})

describe('PRJ-001B the texts of a row', () => {
  const base = {
    stage: 'mature', statusCode: '06', entersClose: true, contribution: 'included', entry: 'primary', overdue: false, concentrationAlert: false,
    estimatedBillingDate: '2026-12-15', currency: 'USD', amountToClose: 1000,
    history: { snapshots: 0, firstBillingDate: null, movedDays: null, movedDate: false, dateChanges: 0, amountChanges: 0 },
  } as unknown as ProjectRow
  const kinds = (row: Partial<ProjectRow>) => rowNotices({ ...base, ...row } as ProjectRow).map((notice) => notice.kind)

  it('a stage 06 of the open month enters the close; before 05 it does not; another reason is told', () => {
    expect(kinds({})).toEqual(['in-close'])
    expect(kinds({ stage: 'potential', statusCode: '03', entersClose: false })).toEqual(['not-in-close'])
    expect(rowNotices({ ...base, entersClose: false, contribution: 'missing-rate' } as ProjectRow)[0]?.text).toMatch(/^No entra al cierre: /)
    expect(rowNotices({ ...base, entersClose: false } as ProjectRow)[0]?.text).toBe('No es del cierre del mes abierto')
  })

  it('the date: overdue, none, moved; and how it entered the selection', () => {
    expect(kinds({ overdue: true })).toContain('overdue')
    expect(kinds({ estimatedBillingDate: null })).toContain('no-date')
    expect(kinds({ estimatedBillingDate: null })).not.toContain('overdue')
    expect(kinds({ history: { ...base.history, movedDate: true, movedDays: 75 } })).toContain('moved')
    expect(kinds({ entry: 'billed' })).toContain('billed-brand')
    expect(kinds({ concentrationAlert: true })).toContain('concentration')
  })

  it('amounts and percentages: "—" for what the report does not bring, never 0', () => {
    expect(formatUsd(1_221_896)).toBe('USD 1,221,896')
    expect(formatUsd(null)).toBe('—')
    expect(billedPercentageText(null)).toBe('—')
    expect(billedPercentageText(0)).toBe('0.0%')
    expect(billedPercentageText(0.5)).toBe('50.0%')
    expect(projectAmountText({ amountToClose: null, currency: 'USD' })).toBe('—')
    expect(projectAmountText({ amountToClose: 500, currency: 'EUR' })).toBe('EUR 500')
    expect(projectAmountText({ amountToClose: 500, currency: null })).toBe('Sin moneda 500')
  })

  it('the history: "—" before the first load of it; how many times the date and the amount changed', () => {
    const history = (overrides: object) => ({ snapshots: 2, firstBillingDate: null, movedDays: null, movedDate: false, dateChanges: 0, amountChanges: 0, ...overrides })

    expect(historyText(history({ snapshots: 0 }))).toBe('—')
    expect(historyText(history({}))).toBe('Sin cambios')
    expect(historyText(history({ dateChanges: 1 }))).toBe('1 cambio de fecha')
    expect(historyText(history({ dateChanges: 3, amountChanges: 2 }))).toBe('3 cambios de fecha · 2 cambios de monto')
  })

  it('the note of the moved dates says since when there is a history, or why there is none', () => {
    expect(historyNote({ since: '2026-12-01T18:00:00Z', hasHistory: true })).toBe('Historial desde 1 dic 2026')
    expect(historyNote({ since: null, hasHistory: false })).toMatch(/^Sin historial todavía/)
    expect(historyNote(null)).toMatch(/^Sin historial todavía/)
  })
})
