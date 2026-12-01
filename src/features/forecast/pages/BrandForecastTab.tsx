// MB-002: tab Pronóstico of the brand page (/brands/:brandId/pronostico). It
// reads only /api/brands/:brand/forecast: the route is outside
// DataHydrationGate. It shows blocks a) the close of the brand, c) its projects
// and d) the quality line. The period is the one of the brand page.

import {
  BrandErrorState,
} from '../../brands/components/BrandFrame'

import {
  useBrandContext,
} from '../../brands/components/brandContext'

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
  formatPeriod,
} from '../../my-day/format/myDayFormat'

import {
  useMyDayBlock,
} from '../../my-day/hooks/useMyDayBlock'

import {
  loadBrandForecast,
} from '../api/forecastApi'

import type {
  BrandForecastResponse,
} from '../api/forecastTypes'

import {
  forecastReasonMessage,
} from '../format/forecastFormat'

import {
  ForecastClosePanel,
} from '../components/ForecastClosePanel'

import {
  ForecastProjectsBlock,
} from '../components/ForecastProjectsBlock'

import {
  ForecastQualityLine,
} from '../components/ForecastQualityLine'

/** The blocks of a loaded brand response. Presentational: testable without a server. */
export function BrandForecastContent({
  data,
}: {
  data: BrandForecastResponse
}) {
  if (!data.forecast) {
    return (
      <MyDayBlock
        title="Cierre del mes"
        status="empty"
        emptyMessage={forecastReasonMessage(data.reason) ?? 'No hay ventas importadas para mostrar esta marca.'}
      />
    )
  }

  return (
    <div data-brand-forecast="true" className="flex flex-col gap-6">
      <CalendarNotes notes={calendarNotes(data.calendarMissingYears, data.workingDays)} />

      <ForecastClosePanel
        title={`Cierre del mes · ${data.brandLabel}`}
        subtitle={data.period ? formatPeriod(data.period) : undefined}
        close={data.forecast}
        periodStatus={data.periodStatus}
        workingDays={data.workingDays}
        scope="brand"
        stageProbabilities={data.rules?.stageProbabilities}
      />

      {data.projects ? (
        <ForecastProjectsBlock
          projects={data.projects}
          showBrand={false}
          stageProbabilities={data.rules?.stageProbabilities}
        />
      ) : null}

      <ForecastQualityLine quality={data.quality} />
    </div>
  )
}

export function BrandForecastTab() {
  const { routeBrand, period } = useBrandContext()
  const block = useMyDayBlock<BrandForecastResponse>(
    `forecast|${routeBrand}|${period ?? ''}`,
    (signal) => loadBrandForecast(routeBrand, period, signal),
  )

  if (block.status === 'error' && block.error) {
    return <BrandErrorState error={block.error} onRetry={block.reload} />
  }

  if (!block.data) {
    return <p className="py-10 text-center text-sm text-slate-400">Cargando…</p>
  }

  return <BrandForecastContent data={block.data} />
}
