// CU-001B: the customer ficha (/customers/:id) from the answer of GET /api/customers/:id, in the order of
// the approved sketch: 1 header, 2 indicators, 3 24-month trend, 4 monthly history (6 visible and
// "Ver 24 meses"), 5 brand mix with the PM, 6 products, 7 signals. Presentational: the page loads the
// data; the tests render it with sample answers.

import {
  useState,
} from 'react'

import {
  Link,
} from 'react-router-dom'

import {
  declineNote,
} from '../../../shared/calendar/calendarText'

import {
  MyDayBlock,
} from '../../my-day/components/MyDayBlock'

import {
  EMPTY_VALUE,
  capitalizeFirst,
  formatInteger,
  formatPeriod,
} from '../../my-day/format/myDayFormat'

import type {
  CreateActionBody,
  CreateActionResult,
} from '../../brand-insights/api/insightsTypes'

import {
  describeDates,
} from '../../brands/format/brandsFormat'

import type {
  CustomerFichaResponse,
  CustomersView,
} from '../api/customersTypes'

import {
  COST_HIDDEN_FICHA_NOTE,
} from '../format/customersFormat'

import {
  CustomerBrandMixTable,
  CustomerFichaKpiGrid,
  CustomerHistoryTable,
  CustomerLeftProductsTable,
  CustomerTopProductsTable,
  CustomerTrend,
} from './CustomerFichaParts'

import {
  CustomerStatusChip,
  ExcludedTag,
} from './CustomersDirectoryParts'

import {
  CustomerSignalsList,
} from './CustomerSignals'

export interface CustomerFichaViewProps {
  data: CustomerFichaResponse
  view: CustomersView
  canViewAll: boolean
  canWrite: boolean
  onViewChange: (view: CustomersView) => void
  onBrandChange: (brand: string) => void
  onPeriodChange: (period: string) => void
  // Injectable for the tests: the POST of "Crear acción".
  create?: (body: CreateActionBody) => Promise<CreateActionResult>
}

/** The month still open at the cutoff (its bar is lighter), or null for a closed month. */
const openPeriodOf = (data: CustomerFichaResponse): string | null =>
  data.declineEvaluation && data.declineEvaluation.elapsed < data.declineEvaluation.total ? data.period : null

export function CustomerFichaView({
  data,
  view,
  canViewAll,
  canWrite,
  onViewChange,
  onBrandChange,
  onPeriodChange,
  create,
}: CustomerFichaViewProps) {
  const [expanded, setExpanded] = useState(false)
  const { header } = data
  const comparison = data.comparison
  const subtitle = comparison
    ? `Periodo ${describeDates(comparison.currentFrom, comparison.currentTo)} contra ${describeDates(comparison.previousFrom, comparison.previousTo)}`
    : undefined

  return (
    <main className="min-h-screen bg-slate-50" data-customer-ficha={header.customerId}>
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-5 py-6 sm:px-8 lg:px-10">
        {/* 1. Header */}
        <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <Link to="/customers" className="text-xs font-medium text-blue-700 hover:underline">
              Volver a Clientes
            </Link>
            <p className="mt-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#F58220]">
              Ficha de cliente
            </p>
            <h1 className="mt-1 break-words text-2xl font-semibold tracking-tight text-slate-950">
              {header.customerName}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
              <span data-customer-code="true">{header.customerId}</span>
              <CustomerStatusChip status={header.status} />
              {header.excluded ? <ExcludedTag /> : null}
            </p>
            <p data-customer-owners="true" className="mt-1 text-sm text-slate-600">
              KAM: <strong className="font-semibold text-slate-900">{header.kam ?? EMPTY_VALUE}</strong>
              {' · '}
              Representante: <strong className="font-semibold text-slate-900">{header.salesRep ?? EMPTY_VALUE}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            {canViewAll ? (
              <div role="group" aria-label="Clientes" className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
                {([['mine', 'Mis clientes'], ['all', 'Todos']] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={view === value}
                    onClick={() => onViewChange(value)}
                    className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                      view === value ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}

            <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
              Marca
              <select
                value={data.brand ?? ''}
                data-customer-brand-select="true"
                onChange={(event) => onBrandChange(event.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 shadow-sm"
              >
                {header.brandOptions.map((option) => (
                  <option key={option.id || 'all'} value={option.id}>{option.label}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
              Periodo de venta
              <select
                value={data.period ?? ''}
                data-customer-period-select="true"
                disabled={data.periods.length === 0}
                onChange={(event) => onPeriodChange(event.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 shadow-sm disabled:opacity-50"
              >
                {data.periods.map((value) => (
                  <option key={value} value={value}>{capitalizeFirst(formatPeriod(value))}</option>
                ))}
              </select>
            </label>
          </div>
        </header>

        {subtitle ? (
          <p data-customer-window="true" className="-mt-3 text-sm text-slate-600">{subtitle}</p>
        ) : null}

        {declineNote(data.declineEvaluation) ? (
          <p className="-mt-3 text-xs text-slate-500">{declineNote(data.declineEvaluation)}</p>
        ) : null}

        {/* 2. Indicators */}
        <CustomerFichaKpiGrid kpis={data.kpis} evaluation={data.declineEvaluation} />

        {/* 3. 24-month trend */}
        <MyDayBlock
          title="Tendencia de 24 meses"
          subtitle={data.brand ? `Marca ${header.brandOptions.find((option) => option.id === data.brand)?.label ?? data.brand}` : 'Todas las marcas de la vista'}
          status="ready"
        >
          <CustomerTrend series={data.series} openPeriod={openPeriodOf(data)} />
        </MyDayBlock>

        {/* 4. Monthly history */}
        <MyDayBlock
          title="Historial mensual"
          subtitle={expanded ? `${formatInteger(data.series.length)} meses` : `Últimos ${formatInteger(data.visibleMonths)} meses`}
          warnings={[data.costHidden ? COST_HIDDEN_FICHA_NOTE : null]}
          status="ready"
          footer={data.series.length > data.visibleMonths ? (
            <button
              type="button"
              data-history-toggle="true"
              onClick={() => setExpanded((current) => !current)}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              {expanded ? 'Ver menos' : `Ver ${formatInteger(data.series.length)} meses`}
            </button>
          ) : null}
        >
          <CustomerHistoryTable series={data.series} visible={data.visibleMonths} expanded={expanded} />
        </MyDayBlock>

        {/* 5. Brand mix */}
        <MyDayBlock
          title="Mezcla por marca"
          subtitle="Venta de los 12 meses cerrados contra los 12 previos"
          note="Todas las marcas de la vista. El PM es el responsable activo de la marca: sin PM se muestra —."
          status={data.brandMix.length === 0 ? 'empty' : 'ready'}
          emptyMessage="El cliente no tiene ventas en las marcas de la vista."
        >
          <CustomerBrandMixTable rows={data.brandMix} />
        </MyDayBlock>

        {/* 6. Products */}
        <div className="grid gap-6 xl:grid-cols-2">
          <MyDayBlock
            title="Productos que más compra"
            subtitle="Top de los últimos 12 meses cerrados"
            status={data.products.top.length === 0 ? 'empty' : 'ready'}
            emptyMessage="Sin productos comprados en los últimos 12 meses."
          >
            <CustomerTopProductsTable rows={data.products.top} />
          </MyDayBlock>

          <MyDayBlock
            title="Dejó de comprar"
            subtitle="Productos del mes base sin compra en los 2 meses completos siguientes"
            status={data.products.left.length === 0 ? 'empty' : 'ready'}
            emptyMessage="No se detectaron productos que haya dejado de comprar."
          >
            <CustomerLeftProductsTable rows={data.products.left} />
          </MyDayBlock>
        </div>

        {/* 7. Signals */}
        <MyDayBlock
          title="Señales"
          subtitle="Impacto en venta, con la acción para el PM de la marca"
          status={data.signals.length === 0 ? 'empty' : 'ready'}
          emptyMessage={header.excluded
            ? 'Una cuenta excluida no genera señales.'
            : 'No hay señales para este cliente en el periodo.'}
        >
          <CustomerSignalsList signals={data.signals} canWrite={canWrite} create={create} />
        </MyDayBlock>
      </div>
    </main>
  )
}
