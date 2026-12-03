// PRJ-001B: the project analysis screen (Análisis > Proyectos) as a presentational view: the header (data cutoff, the
// projects load used, Mis marcas / Todas and the billing month), the filter bar, the indicators, the concentration,
// the pipeline and the table with its order, the Excel and the pager. The page (ProjectsPage) owns the URL, the view
// and the call; the tests render this view with sample answers.

import type {
  ReactNode,
} from 'react'

import {
  CalendarDays,
  FolderKanban,
} from 'lucide-react'

import {
  ListExportButton,
} from '../../brands/components/ListExportButton'

import {
  MyDayBlock,
  Pager,
  type MyDayBlockStatus,
} from '../../my-day/components/MyDayBlock'

import {
  capitalizeFirst,
  formatDate,
  formatInteger,
  formatPeriod,
} from '../../my-day/format/myDayFormat'

import type {
  ProjectsExportResponse,
  ProjectsOption,
  ProjectsResponse,
  ProjectsView as ViewId,
} from '../api/projectsTypes'

import {
  ALL_MONTHS,
  MONTH_ALL_LABEL,
  PROJECTS_PAGE_SIZE,
  PROJECTS_TITLE,
  SORT_OPTIONS,
  hasActiveFilters,
  sortOptionId,
  type ProjectsUrlState,
} from '../format/projectsFormat'

import {
  downloadProjects,
} from '../export/exportProjects'

import {
  ProjectsConcentrationBlock,
  ProjectsIndicatorsGrid,
  ProjectsPipelineBlock,
  ProjectsTable,
} from './ProjectsParts'

const VIEW_OPTIONS: Array<{ value: ViewId, label: string }> = [
  { value: 'mine', label: 'Mis marcas' },
  { value: 'all', label: 'Todas' },
]

export interface ProjectsViewProps {
  data: ProjectsResponse | null
  status: 'loading' | 'error' | 'success'
  error: Error | null
  onRetry: () => void
  state: ProjectsUrlState
  // What is typed in the search box (it reaches the URL when the user stops typing).
  searchText: string
  view: ViewId
  canViewAll: boolean
  onPatch: (patch: Partial<ProjectsUrlState>) => void
  onSearchText: (text: string) => void
  onViewChange: (view: ViewId) => void
  onClear: () => void
  // The call of the Excel: the same filters as the table.
  loadExport: () => Promise<ProjectsExportResponse>
  // PRJ-001C: the year over year of the project invoicing (its own call, loading and error; the page provides it).
  yearPanel?: ReactNode
}

/** The options of a select, plus the value of the URL when the server no longer lists it (a stale link still shows). */
function withCurrent(options: readonly ProjectsOption[], current: string): ProjectsOption[] {
  return current !== '' && !options.some((option) => option.value === current)
    ? [...options, { value: current, label: current, count: 0 }]
    : [...options]
}

function FilterSelect({
  label,
  name,
  value,
  allLabel,
  options,
  onChange,
}: {
  label: string
  name: string
  value: string
  allLabel: string
  options: readonly ProjectsOption[]
  onChange: (value: string) => void
}) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
      {label}
      <select
        value={value}
        data-projects-filter={name}
        onChange={(event) => onChange(event.target.value)}
        className="max-w-[220px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm"
      >
        <option value="">{allLabel}</option>
        {withCurrent(options, value).map((option) => (
          <option key={option.value} value={option.value}>
            {`${option.label ?? option.value} (${formatInteger(option.count)})`}
          </option>
        ))}
      </select>
    </label>
  )
}

export function ProjectsView({
  data,
  status,
  error,
  onRetry,
  state,
  searchText,
  view,
  canViewAll,
  onPatch,
  onSearchText,
  onViewChange,
  onClear,
  loadExport,
  yearPanel = null,
}: ProjectsViewProps) {
  const options = data?.options
  const month = data?.month ?? state.month
  const blockStatus: MyDayBlockStatus = status === 'error' && !data ? 'error' : data ? 'ready' : 'loading'
  const monthOptions = (() => {
    const values = new Set<string>()

    for (const option of options?.months ?? []) values.add(option.value)

    if (month !== ALL_MONTHS && month) values.add(month)

    return [...values].sort()
  })()
  const tableStatus: MyDayBlockStatus = status === 'error' && !data
    ? 'error'
    : !data ? 'loading' : data.rows.length > 0 ? 'ready' : 'empty'
  const filtersOn = hasActiveFilters(state)

  return (
    <main className="min-h-screen bg-slate-50" data-projects-page="true">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-5 py-6 sm:px-8 lg:px-10">
        <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#F58220]">
              Análisis
            </p>
            <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold tracking-tight text-slate-950">
              <FolderKanban aria-hidden="true" className="text-blue-600" size={24} />
              {PROJECTS_TITLE}
            </h1>

            {data ? (
              <p data-projects-cutoff="true" className="mt-1 inline-flex flex-wrap items-center gap-x-1.5 text-sm text-slate-600">
                <CalendarDays aria-hidden="true" className="text-blue-600" size={15} />
                Datos al corte: <strong className="font-semibold text-slate-900">{formatDate(data.dataCutoff)}</strong>
                <span aria-hidden="true">·</span>
                <span data-projects-import="true">
                  {data.projectsImport
                    ? <>Carga de proyectos: <strong className="font-semibold text-slate-900">#{data.projectsImport.importId}</strong>{data.projectsImport.date ? `, ${formatDate(data.projectsImport.date)}` : ''}</>
                    : 'Sin carga de proyectos'}
                </span>
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-end gap-3">
            {canViewAll ? (
              <div role="group" aria-label="Marcas" className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
                {VIEW_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={view === option.value}
                    onClick={() => onViewChange(option.value)}
                    className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                      view === option.value ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            ) : null}

            <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
              Mes de facturación
              <select
                value={month}
                data-projects-month="true"
                disabled={!data}
                onChange={(event) => onPatch({ month: event.target.value })}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 shadow-sm disabled:opacity-50"
              >
                <option value={ALL_MONTHS}>{MONTH_ALL_LABEL}</option>
                {monthOptions.map((value) => (
                  <option key={value} value={value}>{capitalizeFirst(formatPeriod(value))}</option>
                ))}
              </select>
            </label>
          </div>
        </header>

        {/* Filter bar: the options come from the server; the values live in the URL. */}
        <section aria-label="Filtros de proyectos" data-projects-filters="true" className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <FilterSelect label="Marca" name="brand" value={state.brand} allLabel="Todas las marcas" options={options?.brands ?? []} onChange={(value) => onPatch({ brand: value })} />
          <FilterSelect label="PM" name="pm" value={state.pm} allLabel="Todos los PM" options={options?.pm ?? []} onChange={(value) => onPatch({ pm: value })} />
          <FilterSelect label="BD" name="bd" value={state.bd} allLabel="Todos los BD" options={options?.bd ?? []} onChange={(value) => onPatch({ bd: value })} />
          <FilterSelect label="Ejecutivo comercial" name="executive" value={state.executive} allLabel="Todos los ejecutivos" options={options?.executive ?? []} onChange={(value) => onPatch({ executive: value })} />
          <FilterSelect label="Sucursal" name="branch" value={state.branch} allLabel="Todas las sucursales" options={options?.branch ?? []} onChange={(value) => onPatch({ branch: value })} />
          <FilterSelect label="Etapa" name="stage" value={state.stage} allLabel="Etapas 01–06" options={options?.stages ?? []} onChange={(value) => onPatch({ stage: value })} />

          <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
            Buscar
            <input
              type="search"
              value={searchText}
              data-projects-search="true"
              onChange={(event) => onSearchText(event.target.value)}
              placeholder="Proyecto, nombre o cliente"
              className="w-56 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm"
            />
          </label>

          {filtersOn ? (
            <button
              type="button"
              data-projects-clear="true"
              onClick={onClear}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Limpiar filtros
            </button>
          ) : null}
        </section>

        {status === 'error' && !data ? (
          <MyDayBlock title="Proyectos" status="error" errorMessage={error?.message} onRetry={onRetry} />
        ) : null}

        {data ? (
          <>
            <ProjectsIndicatorsGrid indicators={data.indicators} history={data.history} month={data.month} />

            {yearPanel}

            <div className="grid gap-6 xl:grid-cols-2">
              <ProjectsConcentrationBlock concentration={data.concentration} month={data.month} />
              <ProjectsPipelineBlock
                pipeline={data.pipeline}
                selectedMonth={data.month}
                onSelectMonth={(next) => onPatch({ month: next })}
              />
            </div>

            <MyDayBlock
              title="Proyectos vivos"
              subtitle={`${formatInteger(data.total)} ${data.total === 1 ? 'proyecto' : 'proyectos'}`}
              note={`${data.notes?.alive ?? ''} ${data.notes?.billedPercentage ?? ''} ${data.notes?.brand ?? ''}`.trim()}
              warnings={[data.projectsImport ? null : 'No hay una carga de proyectos: no hay proyectos vivos que mostrar.']}
              status={tableStatus}
              errorMessage={error?.message}
              onRetry={onRetry}
              emptyMessage="No hay proyectos vivos con los filtros elegidos."
              toolbar={(
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
                    Ordenar por
                    <select
                      value={sortOptionId(state.sort, state.dir)}
                      data-projects-sort="true"
                      onChange={(event) => {
                        const option = SORT_OPTIONS.find((item) => item.id === event.target.value)

                        if (option) {
                          onPatch({ sort: option.sort, dir: option.dir })
                        }
                      }}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm"
                    >
                      {SORT_OPTIONS.map((option) => (
                        <option key={option.id} value={option.id}>{option.label}</option>
                      ))}
                    </select>
                  </label>

                  {data.rows.length > 0 ? (
                    <ListExportButton<ProjectsExportResponse>
                      kind="proyectos"
                      load={loadExport}
                      write={downloadProjects}
                    />
                  ) : null}
                </div>
              )}
              footer={data.hasMore || state.offset > 0 ? (
                <Pager
                  offset={state.offset}
                  limit={PROJECTS_PAGE_SIZE}
                  total={data.total}
                  hasMore={data.hasMore}
                  onChange={(offset) => onPatch({ offset })}
                />
              ) : null}
            >
              <ProjectsTable rows={data.rows} />
            </MyDayBlock>
          </>
        ) : null}

        {blockStatus === 'loading' ? (
          <p data-projects-loading="true" className="py-6 text-center text-sm text-slate-400">Cargando proyectos…</p>
        ) : null}
      </div>
    </main>
  )
}
