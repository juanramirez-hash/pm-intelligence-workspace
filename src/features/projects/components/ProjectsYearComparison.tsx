// PRJ-001C: "Año contra año de la facturación de proyectos" (Análisis > Proyectos). It is the comparison of the portfolio of
// Marcas (Mes equivalente / Acumulado YTD / Cierre anual, the same calendar of business days and the same columns:
// año · año −1 · año −2 · vs año −1 · vs año −2) applied to the PROJECT INVOICES, with the scope and the filters of the
// screen. Only what was realized: the pipeline has no history, so there is no projection.
//
// A missing value is "—", never 0: a year the project invoices on record do not cover says "Sin datos de facturas de
// proyecto antes de <fecha>", the gross profit and the margin are "—" without cost access (SEC-003D) and the variation of
// an open month waits for business day 10 (the same rule as Marcas). The server decides all of it; this file only says it.
//
// Mis marcas: open at once. Todas: collapsed with "Ver comparativo" (the call is made only when the user clicks) because
// the whole portfolio is the slow case, as in Marcas. Its own call, loading and error: a failure does not touch the table.

import {
  useState,
} from 'react'

import {
  loadProjectsYearOverYear,
} from '../api/projectsApi'

import type {
  ProjectYearOverYear,
  ProjectYearSlots,
  ProjectYearVariationSet,
  ProjectYearWindow,
  ProjectsRequest,
  ProjectsView as ViewId,
  ProjectsYearResponse,
} from '../api/projectsTypes'

import {
  YEAR_COST_HIDDEN_NOTE,
  YEAR_LOADING_ALL,
  YEAR_PANEL_TITLE,
  coverageNote,
  sharePointsText,
  yearRequestKey,
} from '../format/projectsFormat'

import {
  describeDates,
  marginPointsText,
  variationText,
} from '../../brands/format/brandsFormat'

import {
  CalendarNotes,
} from '../../../shared/calendar/CalendarNotes'

import {
  missingCalendarNote,
  variationNote,
} from '../../../shared/calendar/calendarText'

import {
  EMPTY_VALUE,
  formatDate,
  formatInteger,
  formatMoney,
  formatPercent,
} from '../../my-day/format/myDayFormat'

import {
  MyDayBlock,
  MyDayTable,
  TD,
  TD_NUMBER,
  TH,
  type MyDayBlockStatus,
} from '../../my-day/components/MyDayBlock'

import {
  useMyDayBlock,
} from '../../my-day/hooks/useMyDayBlock'

type YearMode = 'monthly' | 'ytd' | 'annual'

const YEAR_MODES: Array<{ id: YearMode, label: string }> = [
  { id: 'monthly', label: 'Mes equivalente' },
  { id: 'ytd', label: 'Acumulado YTD' },
  { id: 'annual', label: 'Cierre anual' },
]

const PANEL_NOTE =
  'Solo lo realizado: facturas de los documentos de proyecto (la misma regla que "Facturado del mes"). Proyectos y clientes son distintos en el periodo, no una suma. El pipeline no tiene historial, por eso no hay proyección.'

const ANNUAL_NOTE =
  'El año en curso es lo facturado al corte; no se compara contra un año completo, por eso no hay variación.'

type RowKey = 'revenue' | 'share' | 'grossProfit' | 'margin' | 'projects' | 'clients'

interface Row {
  label: string
  key: RowKey
  value: (window: ProjectYearWindow, hidden: boolean) => string
  variation: (set: ProjectYearVariationSet, hidden: boolean) => string
}

const ROWS: Row[] = [
  {
    label: 'Facturación de proyectos',
    key: 'revenue',
    value: (window) => formatMoney(window.revenue),
    variation: (set) => variationText(set.revenue),
  },
  {
    label: '% de la venta total del periodo',
    key: 'share',
    value: (window) => formatPercent(window.share),
    variation: (set) => sharePointsText(set.sharePoints),
  },
  {
    label: 'Utilidad bruta',
    key: 'grossProfit',
    value: (window, hidden) => (hidden ? EMPTY_VALUE : formatMoney(window.grossProfit)),
    variation: (set, hidden) => (hidden ? EMPTY_VALUE : variationText(set.grossProfit)),
  },
  {
    label: 'Margen',
    key: 'margin',
    value: (window, hidden) => (hidden ? EMPTY_VALUE : formatPercent(window.grossMargin)),
    variation: (set, hidden) => (hidden ? EMPTY_VALUE : marginPointsText(set.grossMarginPoints)),
  },
  {
    label: 'Proyectos facturados',
    key: 'projects',
    value: (window) => formatInteger(window.projects),
    variation: (set) => variationText(set.projects),
  },
  {
    label: 'Clientes con factura de proyecto',
    key: 'clients',
    value: (window) => formatInteger(window.clients),
    variation: (set) => variationText(set.clients),
  },
]

function WindowHead({
  label,
  window,
  incomplete,
  coverageFrom,
}: {
  label: string
  window: ProjectYearWindow | null
  incomplete: boolean
  coverageFrom: string | null
}) {
  return (
    <th className={`${TH} text-right`}>
      {label}
      <div className="font-normal normal-case text-slate-400">
        {window
          ? describeDates(window.dateFrom, window.dateTo, window.workingDays)
          : incomplete
            ? <span data-project-year-incomplete="true">{coverageNote(coverageFrom)}</span>
            : EMPTY_VALUE}
      </div>
    </th>
  )
}

function SlotsTable({
  slots,
  year,
  hidden,
  coverageFrom,
  currentLabel,
}: {
  slots: ProjectYearSlots
  year: number
  hidden: boolean
  coverageFrom: string | null
  currentLabel: string
}) {
  const { current, previousYear, twoYearsBack, incomplete, variations } = slots
  // The current year is incomplete only when there is no project invoice on record at all.
  const currentMissing = current === null
  const cell = (window: ProjectYearWindow | null, row: Row) => (window ? row.value(window, hidden) : EMPTY_VALUE)
  const change = (set: ProjectYearVariationSet | null, row: Row) => (set ? row.variation(set, hidden) : EMPTY_VALUE)

  return (
    <MyDayTable minWidth="min-w-[920px]">
      <thead>
        <tr>
          <th className={TH}>Concepto</th>
          <WindowHead label={currentLabel} window={current} incomplete={currentMissing} coverageFrom={coverageFrom} />
          <WindowHead label={String(year - 1)} window={previousYear} incomplete={incomplete.previousYear} coverageFrom={coverageFrom} />
          <WindowHead label={String(year - 2)} window={twoYearsBack} incomplete={incomplete.twoYearsBack} coverageFrom={coverageFrom} />
          <th className={`${TH} text-right`}>vs {year - 1}</th>
          <th className={`${TH} text-right`}>vs {year - 2}</th>
        </tr>
      </thead>
      <tbody>
        {ROWS.map((row) => (
          <tr key={row.key} data-project-year-row={row.key}>
            <td className={`${TD} font-medium text-slate-900`}>{row.label}</td>
            <td className={TD_NUMBER}>{cell(current, row)}</td>
            <td className={TD_NUMBER}>{cell(previousYear, row)}</td>
            <td className={TD_NUMBER}>{cell(twoYearsBack, row)}</td>
            <td className={TD_NUMBER}>{change(variations.vsPreviousYear, row)}</td>
            <td className={TD_NUMBER}>{change(variations.vsTwoYearsBack, row)}</td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}

/** The three tabs for an available answer (static markup in the tests: the tab is the initial state). */
export function ProjectsYearComparison({
  data,
  initialMode = 'monthly',
}: {
  data: ProjectYearOverYear | null | undefined
  initialMode?: YearMode
}) {
  const [mode, setMode] = useState<YearMode>(initialMode)

  if (!data || !data.available) {
    return (
      <p data-project-year-unavailable="true" className="py-4 text-center text-sm text-slate-500">
        {data?.description ?? 'No hay información para comparar contra años anteriores.'}
      </p>
    )
  }

  const slots = data[mode]
  const year = data.currentYear
  const notes = [
    missingCalendarNote(data.calendarMissingYears),
    mode === 'monthly' ? variationNote(data.declineEvaluation) : null,
    mode === 'annual' ? ANNUAL_NOTE : null,
  ].filter((note): note is string => note !== null)

  return (
    <div>
      <CalendarNotes className="mb-3" notes={notes} />

      <div role="tablist" aria-label="Comparativo año contra año de proyectos" className="mb-3 inline-flex rounded-xl border border-slate-200 bg-white p-1">
        {YEAR_MODES.map((option) => (
          <button
            key={option.id}
            type="button"
            role="tab"
            aria-selected={mode === option.id}
            data-project-year-mode={option.id}
            onClick={() => setMode(option.id)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
              mode === option.id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      {slots ? (
        <SlotsTable
          slots={slots}
          year={year}
          hidden={data.costHidden}
          coverageFrom={data.coverage.from}
          currentLabel={mode === 'annual' ? `${year} (al corte)` : String(year)}
        />
      ) : null}

      {data.coverage.from ? (
        <p data-project-year-coverage="true" className="mt-3 text-xs text-slate-500">
          Hay facturas de proyecto del {formatDate(data.coverage.from)} al {formatDate(data.coverage.to)}.
        </p>
      ) : null}
    </div>
  )
}

interface PanelViewProps {
  view: ViewId
  // Todas starts collapsed: nothing is requested until the user opens it.
  collapsed?: boolean
  onExpand?: () => void
  status: 'loading' | 'success' | 'error'
  data: ProjectsYearResponse | null
  error: Error | null
  onRetry: () => void
  initialMode?: YearMode
}

const SUBTITLE: Record<ViewId, string> = {
  mine: 'Mis marcas',
  all: 'Todas las marcas',
}

/** Presentational part (static markup in the tests). */
export function ProjectsYearPanelView({
  view,
  collapsed = false,
  onExpand,
  status,
  data,
  error,
  onRetry,
  initialMode,
}: PanelViewProps) {
  if (collapsed) {
    return (
      <MyDayBlock title={YEAR_PANEL_TITLE} subtitle={SUBTITLE[view]} note={PANEL_NOTE} status="ready">
        <div data-project-year-collapsed={view} className="flex flex-col items-start gap-2">
          <p className="text-sm text-slate-600">
            Calcular la facturación de proyectos de todas las marcas tarda unos segundos, por eso no se carga sola.
          </p>
          <button
            type="button"
            data-project-year-expand="true"
            onClick={onExpand}
            className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Ver comparativo
          </button>
        </div>
      </MyDayBlock>
    )
  }

  // Todas: while it computes (also when a filter changes) say so, and do not show the previous numbers as current.
  const calculating = view === 'all' && status === 'loading'
  const blockStatus: MyDayBlockStatus = calculating
    ? 'ready'
    : status === 'success'
      ? (data?.yearOverYear ? 'ready' : 'empty')
      : status

  return (
    <MyDayBlock
      title={YEAR_PANEL_TITLE}
      subtitle={SUBTITLE[view]}
      note={PANEL_NOTE}
      warnings={[!calculating && data?.yearOverYear?.costHidden ? YEAR_COST_HIDDEN_NOTE : null]}
      status={blockStatus}
      errorMessage={error?.message}
      onRetry={onRetry}
      emptyMessage={data?.reason === 'no-sales-data' ? 'Todavía no hay ventas cargadas para comparar.' : 'No hay información para comparar.'}
    >
      {calculating ? (
        <p data-project-year-loading="true" className="py-6 text-center text-sm text-slate-500">
          {YEAR_LOADING_ALL}
        </p>
      ) : (
        <div data-project-year={view}>
          <ProjectsYearComparison data={data?.yearOverYear} initialMode={initialMode} />
        </div>
      )}
    </MyDayBlock>
  )
}

/**
 * The panel of the screen. The page keys it by the view: changing Mis marcas / Todas starts fresh, so Todas is collapsed
 * again and Mis marcas opens by itself. An open panel reloads when the month or a filter changes.
 */
export function ProjectsYearPanel({ view, request }: { view: ViewId, request: ProjectsRequest }) {
  const [expanded, setExpanded] = useState(false)
  const requestKey = yearRequestKey(view, expanded, request)
  const block = useMyDayBlock<ProjectsYearResponse>(
    requestKey,
    (signal) => loadProjectsYearOverYear(request, signal),
  )

  return (
    <ProjectsYearPanelView
      view={view}
      collapsed={requestKey === null}
      onExpand={() => setExpanded(true)}
      status={block.status}
      data={block.data}
      error={block.error}
      onRetry={block.reload}
    />
  )
}
