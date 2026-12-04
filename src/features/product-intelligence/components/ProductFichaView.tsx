// PR-001B: the product ficha (/products/:itemKey) from the answer of GET /api/products/:itemKey, in the order of the approved sketch:
// 1 header (status, state, catalog, PM, substitute and Superseded By), 2 indicators, 3 24-month trend, 4 monthly history (6 visible and
// "Ver 24 meses"), 5 stock by branch with the warehouse of the projects apart and the purchase orders to receive, 6 main customers with
// their real sale and the ones that left, 7 signals. Presentational: the page loads the data; the tests render it with sample answers.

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
  formatDate,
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
  ProductFichaResponse,
  ProductsView,
} from '../api/productsTypes'

import {
  COST_HIDDEN_FICHA_NOTE,
  concentrationLine,
  EXCLUDED_NOTE,
  HISTORY_VISIBLE_MONTHS,
  NO_INVENTORY_NOTE,
} from '../format/productsFormat'

import {
  ProductHistoryTable,
  ProductInventoryTable,
  ProductFichaKpiGrid,
  ProductLostCustomersTable,
  ProductPurchaseOrdersTable,
  ProductReferenceLine,
  ProductTopCustomersTable,
  ProductTrend,
} from './ProductFichaParts'

import {
  ProductStateChip,
  ProductStatusChip,
} from './ProductsDirectoryParts'

import {
  ProductSignalsList,
} from './ProductSignals'

export interface ProductFichaViewProps {
  data: ProductFichaResponse
  view: ProductsView
  canViewAll: boolean
  canWrite: boolean
  onViewChange: (view: ProductsView) => void
  onPeriodChange: (period: string) => void
  // Injectable for the tests: the POST of "Crear acción".
  create?: (body: CreateActionBody) => Promise<CreateActionResult>
}

/** The month still open at the cutoff (its bar is lighter), or null for a closed month. */
const openPeriodOf = (data: ProductFichaResponse): string | null =>
  data.declineEvaluation && data.declineEvaluation.elapsed < data.declineEvaluation.total ? data.period : null

export function ProductFichaView({
  data,
  view,
  canViewAll,
  canWrite,
  onViewChange,
  onPeriodChange,
  create,
}: ProductFichaViewProps) {
  const [expanded, setExpanded] = useState(false)
  const { header } = data
  const comparison = data.comparison
  const subtitle = comparison
    ? `Periodo ${describeDates(comparison.currentFrom, comparison.currentTo)} contra ${describeDates(comparison.previousFrom, comparison.previousTo)}`
    : undefined
  const model = header.model && header.model.toUpperCase() !== header.itemCode.toUpperCase() ? header.model : null

  return (
    <main className="min-h-screen bg-slate-50" data-product-ficha={header.itemKey}>
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-5 py-6 sm:px-8 lg:px-10">
        {/* 1. Header */}
        <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <Link to="/products" className="text-xs font-medium text-blue-700 hover:underline">
              Volver a Productos
            </Link>
            <p className="mt-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#F58220]">
              Ficha de producto
            </p>
            <h1 className="mt-1 break-words text-2xl font-semibold tracking-tight text-slate-950" data-product-code="true">
              {header.itemCode}
            </h1>
            {model || header.description ? (
              <p className="mt-1 text-sm text-slate-600">
                {[model, header.description].filter(Boolean).join(' · ')}
              </p>
            ) : null}
            <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600">
              <ProductStatusChip status={header.commercialStatus} />
              {header.commercialStatusLabel ? <span className="text-xs text-slate-500">{header.commercialStatusLabel}</span> : null}
              <ProductStateChip state={header.state} />
              <span data-product-catalog="true" className="text-xs text-slate-500">
                Catálogo: <strong className="font-semibold text-slate-800">{header.catalogStatus ?? EMPTY_VALUE}</strong>
              </span>
            </p>
            <p data-product-owners="true" className="mt-1 text-sm text-slate-600">
              Marca: <strong className="font-semibold text-slate-900">{header.brandLabel ?? EMPTY_VALUE}</strong>
              {' · '}
              PM: <strong className="font-semibold text-slate-900">{header.pm.label}</strong>
              {' · '}
              Última venta: <strong className="font-semibold text-slate-900">{formatDate(header.lastSaleDate)}</strong>
            </p>
            {!header.inMaster ? (
              <p data-product-not-in-master="true" className="mt-1 text-xs text-amber-700">
                No está en el maestro de productos: no tiene estatus A–E y la marca es la de sus líneas de venta.
              </p>
            ) : null}
            <div className="mt-2 flex flex-col gap-0.5">
              <ProductReferenceLine label="Sustituto directo" reference={header.directSubstitute} period={data.period} />
              <ProductReferenceLine label="Superseded By" reference={header.supersededBy} period={data.period} />
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            {canViewAll ? (
              <div role="group" aria-label="Productos" className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
                {([['mine', 'Mis marcas'], ['all', 'Todas']] as const).map(([value, label]) => (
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
              Periodo de venta
              <select
                value={data.period ?? ''}
                data-product-period-select="true"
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
          <p data-product-window="true" className="-mt-3 text-sm text-slate-600">{subtitle}</p>
        ) : null}

        {declineNote(data.declineEvaluation) ? (
          <p className="-mt-3 text-xs text-slate-500">{declineNote(data.declineEvaluation)}</p>
        ) : null}

        {/* 2. Indicators */}
        <ProductFichaKpiGrid kpis={data.kpis} evaluation={data.declineEvaluation} />

        {/* 3. 24-month trend */}
        <MyDayBlock title="Tendencia de 24 meses" subtitle="Venta del producto en las marcas de la vista" status="ready">
          <ProductTrend series={data.series} openPeriod={openPeriodOf(data)} />
        </MyDayBlock>

        {/* 4. Monthly history */}
        <MyDayBlock
          title="Historial mensual"
          subtitle={expanded ? `${formatInteger(data.series.length)} meses` : `Últimos ${formatInteger(HISTORY_VISIBLE_MONTHS)} meses`}
          warnings={[data.costHidden ? COST_HIDDEN_FICHA_NOTE : null]}
          status="ready"
          footer={data.series.length > HISTORY_VISIBLE_MONTHS ? (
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
          <ProductHistoryTable series={data.series} visible={HISTORY_VISIBLE_MONTHS} expanded={expanded} />
        </MyDayBlock>

        {/* 5. Stock by branch and purchase orders */}
        <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <MyDayBlock
            title="Inventario por sucursal"
            subtitle={data.inventory ? 'Última carga de inventario' : undefined}
            note="El almacén de proyectos se muestra aparte: el disponible y la cobertura comerciales no lo cuentan."
            status={data.inventory && data.inventory.branches.length > 0 ? 'ready' : 'empty'}
            emptyMessage={NO_INVENTORY_NOTE}
          >
            {data.inventory ? <ProductInventoryTable inventory={data.inventory} /> : null}
          </MyDayBlock>

          <MyDayBlock
            title="Órdenes de compra por recibir"
            subtitle={data.inventory ? `${formatInteger(data.inventory.purchaseOrders.length)} órdenes` : undefined}
            status={data.inventory && data.inventory.purchaseOrders.length > 0 ? 'ready' : 'empty'}
            emptyMessage="No hay órdenes de compra pendientes para este producto."
          >
            {data.inventory ? <ProductPurchaseOrdersTable orders={data.inventory.purchaseOrders} /> : null}
          </MyDayBlock>
        </div>

        {/* 6. Customers */}
        <div className="grid gap-6 xl:grid-cols-2">
          <MyDayBlock
            title="Principales clientes"
            subtitle={`Venta real de los 12 meses cerrados (${formatPeriod(data.customers.from)} a ${formatPeriod(data.customers.to)})`}
            note={`${concentrationLine(data.customers)} ${EXCLUDED_NOTE}`}
            status={data.customers.top.length === 0 ? 'empty' : 'ready'}
            emptyMessage="Sin clientes con compras de este producto en los últimos 12 meses cerrados."
          >
            <ProductTopCustomersTable customers={data.customers} />
          </MyDayBlock>

          <MyDayBlock
            title="Dejaron de comprarlo"
            subtitle={data.customers.lost.count > 0 ? `${formatInteger(data.customers.lost.count)} clientes` : undefined}
            note={`Compraban el producto en el mes base y no en los 2 meses completos siguientes, con una venta base de al menos $${formatInteger(data.customers.lost.minimum)}; sin fabricantes ni cuentas genéricas.`}
            status={data.customers.lost.rows.length === 0 ? 'empty' : 'ready'}
            emptyMessage="No se detectaron clientes que hayan dejado de comprarlo."
          >
            <ProductLostCustomersTable lost={data.customers.lost} />
          </MyDayBlock>
        </div>

        {/* 7. Signals */}
        <MyDayBlock
          title="Señales"
          subtitle="Impacto en venta, con la acción para el PM de la marca"
          status={data.signals.length === 0 ? 'empty' : 'ready'}
          emptyMessage="No hay señales para este producto en el periodo."
        >
          <ProductSignalsList signals={data.signals} canWrite={canWrite} create={create} />
        </MyDayBlock>
      </div>
    </main>
  )
}
