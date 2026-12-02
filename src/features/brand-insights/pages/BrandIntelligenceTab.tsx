// MB-003: tab Inteligencia of the brand page (/brands/:brandId/inteligencia). It
// reads only /api/brands/:brand/intelligence (plus the header of the frame): the
// route is outside DataHydrationGate, so no /api/data/* dataset is downloaded.
// The four blocks: a) the state of the brand, b) the summary, c) risks and
// opportunities and d) the plan of action; since MB-004, between c and d, the
// customers that drive the sales. The period is the one of the brand
// page.

import {
  BrandErrorState,
} from '../../brands/components/BrandFrame'

import {
  useBrandContext,
} from '../../brands/components/brandContext'

import {
  brandTabPath,
} from '../../brands/format/brandsFormat'

import {
  forecastReasonMessage,
} from '../../forecast/format/forecastFormat'

import {
  MyDayBlock,
} from '../../my-day/components/MyDayBlock'

import {
  useMyDayBlock,
} from '../../my-day/hooks/useMyDayBlock'

import {
  CalendarNotes,
} from '../../../shared/calendar/CalendarNotes'

import {
  calendarNotes,
} from '../../../shared/calendar/calendarText'

import {
  loadBrandCustomers,
} from '../../brands/api/brandsApi'

import {
  downloadDriverCustomers,
} from '../../brands/export/exportDriverCustomers'

import {
  loadBrandIntelligence,
} from '../api/insightsApi'

import type {
  BrandIntelligenceResponse,
  CreateActionBody,
  CreateActionResult,
  InsightSignal,
} from '../api/insightsTypes'

import {
  AFTER_CUTOFF_NOTE,
} from '../format/insightsFormat'

import {
  ActionPlanBlock,
} from '../components/ActionPlanBlock'

import {
  DriversBlock,
} from '../components/DriversBlock'

import {
  HealthStateBlock,
} from '../components/HealthStateBlock'

import {
  SignalsTable,
} from '../components/SignalsTable'

import {
  SummaryBlock,
} from '../components/SummaryBlock'

interface IntelligenceContentProps {
  data: BrandIntelligenceResponse
  linkTo: (link: InsightSignal['link']) => string
  // Injectable for the tests.
  create?: (body: CreateActionBody) => Promise<CreateActionResult>
  // MB-004: "Descargar Excel" of the customers that drive the sales.
  downloadDrivers?: () => Promise<{ fileName: string, rows: number }>
}

/** The four blocks of a loaded response. Presentational: testable without a server. */
export function IntelligenceContent({ data, linkTo, create, downloadDrivers }: IntelligenceContentProps) {
  if (data.reason || !data.month) {
    return (
      <MyDayBlock
        title="Inteligencia"
        status="empty"
        emptyMessage={forecastReasonMessage(data.reason) ?? 'No hay ventas importadas para mostrar esta marca.'}
      />
    )
  }

  // A month after the data cutoff: only the message.
  if (data.month.state === 'after-cutoff') {
    return (
      <MyDayBlock
        title="Inteligencia"
        status="empty"
        emptyMessage={data.month.text || AFTER_CUTOFF_NOTE}
      />
    )
  }

  return (
    <div data-brand-intelligence="true" className="flex flex-col gap-6">
      <CalendarNotes notes={calendarNotes(data.calendarMissingYears, data.workingDays)} />

      <HealthStateBlock health={data.health} month={data.month} costHidden={data.costHidden} />

      <SummaryBlock summary={data.summary} />

      <SignalsTable signals={data.signals ?? []} linkTo={linkTo} declineEvaluation={data.declineEvaluation} />

      <DriversBlock drivers={data.drivers} brandKey={data.brandKey} linkTo={linkTo} download={downloadDrivers} />

      <ActionPlanBlock
        plan={data.plan ?? []}
        canCreateActions={data.canCreateActions}
        linkTo={linkTo}
        create={create}
      />
    </div>
  )
}

export function BrandIntelligenceTab() {
  const { routeBrand, period, header } = useBrandContext()
  const block = useMyDayBlock<BrandIntelligenceResponse>(
    `intelligence|${routeBrand}|${period ?? ''}`,
    (signal) => loadBrandIntelligence(routeBrand, period, signal),
  )

  if (block.status === 'error' && block.error) {
    return (
      <BrandErrorState
        error={block.error}
        onRetry={block.reload}
      />
    )
  }

  if (!block.data) {
    return <p className="py-10 text-center text-sm text-slate-400">Cargando…</p>
  }

  return (
    <IntelligenceContent
      data={block.data}
      linkTo={(link) => brandTabPath(routeBrand, header.brandLabel, link.tab, period, link.filter)}
      downloadDrivers={() => downloadDriverCustomers({
        brandKey: block.data?.brandKey ?? routeBrand,
        period,
        products: block.data?.drivers?.products?.rows ?? [],
        loadPage: (offset, limit) => loadBrandCustomers(routeBrand, { period, filter: 'impulsan', limit, offset }),
      })}
    />
  )
}
