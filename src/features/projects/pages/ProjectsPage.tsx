// PRJ-001B: Proyectos (Análisis > Proyectos), served by GET /api/projects. The route has no datasets: it never
// downloads /api/data/* (the whole project file is for the Data Center only). Mis marcas / Todas is the same shared
// view as Mi día, Marcas, Pronóstico and Clientes (usePortfolioView): "Todas" only with team-wide scope; a link may
// open it on a view (?view=) but never widens the scope.
//
// The filters, the billing month, the order and the page live in the URL (?month=&brand=&pm=&bd=&executive=&branch=
// &stage=&q=&sort=&dir=&offset=): the links from the month close and "volver" work. The search reaches the URL when
// the user stops typing.

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'

import {
  useSearchParams,
} from 'react-router-dom'

import {
  ShieldAlert,
} from 'lucide-react'

import {
  useAuth,
} from '../../auth/useAuth'

import {
  usePortfolioView,
} from '../../../shared/portfolioView/usePortfolioView'

import {
  useMyDayBlock,
} from '../../my-day/hooks/useMyDayBlock'

import {
  loadProjects,
  loadProjectsExport,
} from '../api/projectsApi'

import type {
  ProjectsResponse,
} from '../api/projectsTypes'

import {
  ProjectsView,
} from '../components/ProjectsView'

import {
  ProjectsYearPanel,
} from '../components/ProjectsYearComparison'

import {
  DEFAULT_URL_STATE,
  EMPTY_FILTERS,
  parseProjectsSearch,
  patchProjectsState,
  projectsRequest,
  projectsSearchParams,
  viewOfSearch,
  type ProjectsUrlState,
} from '../format/projectsFormat'

export function ProjectsPage() {
  const { user } = useAuth()
  const hasCommercialScope = user.scope === 'all' || user.scope === 'assigned'
  const canViewAll = user.scope === 'all'
  const [params, setParams] = useSearchParams()
  const state = useMemo(() => parseProjectsSearch(params), [params])
  const [view, changeView] = usePortfolioView(canViewAll, viewOfSearch(params))
  const [searchText, setSearchText] = useState(state.q)

  const apply = useCallback((next: ProjectsUrlState) => {
    // One history step per change (the search waits for the user to stop typing): "volver" goes back a filter.
    setParams(projectsSearchParams(next))
  }, [setParams])

  const onPatch = useCallback((patch: Partial<ProjectsUrlState>) => apply(patchProjectsState(state, patch)), [apply, state])

  // The search applies when the user stops typing.
  useEffect(() => {
    if (searchText.trim() === state.q.trim()) {
      return undefined
    }

    const timer = setTimeout(() => apply(patchProjectsState(state, { q: searchText })), 300)

    return () => clearTimeout(timer)
  }, [searchText, state, apply])

  // A new URL (link, "volver") also moves the box.
  useEffect(() => {
    setSearchText(state.q)
  }, [state.q])

  const request = projectsRequest(state, view)
  const block = useMyDayBlock<ProjectsResponse>(
    hasCommercialScope ? `projects|${view}|${projectsSearchParams(state).toString()}` : null,
    (signal) => loadProjects(request, signal),
  )

  if (!hasCommercialScope) {
    return (
      <div data-projects-error="true" className="mx-auto flex max-w-xl flex-col items-center gap-3 py-16 text-center">
        <ShieldAlert aria-hidden="true" className="text-amber-500" size={40} />
        <h1 className="text-xl font-semibold text-slate-900">Proyectos no disponible</h1>
        <p className="text-sm text-slate-600">El análisis de proyectos no está disponible para tu tipo de acceso.</p>
      </div>
    )
  }

  return (
    <ProjectsView
      data={block.data}
      status={block.status}
      error={block.error}
      onRetry={block.reload}
      state={state}
      searchText={searchText}
      view={view}
      canViewAll={canViewAll}
      onPatch={onPatch}
      onSearchText={setSearchText}
      onViewChange={(next) => { changeView(next); apply({ ...state, offset: 0 }) }}
      onClear={() => apply({ ...DEFAULT_URL_STATE, ...EMPTY_FILTERS, month: state.month, sort: state.sort, dir: state.dir })}
      loadExport={() => loadProjectsExport(request)}
      // Keyed by the view: Todas starts collapsed again and Mis marcas opens by itself.
      yearPanel={<ProjectsYearPanel key={view} view={view} request={request} />}
    />
  )
}
