// MB-002: Pronóstico, the month close of the PM. It reads only /api/forecast:
// the route is outside DataHydrationGate, so no /api/data/* dataset is
// downloaded. One call returns the four blocks: a) the close with its
// composition and scenarios, b) the brands, c) the projects and d) the quality
// line.

import {
  useState,
} from 'react'

import {
  CalendarDays,
  Download,
  ShieldAlert,
} from 'lucide-react'

import {
  CalendarNotes,
} from '../../../shared/calendar/CalendarNotes'

import {
  calendarNotes,
} from '../../../shared/calendar/calendarText'

import {
  MyDayBlock,
} from '../../my-day/components/MyDayBlock'

import {
  buildPeriodOptions,
  formatDate,
  formatPeriod,
} from '../../my-day/format/myDayFormat'

import {
  useMyDayBlock,
} from '../../my-day/hooks/useMyDayBlock'

import {
  useAuth,
} from '../../auth/useAuth'

import {
  usePortfolioView,
} from '../../../shared/portfolioView/usePortfolioView'

import {
  loadForecast,
} from '../api/forecastApi'

import type {
  ForecastResponse,
  ForecastView,
} from '../api/forecastTypes'

import {
  FORECAST_TITLE,
  forecastReasonMessage,
  viewTitle,
} from '../format/forecastFormat'

import {
  projectsHref,
} from '../../projects/format/projectsFormat'

import {
  ForecastBrandsTable,
} from '../components/ForecastBrandsTable'

import {
  ForecastClosePanel,
} from '../components/ForecastClosePanel'

import {
  ForecastProjectsBlock,
} from '../components/ForecastProjectsBlock'

import {
  ForecastQualityLine,
} from '../components/ForecastQualityLine'

const VIEW_OPTIONS: Array<{ value: ForecastView, label: string }> = [
  { value: 'mine', label: 'Mis marcas' },
  { value: 'all', label: 'Todas' },
]

interface ForecastHeaderProps {
  dataCutoff: string | null
  canViewAll: boolean
  view: ForecastView
  onViewChange: (view: ForecastView) => void
  period: string | null
  onPeriodChange: (period: string) => void
  exportDisabled: boolean
  exporting: boolean
  onExport: () => void
}

export function ForecastHeader({
  dataCutoff,
  canViewAll,
  view,
  onViewChange,
  period,
  onPeriodChange,
  exportDisabled,
  exporting,
  onExport,
}: ForecastHeaderProps) {
  const periodOptions = buildPeriodOptions(dataCutoff)
  const selectedPeriod = period ?? periodOptions[0]?.value ?? ''

  return (
    <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#F58220]">
          Cierre del mes
        </p>

        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">
          {FORECAST_TITLE}
        </h1>

        <p
          data-forecast-cutoff="true"
          className="mt-1 inline-flex items-center gap-1.5 text-sm text-slate-600"
        >
          <CalendarDays aria-hidden="true" className="text-blue-600" size={15} />
          Datos al corte: <strong className="font-semibold text-slate-900">{formatDate(dataCutoff)}</strong>
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        {canViewAll ? (
          <div
            role="group"
            aria-label="Marcas"
            data-forecast-view-toggle="true"
            className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm"
          >
            {VIEW_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={view === option.value}
                onClick={() => onViewChange(option.value)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  view === option.value
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : null}

        <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
          Periodo de venta
          <select
            value={selectedPeriod}
            disabled={periodOptions.length === 0}
            onChange={(event) => onPeriodChange(event.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 shadow-sm disabled:opacity-50"
          >
            {periodOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          data-forecast-export="true"
          disabled={exportDisabled || exporting}
          onClick={onExport}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download aria-hidden="true" size={15} />
          {exporting ? 'Exportando…' : 'Exportar'}
        </button>
      </div>
    </header>
  )
}

function periodLine(data: ForecastResponse | null): string | null {
  if (!data?.period) {
    return null
  }

  const status = data.periodStatus === 'open'
    ? 'mes abierto'
    : data.periodStatus === 'closed' ? 'mes cerrado' : null
  const days = data.periodStatus === 'open' && data.workingDays
    ? `${data.workingDays.elapsed} de ${data.workingDays.total} días hábiles`
    : null

  return [formatPeriod(data.period), status, days].filter(Boolean).join(' · ')
}

/** The four blocks of a loaded response. Presentational: testable without a server. */
export function ForecastContent({
  data,
  view,
}: {
  data: ForecastResponse
  view: ForecastView
}) {
  const reason = forecastReasonMessage(data.reason)

  if (!data.portfolio) {
    return (
      <MyDayBlock
        title={viewTitle(view)}
        status="empty"
        emptyMessage={reason ?? 'Sin marcas con venta o cuota en el periodo.'}
      />
    )
  }

  return (
    <>
      <CalendarNotes notes={calendarNotes(data.calendarMissingYears, data.workingDays)} />

      <ForecastClosePanel
        title={`Cierre del mes · ${viewTitle(view)}`}
        subtitle={periodLine(data) ?? undefined}
        close={data.portfolio}
        periodStatus={data.periodStatus}
        workingDays={data.workingDays}
        scope="portfolio"
        stageProbabilities={data.rules?.stageProbabilities}
      />

      <ForecastBrandsTable
        brands={data.brands}
        period={data.period}
        subtitle={`${data.brands.length} ${data.brands.length === 1 ? 'marca' : 'marcas'}`}
        outOfStockReason={data.outOfStock?.reason}
      />

      {data.projects ? (
        <ForecastProjectsBlock
          projects={data.projects}
          showBrand
          stageProbabilities={data.rules?.stageProbabilities}
          projectsHref={projectsHref({ month: data.period, view })}
        />
      ) : null}

      <ForecastQualityLine quality={data.quality} />
    </>
  )
}

function NotAvailable({ message }: { message: string }) {
  return (
    <div
      data-forecast-error="true"
      className="mx-auto flex max-w-xl flex-col items-center gap-3 py-16 text-center"
    >
      <ShieldAlert aria-hidden="true" className="text-amber-500" size={40} />

      <h1 className="text-xl font-semibold text-slate-900">
        Pronóstico no disponible
      </h1>

      <p className="text-sm text-slate-600">
        {message}
      </p>
    </div>
  )
}

export function ForecastPage() {
  const { user } = useAuth()
  const hasCommercialScope = user.scope === 'all' || user.scope === 'assigned'
  const canViewAll = user.scope === 'all'
  // EX-001-HOTFIX2: the same first view and the same shared choice as Mi día and Marcas.
  const [view, setView] = usePortfolioView(canViewAll)
  const [period, setPeriod] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const block = useMyDayBlock<ForecastResponse>(
    hasCommercialScope ? `forecast|${view}|${period ?? ''}` : null,
    (signal) => loadForecast({ view, period }, signal),
  )

  if (!hasCommercialScope) {
    return (
      <NotAvailable message="El pronóstico no está disponible para tu tipo de acceso." />
    )
  }

  const exportFile = async () => {
    if (!block.data) {
      return
    }

    setExporting(true)
    setExportError(null)

    try {
      const { downloadForecast } = await import('../export/exportForecast')

      await downloadForecast(block.data)
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'No se pudo exportar el archivo.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div data-forecast-page="true" className="flex flex-col gap-6">
      <ForecastHeader
        dataCutoff={block.data?.dataCutoff ?? null}
        canViewAll={canViewAll}
        view={view}
        onViewChange={setView}
        period={period}
        onPeriodChange={setPeriod}
        exportDisabled={!block.data?.portfolio}
        exporting={exporting}
        onExport={exportFile}
      />

      {exportError ? (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-700">
          {exportError}
        </p>
      ) : null}

      {block.status === 'error' ? (
        <MyDayBlock
          title={viewTitle(view)}
          status="error"
          errorMessage={block.error?.message}
          onRetry={block.reload}
        />
      ) : null}

      {block.status === 'loading' && !block.data ? (
        <MyDayBlock title={viewTitle(view)} status="loading" />
      ) : null}

      {block.data && block.status !== 'error' ? (
        <ForecastContent data={block.data} view={view} />
      ) : null}
    </div>
  )
}
