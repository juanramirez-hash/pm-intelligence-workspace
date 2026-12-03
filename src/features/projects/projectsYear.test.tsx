// PRJ-001C: the year over year of the project invoicing in Análisis > Proyectos, rendered with sample answers of the
// server (static markup, no network): the three tabs and their columns, the six concepts, a year without coverage
// ("—" and "Sin datos de facturas de proyecto antes de <fecha>", never 0), the hidden costs, the wait of business day 10,
// the collapsed "Todas" with "Ver comparativo", and the call (same scope and filters as the table, no stage / search /
// paging).

import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

const authenticatedFetch = vi.fn()

vi.mock('../../shared/http/authenticatedFetch', () => ({
  authenticatedFetch: (...args: unknown[]) => authenticatedFetch(...args),
}))

import { loadProjectsYearOverYear, yearPath } from './api/projectsApi'
import type {
  ProjectYearOverYear,
  ProjectYearSlots,
  ProjectYearWindow,
  ProjectsRequest,
  ProjectsYearResponse,
} from './api/projectsTypes'
import { ProjectsYearComparison, ProjectsYearPanelView } from './components/ProjectsYearComparison'
import { coverageNote, sharePointsText, yearRequestKey } from './format/projectsFormat'

const text = (html: string) =>
  html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ')

const NOOP = () => undefined

const request = (overrides: Partial<ProjectsRequest> = {}): ProjectsRequest => ({
  view: 'mine',
  month: '2026-12',
  brand: '',
  pm: '',
  bd: '',
  executive: '',
  branch: '',
  stage: '',
  q: '',
  sort: 'weighted',
  dir: 'desc',
  limit: 50,
  offset: 0,
  ...overrides,
})

const windowOf = (year: number, revenue: number, overrides: Partial<ProjectYearWindow> = {}): ProjectYearWindow => ({
  year,
  periodId: `${year}-12`,
  dateFrom: `${year}-12-01`,
  dateTo: `${year}-12-12`,
  workingDays: 10,
  revenue,
  totalRevenue: revenue * 20,
  share: 0.05,
  grossProfit: revenue / 5,
  grossMargin: 0.2,
  projects: 4,
  clients: 3,
  ...overrides,
})

const variation = { amount: 100, percentage: 0.25 }
const noVariation = { amount: null, percentage: null }

const slots = (overrides: Partial<ProjectYearSlots> = {}): ProjectYearSlots => ({
  current: windowOf(2026, 500_000),
  previousYear: windowOf(2025, 400_000),
  twoYearsBack: windowOf(2024, 300_000),
  incomplete: { previousYear: false, twoYearsBack: false },
  variations: {
    vsPreviousYear: { revenue: variation, grossProfit: variation, grossMarginPoints: 1.5, projects: variation, clients: variation, sharePoints: 0.4 },
    vsTwoYearsBack: { revenue: variation, grossProfit: variation, grossMarginPoints: -2.5, projects: variation, clients: variation, sharePoints: -0.8 },
  },
  ...overrides,
})

const answer = (overrides: Partial<ProjectYearOverYear> = {}): ProjectYearOverYear => ({
  available: true,
  currentYear: 2026,
  closed: false,
  costHidden: false,
  realizedOnly: true,
  declineEvaluation: { evaluable: true, minWorkingDays: 10, elapsed: 12, total: 22 },
  coverage: { from: '2024-01-02', to: '2026-12-02', incomplete: [] },
  monthly: slots(),
  ytd: slots(),
  annual: slots(),
  ...overrides,
})

const response = (yearOverYear: ProjectYearOverYear | null, extra: Partial<ProjectsYearResponse> = {}): ProjectsYearResponse => ({
  ok: true,
  view: 'mine',
  brandScope: 'assigned',
  dataCutoff: '2026-12-02',
  yearOverYear,
  ...extra,
})

const panel = (props: Partial<Parameters<typeof ProjectsYearPanelView>[0]> = {}) =>
  renderToStaticMarkup(
    <ProjectsYearPanelView view="mine" status="success" data={response(answer())} error={null} onRetry={NOOP} {...props} />,
  )

afterEach(() => {
  authenticatedFetch.mockReset()
})

describe('PRJ-001C the three tabs and the columns of the portfolio comparison', () => {
  it('has Mes equivalente, Acumulado YTD and Cierre anual, and the columns 2026 · 2025 · 2024 · vs 2025 · vs 2024', () => {
    const html = panel()
    const content = text(html)

    for (const label of ['Mes equivalente', 'Acumulado YTD', 'Cierre anual']) {
      expect(content).toContain(label)
    }

    expect(html).toContain('data-project-year-mode="monthly"')
    expect(html).toContain('data-project-year-mode="ytd"')
    expect(html).toContain('data-project-year-mode="annual"')
    expect(content).toMatch(/Concepto 2026 .* 2025 .* 2024 .* vs 2025 vs 2024/)
  })

  it('the six concepts, with the figures and the variations of the answer', () => {
    const html = panel()
    const content = text(html)

    for (const key of ['revenue', 'share', 'grossProfit', 'margin', 'projects', 'clients']) {
      expect(html).toContain(`data-project-year-row="${key}"`)
    }

    for (const label of [
      'Facturación de proyectos',
      '% de la venta total del periodo',
      'Utilidad bruta',
      'Margen',
      'Proyectos facturados',
      'Clientes con factura de proyecto',
    ]) {
      expect(content).toContain(label)
    }

    expect(content).toContain('$500,000')
    expect(content).toContain('$400,000')
    expect(content).toContain('$300,000')
    expect(content).toContain('+25.0%')
    expect(content).toContain('+1.5 pp')
    expect(content).toContain('+0.4 pp')
    expect(content).toContain('-2.5 pp')
  })

  it('the columns carry the dates and the business days of their window (the same calendar as Marcas)', () => {
    const content = text(panel())

    expect(content).toContain('10 días hábiles')
  })

  it('the annual tab: the year in course is "al corte", has no variation and says why', () => {
    const noChange = { revenue: noVariation, grossProfit: noVariation, grossMarginPoints: null, projects: noVariation, clients: noVariation, sharePoints: null }
    const html = renderToStaticMarkup(
      <ProjectsYearComparison
        initialMode="annual"
        data={answer({ annual: slots({ variations: { vsPreviousYear: noChange, vsTwoYearsBack: noChange } }) })}
      />,
    )
    const content = text(html)

    expect(content).toContain('2026 (al corte)')
    expect(content).toContain('no se compara contra un año completo')
    expect(content).not.toContain('+25.0%')
  })

  it('an unavailable comparison says why', () => {
    const html = renderToStaticMarkup(
      <ProjectsYearComparison data={{ ...answer(), available: false, description: 'El periodo seleccionado todavía no tiene corte de datos.' }} />,
    )

    expect(text(html)).toContain('El periodo seleccionado todavía no tiene corte de datos.')
  })
})

describe('PRJ-001C coverage: a year without invoices on record is "—" with its note, never 0', () => {
  const incomplete = answer({
    coverage: { from: '2025-01-02', to: '2026-12-02', incomplete: ['monthly:2024', 'ytd:2024', 'fy:2024'] },
    monthly: slots({
      twoYearsBack: null,
      incomplete: { previousYear: false, twoYearsBack: true },
      variations: {
        vsPreviousYear: slots().variations.vsPreviousYear,
        vsTwoYearsBack: null,
      },
    }),
  })

  it('the column says "Sin datos de facturas de proyecto antes de <fecha>" and its cells and variations are "—"', () => {
    const html = panel({ data: response(incomplete) })
    const content = text(html)

    expect(html).toContain('data-project-year-incomplete="true"')
    expect(content).toContain('Sin datos de facturas de proyecto antes de 2 ene 2025')
    // The covered years keep their figures; the one without coverage has none (the "$300,000" of 2024 is not there).
    expect(content).toContain('$500,000')
    expect(content).toContain('$400,000')
    expect(content).not.toContain('$300,000')

    const revenueRow = /data-project-year-row="revenue".*?<\/tr>/s.exec(html)?.[0] ?? ''
    const cells = [...revenueRow.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map((match) => text(match[1]!).trim())

    // Concepto · 2026 · 2025 · 2024 · vs 2025 · vs 2024
    expect(cells).toEqual(['Facturación de proyectos', '$500,000', '$400,000', '—', '+25.0%', '—'])
  })

  it('a covered window without invoices is a real zero, not "—"', () => {
    const html = panel({
      data: response(answer({ monthly: slots({ previousYear: windowOf(2025, 0, { share: 0, projects: 0, clients: 0 }) }) })),
    })
    const revenueRow = /data-project-year-row="revenue".*?<\/tr>/s.exec(html)?.[0] ?? ''
    const cells = [...revenueRow.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map((match) => text(match[1]!).trim())

    expect(cells[2]).toBe('$0')
  })

  it('without any project invoice on record every column says so', () => {
    const none = answer({
      coverage: { from: null, to: null, incomplete: ['monthly:2026', 'monthly:2025', 'monthly:2024'] },
      monthly: slots({ current: null, previousYear: null, twoYearsBack: null, incomplete: { previousYear: true, twoYearsBack: true }, variations: { vsPreviousYear: null, vsTwoYearsBack: null } }),
    })
    const content = text(panel({ data: response(none) }))

    expect(content).toContain('Sin facturas de proyecto registradas')
    expect(content).not.toContain('Hay facturas de proyecto del')
  })

  it('says since when there are project invoices', () => {
    expect(text(panel())).toContain('Hay facturas de proyecto del 2 ene 2024 al 2 dic 2026')
    expect(coverageNote('2025-01-02')).toBe('Sin datos de facturas de proyecto antes de 2 ene 2025')
    expect(coverageNote(null)).toBe('Sin facturas de proyecto registradas')
  })
})

describe('PRJ-001C costs (SEC-003D): without access to the costs of every brand the profit and the margin are "—"', () => {
  it('shows "—" in the three tabs and in their variations, and says why; the invoicing stays', () => {
    const hidden = (mode: 'monthly' | 'ytd' | 'annual') =>
      renderToStaticMarkup(
        <ProjectsYearComparison
          initialMode={mode}
          data={answer({
            costHidden: true,
            monthly: slots({ current: windowOf(2026, 500_000, { grossProfit: null, grossMargin: null }) }),
          })}
        />,
      )

    for (const mode of ['monthly', 'ytd', 'annual'] as const) {
      const html = hidden(mode)

      for (const key of ['grossProfit', 'margin']) {
        const row = new RegExp(`data-project-year-row="${key}".*?</tr>`, 's').exec(html)?.[0] ?? ''
        const cells = [...row.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map((match) => text(match[1]!).trim())

        expect(cells.slice(1), `${mode} ${key}`).toEqual(['—', '—', '—', '—', '—'])
      }

      expect(text(html), mode).toContain('$500,000')
    }

    expect(text(panel({ data: response(answer({ costHidden: true })) }))).toContain('no tienes acceso a los costos de todas las marcas')
    expect(text(panel())).not.toContain('no tienes acceso a los costos')
  })
})

describe('PRJ-001C business day 10: the variations of an open month wait, as in Marcas', () => {
  const waiting = answer({
    declineEvaluation: { evaluable: false, minWorkingDays: 10, elapsed: 3, total: 22 },
    monthly: slots({
      variations: {
        vsPreviousYear: { revenue: noVariation, grossProfit: noVariation, grossMarginPoints: null, projects: noVariation, clients: noVariation, sharePoints: null },
        vsTwoYearsBack: { revenue: noVariation, grossProfit: noVariation, grossMarginPoints: null, projects: noVariation, clients: noVariation, sharePoints: null },
      },
    }),
  })

  it('the equivalent month says "Se compara a partir del día hábil 10" and its variations are "—"', () => {
    const html = panel({ data: response(waiting) })
    const row = /data-project-year-row="revenue".*?<\/tr>/s.exec(html)?.[0] ?? ''
    const cells = [...row.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map((match) => text(match[1]!).trim())

    expect(text(html)).toContain('Se compara a partir del día hábil 10')
    expect(cells.slice(1)).toEqual(['$500,000', '$400,000', '$300,000', '—', '—'])
  })

  it('once it can be compared there is no note', () => {
    expect(text(panel())).not.toContain('Se compara a partir del día hábil')
  })

  it('the note is only of the equivalent month, not of the year to date', () => {
    const html = renderToStaticMarkup(<ProjectsYearComparison initialMode="ytd" data={waiting} />)

    expect(text(html)).not.toContain('Se compara a partir del día hábil')
  })
})

describe('PRJ-001C Mis marcas opens by itself; Todas is collapsed until the user asks', () => {
  it('Todas: a button "Ver comparativo", no table and no call', () => {
    const html = panel({ view: 'all', collapsed: true })

    expect(html).toContain('data-project-year-collapsed="all"')
    expect(html).toContain('data-project-year-expand="true"')
    expect(text(html)).toContain('Ver comparativo')
    expect(html).not.toContain('data-project-year-row=')
    expect(yearRequestKey('all', false, request())).toBeNull()
  })

  it('Todas while it computes says so and does not show old numbers', () => {
    const html = panel({ view: 'all', status: 'loading', data: response(answer()) })

    expect(html).toContain('data-project-year-loading="true"')
    expect(text(html)).toContain('Calculando comparativo de todas las marcas…')
    expect(html).not.toContain('data-project-year-row=')
  })

  it('Mis marcas calls at once, Todas after the click; the key follows the view, the month and the filters', () => {
    const base = request()

    expect(yearRequestKey('mine', false, base)).toBe('project-year|mine|2026-12|||||')
    expect(yearRequestKey('all', true, base)).toBe('project-year|all|2026-12|||||')
    expect(yearRequestKey('mine', false, request({ month: '2026-11' }))).not.toBe(yearRequestKey('mine', false, base))

    for (const patch of [{ brand: 'ZKTECO' }, { pm: 'RH100 ANA PM' }, { bd: 'RH200 BETO BD' }, { executive: 'RH300 CARLA' }, { branch: 'CDMX' }]) {
      expect(yearRequestKey('mine', false, request(patch))).not.toBe(yearRequestKey('mine', false, base))
    }
  })

  it('the stage, the search, the order and the page do NOT reload it (they do not apply to invoices)', () => {
    const base = request()

    for (const patch of [{ stage: '05' }, { q: 'torre' }, { sort: 'name' as const }, { dir: 'asc' as const }, { offset: 50 }]) {
      expect(yearRequestKey('mine', false, request(patch))).toBe(yearRequestKey('mine', false, base))
    }
  })

  it('an error and an answer without data are told', () => {
    expect(text(panel({ status: 'error', data: null, error: new Error('Falló') }))).toContain('Falló')
    expect(text(panel({ data: response(null, { reason: 'no-sales-data' }) }))).toContain('Todavía no hay ventas cargadas')
  })
})

describe('PRJ-001C the call: the scope and the filters of the screen, nothing that does not apply to invoices', () => {
  it('goes to /api/projects/year-over-year with the view, month, brand, PM, BD, executive and branch', () => {
    const path = yearPath(request({
      view: 'all',
      brand: 'ZKTECO',
      pm: 'RH100 ANA PM',
      bd: '__none__',
      executive: 'RH300 CARLA',
      branch: 'CDMX',
    }))
    const query = new URL(path, 'http://x').searchParams

    expect(path.startsWith('/api/projects/year-over-year?')).toBe(true)
    expect(Object.fromEntries(query)).toEqual({
      view: 'all',
      month: '2026-12',
      brand: 'ZKTECO',
      pm: 'RH100 ANA PM',
      bd: '__none__',
      executive: 'RH300 CARLA',
      branch: 'CDMX',
    })
  })

  it('never sends the stage, the search, the order nor the page; Mis marcas sends no view (the server default)', () => {
    const path = yearPath(request({ stage: '05', q: 'torre', sort: 'name', dir: 'asc', offset: 50 }))

    expect(path).toBe('/api/projects/year-over-year?month=2026-12')
  })

  it('reads the answer of the server; a failure is a message', async () => {
    authenticatedFetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => response(answer()) })

    const loaded = await loadProjectsYearOverYear(request())

    expect(loaded.yearOverYear?.currentYear).toBe(2026)
    expect(authenticatedFetch.mock.calls[0]![0]).toBe('/api/projects/year-over-year?month=2026-12')

    authenticatedFetch.mockResolvedValueOnce({ ok: false, status: 403, json: async () => ({ error: 'Marca fuera del alcance del usuario' }) })

    await expect(loadProjectsYearOverYear(request())).rejects.toThrow('Marca fuera del alcance del usuario')
  })

  it('the share in points reads "+0.4 pp" and an unknown one "—"', () => {
    expect(sharePointsText(0.44)).toBe('+0.4 pp')
    expect(sharePointsText(-1.26)).toBe('-1.3 pp')
    expect(sharePointsText(null)).toBe('—')
  })
})
