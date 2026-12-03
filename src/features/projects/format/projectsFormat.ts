// PRJ-001B: texts, links and the URL state of the project analysis screen (Análisis > Proyectos). No business rule
// lives here: the % facturado, the weighted amount, the alerts, the concentration and the scope come from the server
// (server/services/projectRules.js). This file says how they read and how the filters travel in the URL.

import {
  EMPTY_VALUE,
  formatDate,
  formatInteger,
  formatMoney,
  formatPercent,
} from '../../my-day/format/myDayFormat'

import {
  contributionLabel,
} from '../../forecast/format/forecastFormat'

import type {
  ProjectHistory,
  ProjectRow,
  ProjectsDirection,
  ProjectsFilters,
  ProjectsRequest,
  ProjectsSort,
  ProjectsView,
} from '../api/projectsTypes'

export const PROJECTS_PAGE_SIZE = 50
export const PROJECTS_TITLE = 'Proyectos'
export const ALL_MONTHS = 'all'

// -- URL state -----------------------------------------------------------------------------------

export const EMPTY_FILTERS: ProjectsFilters = Object.freeze({
  brand: '',
  pm: '',
  bd: '',
  executive: '',
  branch: '',
  stage: '',
  q: '',
})

/** Everything that lives in the URL: the month, the filters, the order and the page. */
export interface ProjectsUrlState extends ProjectsFilters {
  // YYYY-MM, "all" or empty (the month of the data cutoff, decided by the server).
  month: string
  sort: ProjectsSort
  dir: ProjectsDirection
  offset: number
}

export const DEFAULT_URL_STATE: ProjectsUrlState = Object.freeze({
  ...EMPTY_FILTERS,
  month: '',
  sort: 'weighted' as const,
  dir: 'desc' as const,
  offset: 0,
})

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const STAGES = ['01', '02', '03', '04', '05', '06']
const SORTS: readonly ProjectsSort[] = ['weighted', 'amount', 'billing-date', 'billed', 'moved', 'name']
const MAX_TEXT = 200

const text = (params: URLSearchParams, name: string): string => {
  const value = params.get(name) ?? ''

  return value.length <= MAX_TEXT ? value : ''
}

/** The state of the URL; anything invalid falls back to its default (a pasted link never breaks the screen). */
export function parseProjectsSearch(params: URLSearchParams): ProjectsUrlState {
  const month = params.get('month') ?? ''
  const stage = params.get('stage') ?? ''
  const sort = params.get('sort') as ProjectsSort
  const offset = Number(params.get('offset'))

  return {
    brand: text(params, 'brand'),
    pm: text(params, 'pm'),
    bd: text(params, 'bd'),
    executive: text(params, 'executive'),
    branch: text(params, 'branch'),
    stage: STAGES.includes(stage) ? stage : '',
    q: text(params, 'q'),
    month: month === ALL_MONTHS || MONTH.test(month) ? month : '',
    sort: SORTS.includes(sort) ? sort : DEFAULT_URL_STATE.sort,
    dir: params.get('dir') === 'asc' ? 'asc' : 'desc',
    offset: Number.isSafeInteger(offset) && offset > 0 ? offset : 0,
  }
}

/** The URL of a state: only what is not the default (the view is the shared one, not part of the URL). */
export function projectsSearchParams(state: ProjectsUrlState): URLSearchParams {
  const params = new URLSearchParams()
  const set = (name: string, value: string) => {
    if (value !== '') {
      params.set(name, value)
    }
  }

  set('month', state.month)
  set('brand', state.brand)
  set('pm', state.pm)
  set('bd', state.bd)
  set('executive', state.executive)
  set('branch', state.branch)
  set('stage', state.stage)
  set('q', state.q.trim())

  if (state.sort !== DEFAULT_URL_STATE.sort || state.dir !== DEFAULT_URL_STATE.dir) {
    params.set('sort', state.sort)
    params.set('dir', state.dir)
  }

  if (state.offset > 0) {
    params.set('offset', String(state.offset))
  }

  return params
}

/** The request of the API for a state and a view. */
export function projectsRequest(state: ProjectsUrlState, view: ProjectsView): ProjectsRequest {
  return {
    view,
    month: state.month,
    brand: state.brand,
    pm: state.pm,
    bd: state.bd,
    executive: state.executive,
    branch: state.branch,
    stage: state.stage,
    q: state.q,
    sort: state.sort,
    dir: state.dir,
    limit: PROJECTS_PAGE_SIZE,
    offset: state.offset,
  }
}

/** Any change of a filter, the month or the order starts again on the first page. */
export function patchProjectsState(state: ProjectsUrlState, patch: Partial<ProjectsUrlState>): ProjectsUrlState {
  return { ...state, offset: 0, ...patch }
}

/** True when some filter (not the month, nor the order) is on. */
export const hasActiveFilters = (state: ProjectsFilters): boolean =>
  (Object.keys(EMPTY_FILTERS) as Array<keyof ProjectsFilters>).some((key) => state[key].trim() !== '')

// -- Links from the month close ----------------------------------------------------------------------

/**
 * "Ver proyectos del mes": opens /projects on the month (and the brand) of the screen that links to it. The view
 * travels too: the screen opens on it when the user can see it (it never widens the scope).
 */
export function projectsHref({ month, view, brand }: { month?: string | null, view?: ProjectsView | null, brand?: string | null }): string {
  const params = new URLSearchParams()

  if (month && MONTH.test(month)) {
    params.set('month', month)
  }

  if (brand) {
    params.set('brand', brand)
  }

  if (view) {
    params.set('view', view)
  }

  const query = params.toString()

  return query ? `/projects?${query}` : '/projects'
}

/** The view of the URL ("mine" | "all"), or null. */
export function viewOfSearch(params: URLSearchParams): ProjectsView | null {
  const value = params.get('view')

  return value === 'mine' || value === 'all' ? value : null
}

// -- Money and percentages -------------------------------------------------------------------------------

/** USD of the report, without decimals ("USD 1,221,896"); a missing figure is "—". */
export function formatUsd(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? `USD ${formatInteger(value)}` : EMPTY_VALUE
}

/** The amount in the currency of the project: "USD 1,000", "EUR 500". */
export function projectAmountText(row: Pick<ProjectRow, 'amountToClose' | 'currency'>): string {
  if (typeof row.amountToClose !== 'number') {
    return EMPTY_VALUE
  }

  return `${row.currency ?? 'Sin moneda'} ${formatInteger(row.amountToClose)}`
}

/** % facturado: one decimal, "—" without the figures of the report (never 0 %). */
export const billedPercentageText = (value: number | null | undefined): string =>
  typeof value === 'number' ? formatPercent(value) : EMPTY_VALUE

/** The amount in pesos, "—" without the rate of the month (never $0). */
export const mxnText = (value: number | null | undefined): string => formatMoney(value)

// -- The notices of a row ------------------------------------------------------------------------------------

export interface RowNotice {
  kind: 'overdue' | 'moved' | 'no-date' | 'not-in-close' | 'in-close' | 'billed-brand' | 'concentration'
  text: string
}

/**
 * What a row warns about: the billing date (overdue, moved, none), whether it weighs in the close of the month
 * (a stage before 05, a missing rate, another month), how it entered the selection and the concentration.
 */
export function rowNotices(row: ProjectRow): RowNotice[] {
  const notices: RowNotice[] = []

  if (!row.estimatedBillingDate) {
    notices.push({ kind: 'no-date', text: 'Sin fecha por facturar' })
  } else if (row.overdue) {
    notices.push({ kind: 'overdue', text: 'Fecha vencida' })
  }

  if (row.history.movedDate && typeof row.history.movedDays === 'number') {
    notices.push({ kind: 'moved', text: `Fecha recorrida +${formatInteger(row.history.movedDays)} días` })
  }

  if (row.stage !== 'mature') {
    notices.push({ kind: 'not-in-close', text: `No entra al cierre (etapa ${row.statusCode})` })
  } else if (row.entersClose) {
    notices.push({ kind: 'in-close', text: 'Entra al cierre del mes' })
  } else if (row.contribution && row.contribution !== 'included') {
    notices.push({ kind: 'not-in-close', text: `No entra al cierre: ${contributionLabel(row.contribution as never).toLowerCase()}` })
  } else {
    notices.push({ kind: 'not-in-close', text: 'No es del cierre del mes abierto' })
  }

  if (row.entry === 'billed') {
    notices.push({ kind: 'billed-brand', text: 'Entra por una marca facturada: su pipeline cuenta en la marca principal' })
  }

  if (row.concentrationAlert) {
    notices.push({ kind: 'concentration', text: 'Concentra el ponderado del mes' })
  }

  return notices
}

/** The history of a project: how many times its date and its amount changed; "—" before the first load of the history. */
export function historyText(history: ProjectHistory): string {
  if (history.snapshots === 0) {
    return EMPTY_VALUE
  }

  const changes = [
    history.dateChanges > 0 ? `${history.dateChanges} ${history.dateChanges === 1 ? 'cambio' : 'cambios'} de fecha` : null,
    history.amountChanges > 0 ? `${history.amountChanges} ${history.amountChanges === 1 ? 'cambio' : 'cambios'} de monto` : null,
  ].filter(Boolean)

  return changes.length > 0 ? changes.join(' · ') : 'Sin cambios'
}

// -- Month, notes and reasons -----------------------------------------------------------------------------------

export const MONTH_ALL_LABEL = 'Todos los meses'

/** "Historial desde 1 dic 2026" or the reason there is none yet. */
export function historyNote(history: { since: string | null, hasHistory: boolean } | null | undefined): string {
  return history?.hasHistory && history.since
    ? `Historial desde ${formatDate(history.since)}`
    : 'Sin historial todavía: la fecha recorrida se calcula desde la primera carga después del despliegue'
}

/** The note of "fecha recorrida" with the minimum days. */
export const movedDatesNote = (minimumDays: number): string =>
  `Fecha por facturar actual ${minimumDays} días o más después de la primera fecha registrada`

/** The note of the concentration block, with the threshold the server uses. */
export const concentrationNote = (threshold: number): string =>
  `Alerta de concentración: un proyecto con ${Math.round(threshold * 100)} % o más del ponderado del mes.`

const REASONS: Record<string, string> = {
  'no-brand-assignments': 'No tienes marcas asignadas.',
}

export function projectsReasonMessage(reason: string | null | undefined): string | null {
  return reason ? REASONS[reason] ?? 'Sin datos para mostrar.' : null
}

// -- Order ---------------------------------------------------------------------------------------------------------

export const SORT_OPTIONS: ReadonlyArray<{ id: string, label: string, sort: ProjectsSort, dir: ProjectsDirection }> = [
  { id: 'weighted', label: 'Ponderado (mayor primero)', sort: 'weighted', dir: 'desc' },
  { id: 'amount', label: 'Monto por cerrar (mayor primero)', sort: 'amount', dir: 'desc' },
  { id: 'billing-date', label: 'Fecha por facturar (más próxima primero)', sort: 'billing-date', dir: 'asc' },
  { id: 'billed', label: '% facturado (menor primero)', sort: 'billed', dir: 'asc' },
  { id: 'moved', label: 'Fecha más recorrida', sort: 'moved', dir: 'desc' },
  { id: 'name', label: 'Nombre', sort: 'name', dir: 'asc' },
]

/** The option of the select for the sort and direction of the URL (the first one when it is not one of them). */
export function sortOptionId(sort: ProjectsSort, dir: ProjectsDirection): string {
  return (SORT_OPTIONS.find((option) => option.sort === sort && option.dir === dir) ?? SORT_OPTIONS[0]!).id
}

// -- PRJ-001C: year over year of the project invoicing ---------------------------------------------------

export const YEAR_PANEL_TITLE = 'Año contra año de la facturación de proyectos'
export const YEAR_LOADING_ALL = 'Calculando comparativo de todas las marcas…'
export const YEAR_COST_HIDDEN_NOTE = 'Utilidad bruta y margen no se muestran: no tienes acceso a los costos de todas las marcas de esta selección.'

/**
 * Request key of the year over year; null = do not call. Mis marcas loads at once; Todas only after the user opens it
 * (the panel is collapsed as the one of Marcas is). The key carries what the call depends on: the view, the month and
 * the filters (the stage, the search, the order and the page do not apply to invoices).
 */
export function yearRequestKey(view: ProjectsView, expanded: boolean, state: ProjectsFilters & { month: string }): string | null {
  if (view !== 'mine' && !expanded) {
    return null
  }

  return ['project-year', view, state.month, state.brand, state.pm, state.bd, state.executive, state.branch].join('|')
}

/** "Sin datos de facturas de proyecto antes de 2 de enero de 2025" (never a zero for what is not covered). */
export function coverageNote(from: string | null | undefined): string {
  return from
    ? `Sin datos de facturas de proyecto antes de ${formatDate(from)}`
    : 'Sin facturas de proyecto registradas'
}

/** Percentage points of the share of the total sales: "+0.4 pp". */
export function sharePointsText(points: number | null | undefined): string {
  if (typeof points !== 'number' || !Number.isFinite(points)) {
    return EMPTY_VALUE
  }

  return `${points > 0 ? '+' : ''}${points.toFixed(1)} pp`
}
