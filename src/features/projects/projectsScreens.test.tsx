// PRJ-001B: the project analysis screen (Análisis > Proyectos) rendered with sample answers of the server (static
// markup, no network): the header, Mis marcas / Todas, the billing month, the filters of the URL, the 5 indicators,
// the concentration with its red alert, the pipeline, the table (marcas facturadas, notices, % facturado "—",
// weighted), the order, the pager, the Excel and the page without a ficha yet.

import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { AuthProvider } from '../auth/AuthContext'
import type { AuthenticatedUser } from '../auth/authTypes'
import type {
  ProjectRow,
  ProjectsResponse,
} from './api/projectsTypes'
import { ProjectsView, type ProjectsViewProps } from './components/ProjectsView'
import { ProjectsPage } from './pages/ProjectsPage'
import { DEFAULT_URL_STATE, type ProjectsUrlState } from './format/projectsFormat'

const render = (element: ReactElement, entry = '/projects') =>
  renderToStaticMarkup(<MemoryRouter initialEntries={[entry]}>{element}</MemoryRouter>)

const text = (html: string) =>
  html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ')

const NOOP = () => undefined

const row = (overrides: Partial<ProjectRow> = {}): ProjectRow => ({
  projectId: 'PROY1',
  internalId: '100',
  name: 'Torre Norte',
  customerName: 'Cliente Norte',
  primaryBrand: { key: 'UNVUNIVIEW', label: 'UNV (UNIVIEW)' },
  billedBrands: [{ key: 'UNVUNIVIEW', label: 'UNV (UNIVIEW)' }, { key: 'ZKTECO', label: 'ZKTECO' }],
  entry: 'primary',
  contributes: true,
  statusCode: '06',
  statusLabel: '06 Surtido parcialmente',
  stage: 'mature',
  pm: 'RH100 ANA PM',
  bd: 'RH200 BETO BD',
  executive: 'RH300 CARLA EJEC',
  branch: 'CDMX',
  estimatedBillingDate: '2026-12-15',
  estimatedCloseDate: '2026-11-30',
  currency: 'USD',
  amountToClose: 1000,
  exchangeRate: 20,
  amountToCloseMxn: 20_000,
  invoicedAmount: 1000,
  billedPercentage: 0.5,
  lowBilled: false,
  closingProbability: 1,
  stageProbability: 0.8,
  contribution: 'included',
  netMxn: 20_000,
  weightedMxn: 16_000,
  entersClose: true,
  billedMonthMxn: 5_000,
  overdue: false,
  history: { snapshots: 2, firstBillingDate: '2026-12-01', movedDays: 14, movedDate: false, dateChanges: 1, amountChanges: 0 },
  concentrationShare: null,
  concentrationAlert: false,
  ...overrides,
})

const response = (overrides: Partial<ProjectsResponse> = {}): ProjectsResponse => ({
  ok: true,
  view: 'mine',
  brandScope: 'assigned',
  dataCutoff: '2026-12-03',
  rulesVersion: 'proyectos-v1',
  rules: { lowBilledRatio: 0.1, movedDateDays: 60, concentrationShare: 0.3, noValue: '__none__' },
  notes: {
    alive: 'Proyectos vivos: etapas 01 a 06 de la última carga del archivo de proyectos, sin repetidos.',
    billedPercentage: '% facturado = monto facturado ÷ (monto facturado + monto por cerrar), ambos del reporte (USD).',
    brand: 'El monto por cerrar y el ponderado cuentan en la marca principal del proyecto.',
  },
  brand: null,
  month: '2026-12',
  window: { periodStatus: 'open', workingDays: { elapsed: 3, total: 22, remaining: 19 } },
  projectsImport: { importId: 20, uploadedAt: '2026-12-01T18:00:00Z', date: '2026-12-01' },
  history: { since: '2026-12-01T18:00:00Z', snapshots: 3997, projects: 3997, hasHistory: true },
  indicators: {
    toClose: {
      all: { count: 79, usd: 2_202_976, mxn: 41_000_000, withoutRate: 0, otherCurrency: 0 },
      mature: { count: 30, usd: 1_500_000, mxn: 28_000_000, withoutRate: 0, otherCurrency: 0, netMxn: 27_000_000, weightedMxn: 28_400_639 },
    },
    overdue: { count: 2, usd: 15_000 },
    lowBilled: { threshold: 0.1, count: 31, usd: 900_000, withoutData: 4 },
    movedDates: { minimumDays: 60, count: 5, hasHistory: true },
    billedMonth: { mxn: 1_558_530, projects: 12 },
  },
  concentration: {
    threshold: 0.3,
    totalWeightedMxn: 28_400_639,
    projects: 30,
    topShare: 0.8,
    alert: true,
    top: [
      { projectId: 'PROY4019', name: 'STREAMAX - MERIVA', brandKey: 'STREAMAXMERIVA', brandLabel: 'STREAMAX - MERIVA', statusCode: '06', weightedMxn: 19_200_000, share: 0.675, alert: true },
      { projectId: 'PROY1', name: 'Torre Norte', brandKey: 'UNVUNIVIEW', brandLabel: 'UNV (UNIVIEW)', statusCode: '06', weightedMxn: 4_000_000, share: 0.14, alert: false },
    ],
  },
  pipeline: [
    { month: '2026-12', stages: { '06': { count: 2, usd: 1_221_896, mxn: 23_000_000 }, '03': { count: 5, usd: 100_000, mxn: 1_900_000 } }, count: 7, usd: 1_321_896, mxn: 24_900_000, weightedMxn: 23_200_000 },
    { month: '2027-01', stages: { '05': { count: 1, usd: 50_000, mxn: 900_000 } }, count: 1, usd: 50_000, mxn: 900_000, weightedMxn: 540_000 },
    { month: null, stages: { '01': { count: 3, usd: 9_000, mxn: 0 } }, count: 3, usd: 9_000, mxn: 0, weightedMxn: 0 },
  ],
  options: {
    months: [{ value: '2026-12', count: 7 }, { value: '2027-01', count: 1 }],
    brands: [{ value: 'UNVUNIVIEW', label: 'UNV (UNIVIEW)', count: 12 }, { value: 'ZKTECO', label: 'ZKTECO', count: 4 }],
    stages: [{ value: '03', label: '03 Potencial', count: 5 }, { value: '06', label: '06 Surtido', count: 25 }],
    pm: [{ value: 'RH100 ANA PM', label: 'RH100 ANA PM', count: 3 }, { value: '__none__', label: 'Sin PM asignado', count: 235 }],
    bd: [{ value: 'RH200 BETO BD', label: 'RH200 BETO BD', count: 20 }],
    executive: [{ value: 'RH300 CARLA EJEC', label: 'RH300 CARLA EJEC', count: 18 }],
    branch: [{ value: 'CDMX', label: 'CDMX', count: 30 }],
  },
  sort: 'weighted',
  dir: 'desc',
  limit: 50,
  offset: 0,
  total: 2,
  hasMore: false,
  rows: [row(), row({ projectId: 'PROY2', name: 'Sin datos', billedPercentage: null, invoicedAmount: null })],
  ...overrides,
})

const props = (overrides: Partial<ProjectsViewProps> = {}): ProjectsViewProps => ({
  data: response(),
  status: 'success',
  error: null,
  onRetry: NOOP,
  state: { ...DEFAULT_URL_STATE, month: '2026-12' },
  searchText: '',
  view: 'mine',
  canViewAll: true,
  onPatch: NOOP,
  onSearchText: NOOP,
  onViewChange: NOOP,
  onClear: NOOP,
  loadExport: async () => ({ ok: true, month: '2026-12', dataCutoff: '2026-12-03', maxRows: 20000, truncated: false, total: 0, columns: [], rows: [] }),
  ...overrides,
})

const view = (overrides: Partial<ProjectsViewProps> = {}) => render(<ProjectsView {...props(overrides)} />)
const rowHtml = (html: string, id: string) => html.split(`data-project-row="${id}"`)[1]?.split('</tr>')[0] ?? ''

describe('PRJ-001B header: data cutoff, the projects load, Mis marcas / Todas and the month', () => {
  it('says the cutoff and the load of projects that is used (number and date)', () => {
    const out = view()

    expect(out).toContain('data-projects-cutoff="true"')
    expect(text(out)).toContain('Datos al corte: 3 dic 2026')
    expect(out).toContain('data-projects-import="true"')
    expect(text(out)).toMatch(/Carga de proyectos: #20 ?, 1 dic 2026/)
    expect(text(out)).toContain('Análisis')
    expect(text(out)).toContain('Proyectos')
  })

  it('without a load of projects it says so', () => {
    const out = view({ data: response({ projectsImport: null }) })

    expect(text(out)).toContain('Sin carga de proyectos')
    expect(text(out)).toContain('No hay una carga de proyectos')
  })

  it('a user with team-wide scope sees Mis marcas / Todas with the current view pressed; the others see nothing', () => {
    const mine = view({ view: 'mine' })
    const all = view({ view: 'all' })
    const pm = view({ canViewAll: false })

    expect(mine).toMatch(/aria-pressed="true"[^>]*>Mis marcas/)
    expect(mine).toMatch(/aria-pressed="false"[^>]*>Todas/)
    expect(all).toMatch(/aria-pressed="true"[^>]*>Todas/)
    expect(pm).not.toContain('aria-label="Marcas"')
    expect(pm).not.toMatch(/>Todas</)
  })

  it('the billing month: "Todos los meses" and the months with projects, the chosen one selected', () => {
    const out = view()

    expect(out).toMatch(/<option value="2026-12" selected/)
    expect(text(out)).toContain('Todos los meses')
    expect(text(out)).toContain('Diciembre de 2026')
    expect(text(out)).toContain('Enero de 2027')
    expect(view({ state: { ...DEFAULT_URL_STATE, month: 'all' }, data: response({ month: 'all' }) })).toMatch(/<option value="all" selected/)
  })

  it('the month of the URL shows even if the server lists no project in it', () => {
    const out = view({ data: response({ month: '2026-11', options: { ...response().options, months: [] } }) })

    expect(out).toMatch(/<option value="2026-11" selected/)
  })
})

describe('PRJ-001B filters: the options come from the server and the values from the URL', () => {
  it('a select for brand, PM, BD, executive, branch and stage, with the options and their counts', () => {
    const out = view()

    for (const name of ['brand', 'pm', 'bd', 'executive', 'branch', 'stage']) {
      expect(out, name).toContain(`data-projects-filter="${name}"`)
    }

    expect(text(out)).toContain('RH100 ANA PM (3)')
    expect(text(out)).toContain('Sin PM asignado (235)')
    expect(text(out)).toContain('UNV (UNIVIEW) (12)')
    expect(text(out)).toContain('03 Potencial (5)')
    expect(text(out)).toContain('Etapas 01–06')
    expect(out).toContain('data-projects-search="true"')
  })

  it('the values of the state are the selected ones, and the search box has its text', () => {
    const state: ProjectsUrlState = { ...DEFAULT_URL_STATE, month: '2026-12', brand: 'ZKTECO', pm: '__none__', bd: 'RH200 BETO BD', stage: '06', q: 'torre' }
    const out = view({ state, searchText: 'torre' })

    expect(out).toMatch(/<option value="ZKTECO" selected/)
    expect(out).toMatch(/<option value="__none__" selected/)
    expect(out).toMatch(/<option value="RH200 BETO BD" selected/)
    expect(out).toMatch(/<option value="06" selected/)
    expect(out).toContain('value="torre"')
  })

  it('"Limpiar filtros" only when a filter is on', () => {
    expect(view()).not.toContain('data-projects-clear')
    expect(view({ state: { ...DEFAULT_URL_STATE, pm: 'RH100 ANA PM' } })).toContain('data-projects-clear="true"')
    // The month and the order are not filters.
    expect(view({ state: { ...DEFAULT_URL_STATE, month: '2027-01', sort: 'billed', dir: 'asc' } })).not.toContain('data-projects-clear')
  })

  const user = (scope: AuthenticatedUser['scope']): AuthenticatedUser => ({
    id: 1, email: 'pm@example.com', name: 'PM', role: scope === 'all' ? 'manager' : 'pm', roleName: 'Rol', scope,
    writeAccess: true, costAccess: true, brandIds: ['UNV'],
  })

  it('the page reads the filters from the URL: a link opens on them (even before the answer arrives)', () => {
    const out = render(
      <AuthProvider user={user('all')}><ProjectsPage /></AuthProvider>,
      '/projects?month=2026-12&brand=ZKTECO&pm=RH100%20ANA%20PM&stage=05&q=torre&sort=billed&dir=asc',
    )

    expect(out).toMatch(/<option value="ZKTECO" selected/)
    expect(out).toMatch(/<option value="RH100 ANA PM" selected/)
    expect(out).toMatch(/<option value="05" selected/)
    expect(out).toContain('value="torre"')
    expect(out).toContain('data-projects-clear="true"')
    // While it loads: the page says so, and the user with team-wide scope has the selector.
    expect(text(out)).toContain('Cargando proyectos')
    expect(out).toContain('aria-label="Marcas"')
  })

  it('the page for a user without team-wide scope has no "Todas"; a link asking for view=all never widens it', () => {
    const out = render(<AuthProvider user={user('assigned')}><ProjectsPage /></AuthProvider>, '/projects?view=all')

    expect(out).not.toContain('aria-label="Marcas"')
  })
})

describe('PRJ-001B the 5 indicators of the sketch', () => {
  const out = view()
  const plain = text(out)

  it('por cerrar del mes (USD and MXN), E5–E6 ponderado, facturado del mes, muy poco facturado and fecha recorrida', () => {
    expect(out).toContain('data-projects-indicators="true"')
    expect(plain).toContain('Por cerrar del mes')
    expect(plain).toContain('USD 2,202,976')
    expect(plain).toContain('$41,000,000 · 79 proyectos')
    expect(plain).toContain('E5–E6 ponderado')
    expect(plain).toContain('$28,400,639')
    expect(plain).toContain('Facturado del mes')
    expect(plain).toContain('$1,558,530')
    expect(plain).toContain('12 proyectos con factura')
    expect(plain).toContain('Muy poco facturado')
    expect(plain).toContain('Menos de 10.0% facturado')
    expect(plain).toContain('4 sin dato en el reporte')
    expect(plain).toContain('Fecha recorrida')
  })

  it('the moved dates carry the note "Historial desde <fecha>"', () => {
    expect(plain).toContain('Historial desde 1 dic 2026')
    expect(plain).toContain('60 días o más después de la primera fecha registrada')
  })

  it('without history the indicator is "—" and says why', () => {
    const none = text(view({ data: response({ history: { since: null, snapshots: 0, projects: 0, hasHistory: false }, indicators: { ...response().indicators, movedDates: { minimumDays: 60, count: 0, hasHistory: false } } }) }))

    expect(none).toContain('Sin historial todavía')
  })

  it('"Todos los meses": there is no month to bill, so the indicator says to choose one', () => {
    const all = text(view({ data: response({ month: 'all', indicators: { ...response().indicators, billedMonth: null } }) }))

    expect(all).toContain('Elige un mes para ver lo facturado')
    expect(all).toContain('Por cerrar todos los meses')
  })

  it('the overdue dates are said under the indicators', () => {
    expect(plain).toContain('2 proyectos con fecha por facturar vencida (USD 15,000)')
    expect(text(view({ data: response({ indicators: { ...response().indicators, overdue: { count: 0, usd: 0 } } }) }))).not.toContain('vencida (')
  })
})

describe('PRJ-001B concentration: the top 5 and the alert from 30 % in red', () => {
  it('shows the alert of the project that weighs the most and marks it red; the others are not', () => {
    const out = view()

    expect(out).toContain('data-concentration-alert="true"')
    expect(text(out)).toContain('Alerta de concentración: PROY4019 pesa 67.5% del ponderado del mes')
    expect(out).toContain('data-concentration-project="PROY4019"')
    expect(out).toMatch(/data-concentration-project="PROY4019"\s+data-concentration-level="alert"/)
    expect(out).toMatch(/data-concentration-project="PROY1"\s+data-concentration-level="normal"/)
    // The bar and the percentage of the alert are red.
    const alertItem = out.split('data-concentration-project="PROY4019"')[1]!.split('</li>')[0]!

    expect(alertItem).toContain('bg-rose-500')
    expect(alertItem).toContain('text-rose-700')
    expect(out.split('data-concentration-project="PROY1"')[1]!.split('</li>')[0]).not.toContain('bg-rose-500')
  })

  it('the note names the threshold the server uses', () => {
    expect(text(view())).toContain('un proyecto con 30 % o más del ponderado del mes')
  })

  it('without an alert there is no banner; without weighted projects it says so', () => {
    const calm = view({ data: response({ concentration: { ...response().concentration, alert: false, top: [{ ...response().concentration.top[1]!, share: 0.2 }] } }) })
    const none = text(view({ data: response({ concentration: { threshold: 0.3, totalWeightedMxn: 0, projects: 0, top: [], topShare: null, alert: false } }) }))

    expect(calm).not.toContain('data-concentration-alert')
    expect(none).toContain('No hay proyectos E5–E6 con ponderado para mostrar.')
  })
})

describe('PRJ-001B pipeline by month and stage', () => {
  it('a row per billing month with the stages, the totals and the weighted; the one of the filter is marked', () => {
    const out = view()

    expect(out).toContain('data-pipeline-row="2026-12"')
    expect(out).toContain('data-pipeline-row="2027-01"')
    expect(out).toContain('data-pipeline-row="none"')
    expect(text(out)).toContain('Sin fecha por facturar')
    expect(out.split('data-pipeline-row="2026-12"')[1]!.split('</tr>')[0]).toContain('aria-current="true"')
    expect(out.split('data-pipeline-row="2027-01"')[1]!.split('</tr>')[0]).not.toContain('aria-current')
    expect(text(out)).toContain('1,221,896')
  })

  it('a click on a month changes the month filter; the one without a date is not a button', () => {
    const out = view()

    expect(out).toContain('data-pipeline-month="2026-12"')
    expect(out).toContain('data-pipeline-month="2027-01"')
    expect(out.match(/data-pipeline-month=/g)).toHaveLength(2)
  })
})

describe('PRJ-001B the table', () => {
  const out = view({
    data: response({
      rows: [
        row({ concentrationShare: 0.675, concentrationAlert: true }),
        row({ projectId: 'LOW', name: 'Casi sin facturar', billedPercentage: 0.04, lowBilled: true, overdue: true, history: { snapshots: 3, firstBillingDate: '2026-09-01', movedDays: 105, movedDate: true, dateChanges: 2, amountChanges: 1 } }),
        row({ projectId: 'EARLY', statusCode: '03', statusLabel: '03 Potencial', stage: 'potential', weightedMxn: 0, netMxn: 0, entersClose: false, contribution: null, billedPercentage: null, estimatedBillingDate: null }),
        row({ projectId: 'VIA', entry: 'billed', contributes: false, primaryBrand: { key: 'ZKTECO', label: 'ZKTECO' }, entersClose: false, weightedMxn: 0 }),
        row({ projectId: 'NORATE', exchangeRate: null, amountToCloseMxn: null, contribution: 'missing-rate', entersClose: false, weightedMxn: 0 }),
      ],
      total: 5,
    }),
  })

  it('the columns of the sketch plus "Marcas facturadas"', () => {
    for (const header of ['Proyecto', 'Marca principal', 'Marcas facturadas', 'Etapa', 'Fecha por facturar', 'Por cerrar', '% facturado', 'Ponderado', 'Facturado del mes', 'Responsables', 'Historial']) {
      expect(text(out), header).toContain(header)
    }
  })

  it('USD and MXN of the amount, the weighted and the billed of the month', () => {
    const first = text(rowHtml(out, 'PROY1'))

    expect(first).toContain('USD 1,000')
    expect(first).toContain('$20,000')
    expect(first).toContain('$16,000')
    expect(first).toContain('$5,000')
    expect(first).toContain('50.0%')
  })

  it('the brands billed on the items are listed', () => {
    expect(text(rowHtml(out, 'PROY1'))).toContain('UNV (UNIVIEW), ZKTECO')
    expect(rowHtml(out, 'PROY1')).toContain('data-project-billed-brands="true"')
  })

  it('% facturado is "—" without the figures of the report (never 0 %)', () => {
    const missing = rowHtml(view({ data: response() }), 'PROY2')

    expect(text(missing)).not.toContain('0.0%')
    expect(missing).toMatch(/data-project-billed="ok"[^>]*>\s*—/)
  })

  it('"muy poco facturado" is red and says so', () => {
    const low = rowHtml(out, 'LOW')

    expect(low).toContain('data-project-billed="low"')
    expect(text(low)).toContain('4.0%')
    expect(text(low)).toContain('Muy poco facturado')
    expect(low).toContain('text-rose-700')
  })

  it('the notices of the date: vencida, recorrida (with the days), and the stage that does not enter the close', () => {
    const low = rowHtml(out, 'LOW')
    const early = rowHtml(out, 'EARLY')

    expect(low).toContain('data-row-notice="overdue"')
    expect(text(low)).toContain('Fecha vencida')
    expect(low).toContain('data-row-notice="moved"')
    expect(text(low)).toContain('Fecha recorrida +105 días')
    expect(text(low)).toContain('2 cambios de fecha · 1 cambio de monto')
    expect(early).toContain('data-row-notice="not-in-close"')
    expect(text(early)).toContain('No entra al cierre (etapa 03)')
    expect(early).toContain('data-row-notice="no-date"')
    // A project of stage 06 of the open month does enter.
    expect(rowHtml(out, 'PROY1')).toContain('data-row-notice="in-close"')
  })

  it('a project without the rate of the month says so; the weighted of one that does not count is "—"', () => {
    const noRate = rowHtml(out, 'NORATE')

    expect(text(noRate)).toContain('Sin tipo de cambio')
    expect(text(noRate)).toContain('No entra al cierre: ')
    expect(text(rowHtml(out, 'EARLY'))).not.toContain('$0')
  })

  it('a project that enters by a billed brand says so and carries no weighted amount', () => {
    const via = rowHtml(out, 'VIA')

    expect(via).toContain('data-project-entry="billed"')
    expect(text(via)).toContain('Entra por una marca facturada')
    expect(text(via)).toContain('ZKTECO')
    expect(text(via)).not.toContain('$16,000')
  })

  it('the share of the month and the alert of the concentrated project', () => {
    const first = rowHtml(out, 'PROY1')

    expect(text(first)).toContain('67.5% del mes')
    expect(first).toContain('data-row-notice="concentration"')
    expect(first).toContain('font-semibold text-rose-700')
  })

  it('the responsible people are the text of the file ("RH### NOMBRE"), "—" when empty', () => {
    const first = text(rowHtml(out, 'PROY1'))

    expect(first).toContain('PM: RH100 ANA PM')
    expect(first).toContain('BD: RH200 BETO BD')
    expect(first).toContain('Ejecutivo: RH300 CARLA EJEC')
    expect(first).toContain('Sucursal: CDMX')
    expect(text(rowHtml(view({ data: response({ rows: [row({ pm: null })] }) }), 'PROY1'))).toContain('PM: —')
  })

  it('the row has no ficha yet (PRJ-002): no link to a project, only a tooltip', () => {
    const first = rowHtml(out, 'PROY1')

    expect(first).not.toContain('<a ')
    expect(first).toContain('title="La ficha del proyecto llegará con PRJ-002"')
    expect(out).not.toMatch(/href="\/projects\/[^"]+"/)
  })

  it('the table note explains what is alive, the % facturado and the brand', () => {
    expect(text(out)).toContain('Proyectos vivos: etapas 01 a 06 de la última carga')
    expect(text(out)).toContain('% facturado = monto facturado ÷ (monto facturado + monto por cerrar)')
  })
})

describe('PRJ-001B order, pager and Excel', () => {
  it('the order of the URL is the selected one; the options are the ones the server sorts', () => {
    const out = view({ state: { ...DEFAULT_URL_STATE, month: '2026-12', sort: 'billed', dir: 'asc' } })

    expect(out).toMatch(/<option value="billed" selected/)

    for (const label of ['Ponderado (mayor primero)', 'Monto por cerrar (mayor primero)', 'Fecha por facturar (más próxima primero)', '% facturado (menor primero)', 'Fecha más recorrida', 'Nombre']) {
      expect(text(out)).toContain(label)
    }
  })

  it('pages of 50: the range, Anterior / Siguiente as the server says; no pager without more pages', () => {
    const first = view({ data: response({ total: 130, hasMore: true }) })
    const last = view({ data: response({ total: 130, hasMore: false, offset: 100 }), state: { ...DEFAULT_URL_STATE, month: '2026-12', offset: 100 } })

    expect(text(first)).toContain('1–50 de 130')
    expect(first).toMatch(/disabled=""[^>]*>Anterior/)
    expect(first).not.toMatch(/disabled=""[^>]*>Siguiente/)
    expect(text(last)).toContain('101–130 de 130')
    expect(last).toMatch(/disabled=""[^>]*>Siguiente/)
    expect(text(view())).not.toContain('Siguiente')
  })

  it('"Descargar Excel" is the one of the brand lists, for the projects; without rows there is none', () => {
    const out = view()

    expect(out).toContain('data-list-export="proyectos"')
    expect(text(out)).toContain('Descargar Excel')
    expect(view({ data: response({ rows: [], total: 0 }) })).not.toContain('data-list-export')
    expect(text(view({ data: response({ rows: [], total: 0 }) }))).toContain('No hay proyectos vivos con los filtros elegidos.')
  })
})

describe('PRJ-001B loading and errors', () => {
  it('while it loads for the first time: "Cargando proyectos…" and no blocks', () => {
    const out = view({ data: null, status: 'loading' })

    expect(text(out)).toContain('Cargando proyectos')
    expect(out).not.toContain('data-projects-indicators')
  })

  it('a failed call says why (a brand outside the view, for example) and offers to retry', () => {
    const out = view({ data: null, status: 'error', error: new Error('Marca fuera del alcance del usuario') })

    expect(text(out)).toContain('Marca fuera del alcance del usuario')
    expect(text(out)).toContain('Reintentar')
  })

  it('the previous answer stays while a new one loads (no flash)', () => {
    expect(view({ status: 'loading' })).toContain('data-projects-indicators="true"')
  })
})
