// PR-001B: the blocks of the product ficha (/products/:itemKey), in the order of the approved sketch: indicators, 24-month trend,
// monthly history, stock by branch (the warehouse of the projects apart) with the purchase orders to receive, main customers with their
// REAL sale, customers that left, and signals. They are presentational: every figure comes from GET /api/products/:itemKey
// (server/services/productsService.js). A month without sales is "—" (never $0); the profit and the margin are "—" without cost access
// (SEC-003D); a missing stock is "—", never 0; the variation is "—" before business day 10 of an open month.

import {
  Link,
} from 'react-router-dom'

import {
  Layers,
  PackageSearch,
  TrendingUp,
  Users,
} from 'lucide-react'

import {
  KpiCard,
} from '../../../components/business/kpi'

import type {
  DeclineEvaluation,
} from '../../../shared/calendar/calendarText'

import {
  variationNote,
} from '../../../shared/calendar/calendarText'

import {
  MyDayTable,
  TD,
  TD_NUMBER,
  TH,
} from '../../my-day/components/MyDayBlock'

import {
  EMPTY_VALUE,
  formatDate,
  formatInteger,
  formatMoney,
  formatPercent,
  formatUnits,
} from '../../my-day/format/myDayFormat'

import {
  variationHidden,
} from '../../my-day/format/salesBreakdownText'

import {
  shortMonthLabel,
} from '../../brands/format/brandsFormat'

import type {
  ProductBranchStock,
  ProductFichaCustomers,
  ProductFichaKpis,
  ProductInventoryBlock,
  ProductPurchaseOrder,
  ProductReference,
  ProductSeriesMonth,
  ProductStockTotals,
} from '../api/productsTypes'

import {
  EXCLUDED_LABEL,
  NO_INVENTORY_NOTE,
  coverageText,
  customerHref,
  historyRows,
  percentText,
  productHref,
  shareText,
  stockText,
} from '../format/productsFormat'

const TD_WRAP = TD.replace('whitespace-nowrap', 'whitespace-normal')

// -- Substitutes -------------------------------------------------------------------------

/** "Superseded By" or "Sustituto directo": the article of the master with its commercial stock, and the link to its ficha. */
export function ProductReferenceLine({ label, reference, period }: { label: string, reference: ProductReference | null, period?: string | null }) {
  if (!reference) {
    return null
  }

  return (
    <p data-product-reference={label} className="text-sm text-slate-600">
      {label}:{' '}
      {reference.resolved ? (
        <Link to={productHref(reference.itemKey, { period })} className="font-semibold text-blue-700 hover:underline">
          {reference.reference}
        </Link>
      ) : (
        <strong className="font-semibold text-slate-900">{reference.reference}</strong>
      )}
      {reference.resolved ? (
        <>
          {reference.model ? ` · ${reference.model}` : ''}
          {' · '}
          Disponible: <strong className="font-semibold text-slate-900">{stockText(reference.available)}</strong>
          {typeof reference.projectsOnHand === 'number' && reference.projectsOnHand > 0
            ? ` (+ ${formatInteger(reference.projectsOnHand)} en proyectos)`
            : ''}
        </>
      ) : (
        <span className="text-slate-500"> · no está en el maestro de productos</span>
      )}
    </p>
  )
}

// -- Indicators --------------------------------------------------------------------------

export function ProductFichaKpiGrid({
  kpis,
  evaluation,
}: {
  kpis: ProductFichaKpis
  evaluation?: DeclineEvaluation
}) {
  const periodVariation = variationHidden(evaluation)
    ? EMPTY_VALUE
    : percentText(kpis.period.variationPercentage)
  const availability = kpis.availability
  const concentration = kpis.customers.concentration

  return (
    <section aria-label="Indicadores del producto" data-product-kpis="true" className="flex flex-col gap-2">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon={TrendingUp}
          tone="blue"
          title="Periodo contra equivalente"
          value={formatMoney(kpis.period.revenue)}
          subtitle={`Variación ${periodVariation} · equivalente ${formatMoney(kpis.period.previousRevenue)}`}
        />

        <KpiCard
          icon={Layers}
          tone="violet"
          title="12 meses contra 12 previos"
          value={formatMoney(kpis.year.revenue)}
          subtitle={`Variación ${percentText(kpis.year.variationPercentage)} · previos ${formatMoney(kpis.year.previousRevenue)}`}
        />

        <KpiCard
          icon={PackageSearch}
          tone="emerald"
          title="Disponible · cobertura"
          value={`${stockText(availability.available)} · ${coverageText(availability.coverageDays)}`}
          subtitle={availability.available === null
            ? NO_INVENTORY_NOTE
            : `${typeof availability.projectsOnHand === 'number' && availability.projectsOnHand > 0 ? `${formatInteger(availability.projectsOnHand)} en proyectos (aparte) · ` : ''}Por recibir ${stockText(availability.pendingReceiptUnits)}${availability.nextArrival ? ` · llega el ${formatDate(availability.nextArrival)}` : ''}`}
        />

        <KpiCard
          icon={Users}
          tone="amber"
          title="Clientes del periodo · 12 meses"
          value={`${formatInteger(kpis.customers.period)} · ${formatInteger(kpis.customers.year)}`}
          subtitle={concentration.topCustomer
            ? `El principal pesa ${shareText(concentration.topCustomer.sharePercent)} de la venta de 12 meses${concentration.alert ? ' (concentración)' : ''}`
            : 'Sin cliente principal en los 12 meses'}
        />
      </div>

      {variationNote(evaluation) ? (
        <p data-product-variation-note="true" className="text-xs text-slate-500">
          {variationNote(evaluation)}
        </p>
      ) : null}
    </section>
  )
}

// -- 24-month trend ----------------------------------------------------------------------

/** The 24 months, oldest first, as bars; a month without sales is "—" and has no bar. */
export function ProductTrend({
  series,
  openPeriod,
}: {
  series: readonly ProductSeriesMonth[]
  // The period that is still open at the cutoff (a lighter bar), or null.
  openPeriod?: string | null
}) {
  if (series.length === 0) {
    return <p className="py-4 text-center text-sm text-slate-500">Sin serie para mostrar.</p>
  }

  const peak = Math.max(1, ...series.map((month) => month.revenue ?? 0))

  return (
    <ol data-product-trend="true" className="flex flex-col gap-1">
      {series.map((month) => (
        <li
          key={month.period}
          data-trend-month={month.period}
          className="grid grid-cols-[52px_minmax(0,1fr)_96px] items-center gap-2 text-xs"
        >
          <span className="text-slate-500">{shortMonthLabel(month.period)}</span>

          <div className="relative h-4 rounded bg-slate-100">
            {month.revenue !== null && month.revenue > 0 ? (
              <div
                className={`h-full rounded ${month.period === openPeriod ? 'bg-blue-300' : 'bg-blue-600'}`}
                style={{ width: `${Math.max(0, Math.min(month.revenue / peak, 1)) * 100}%` }}
              />
            ) : null}
          </div>

          <span className="text-right tabular-nums text-slate-800">
            {month.hasSales ? formatMoney(month.revenue) : EMPTY_VALUE}
          </span>
        </li>
      ))}
      <li className="mt-1 text-[11px] text-slate-400">
        La barra es la venta del mes (clara = mes abierto al corte). Un mes sin ventas se muestra "—".
      </li>
    </ol>
  )
}

// -- Monthly history ---------------------------------------------------------------------

export function ProductHistoryTable({
  series,
  visible,
  expanded,
}: {
  series: readonly ProductSeriesMonth[]
  visible: number
  expanded: boolean
}) {
  const rows = historyRows(series, visible, expanded)

  return (
    <MyDayTable minWidth="min-w-[700px]">
      <thead>
        <tr>
          <th className={TH}>Mes</th>
          <th className={`${TH} text-right`}>Venta</th>
          <th className={`${TH} text-right`}>Utilidad</th>
          <th className={`${TH} text-right`}>Margen</th>
          <th className={`${TH} text-right`}>Piezas</th>
          <th className={`${TH} text-right`}>Clientes</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((month) => (
          <tr key={month.period} data-history-month={month.period}>
            <td className={`${TD} font-medium text-slate-900`}>{shortMonthLabel(month.period)}</td>
            <td className={TD_NUMBER}>{month.hasSales ? formatMoney(month.revenue) : EMPTY_VALUE}</td>
            <td className={TD_NUMBER}>{month.hasSales && !month.costHidden ? formatMoney(month.grossProfit) : EMPTY_VALUE}</td>
            <td className={TD_NUMBER}>{month.hasSales && !month.costHidden ? formatPercent(month.margin) : EMPTY_VALUE}</td>
            <td className={TD_NUMBER}>{month.hasSales ? formatUnits(month.quantity) : EMPTY_VALUE}</td>
            <td className={TD_NUMBER}>{month.hasSales ? formatInteger(month.customers) : EMPTY_VALUE}</td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}

// -- Stock by branch ---------------------------------------------------------------------

function BranchRow({ branch }: { branch: ProductBranchStock }) {
  return (
    <tr data-branch={branch.location} data-branch-projects={branch.projects ? 'true' : 'false'}>
      <td className={`${TD_WRAP} font-medium text-slate-900`}>{branch.location}</td>
      <td className={TD_NUMBER}>{formatInteger(branch.onHand)}</td>
      <td className={TD_NUMBER}>{formatInteger(branch.available)}</td>
      <td className={TD_NUMBER}>{formatInteger(branch.committed)}</td>
      <td className={TD_NUMBER}>{formatInteger(branch.inTransit)}</td>
      <td className={TD_NUMBER}>{formatInteger(branch.onOrder)}</td>
    </tr>
  )
}

function TotalsRow({ label, totals, dataKey }: { label: string, totals: ProductStockTotals, dataKey: string }) {
  return (
    <tr data-stock-total={dataKey} className="bg-slate-50 font-semibold text-slate-900">
      <td className={TD}>{label}</td>
      <td className={TD_NUMBER}>{formatInteger(totals.onHand)}</td>
      <td className={TD_NUMBER}>{formatInteger(totals.available)}</td>
      <td className={TD_NUMBER}>{formatInteger(totals.committed)}</td>
      <td className={TD_NUMBER}>{formatInteger(totals.inTransit)}</td>
      <td className={TD_NUMBER}>{formatInteger(totals.onOrder)}</td>
    </tr>
  )
}

/**
 * The stock by branch of the latest inventory load. The warehouse of the projects is listed apart and its total does not count in the
 * commercial availability (the rule of Mi día): the commercial branches and their total come first, then the projects one.
 */
export function ProductInventoryTable({ inventory }: { inventory: ProductInventoryBlock }) {
  const commercial = inventory.branches.filter((branch) => !branch.projects)
  const projects = inventory.branches.filter((branch) => branch.projects)

  return (
    <MyDayTable minWidth="min-w-[640px]">
      <thead>
        <tr>
          <th className={TH}>Sucursal</th>
          <th className={`${TH} text-right`}>En mano</th>
          <th className={`${TH} text-right`}>Disponible</th>
          <th className={`${TH} text-right`}>Comprometido</th>
          <th className={`${TH} text-right`}>En tránsito</th>
          <th className={`${TH} text-right`}>En orden</th>
        </tr>
      </thead>
      <tbody>
        {commercial.map((branch) => <BranchRow key={branch.location} branch={branch} />)}
        <TotalsRow label="Total comercial" totals={inventory.commercial} dataKey="commercial" />
        {projects.length > 0 ? (
          <>
            <tr>
              <td colSpan={6} className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Almacén de proyectos (aparte: no cuenta en el disponible ni en la cobertura)
              </td>
            </tr>
            {projects.map((branch) => <BranchRow key={branch.location} branch={branch} />)}
            <TotalsRow label="Total proyectos" totals={inventory.projects} dataKey="projects" />
          </>
        ) : null}
      </tbody>
    </MyDayTable>
  )
}

/** The purchase orders pending to receive (no amounts). */
export function ProductPurchaseOrdersTable({ orders }: { orders: readonly ProductPurchaseOrder[] }) {
  return (
    <MyDayTable minWidth="min-w-[640px]">
      <thead>
        <tr>
          <th className={TH}>Orden de compra</th>
          <th className={TH}>Proveedor</th>
          <th className={TH}>Estatus</th>
          <th className={TH}>Fecha esperada</th>
          <th className={`${TH} text-right`}>Cantidad</th>
        </tr>
      </thead>
      <tbody>
        {orders.map((order) => (
          <tr key={`${order.purchaseOrderNumber}|${order.expectedReceiptDate ?? ''}`} data-purchase-order={order.purchaseOrderNumber}>
            <td className={`${TD} font-medium text-slate-900`}>{order.purchaseOrderNumber}</td>
            <td className={TD_WRAP}>{order.supplierName ?? EMPTY_VALUE}</td>
            <td className={TD_WRAP}>
              {order.status}
              {order.shipmentStatus ? <span className="block text-xs text-slate-500">{order.shipmentStatus}</span> : null}
            </td>
            <td className={`${TD} ${order.overdue ? 'font-semibold text-rose-700' : ''}`}>
              {order.expectedReceiptDate ? formatDate(order.expectedReceiptDate) : 'Sin fecha'}
              {order.overdue ? <span className="block text-xs font-normal">Vencida</span> : null}
            </td>
            <td className={TD_NUMBER}>{order.quantity === null ? EMPTY_VALUE : formatUnits(order.quantity)}</td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}

// -- Customers ---------------------------------------------------------------------------

/** The main customers of the 12 months with the REAL sale of each; the concentration alert is a signal. */
export function ProductTopCustomersTable({ customers }: { customers: ProductFichaCustomers }) {
  return (
    <MyDayTable minWidth="min-w-[620px]">
      <thead>
        <tr>
          <th className={`${TH} w-10`}>#</th>
          <th className={TH}>Cliente</th>
          <th className={`${TH} text-right`}>Venta 12 meses</th>
          <th className={`${TH} text-right`}>% del producto</th>
          <th className={TH}>Última compra</th>
        </tr>
      </thead>
      <tbody>
        {customers.top.map((row, index) => (
          <tr key={row.customerId} data-product-customer={row.customerId}>
            <td className={`${TD} text-slate-400`}>{index + 1}</td>
            <td className={`${TD_WRAP} font-medium text-slate-900`}>
              <Link to={customerHref(row.customerId)} className="text-blue-700 hover:underline">
                {row.customerName}
              </Link>
              {row.excluded ? (
                <span data-customer-excluded="true" className="ml-2 inline-flex rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                  {EXCLUDED_LABEL}
                </span>
              ) : null}
              <span className="block text-xs font-normal text-slate-500">{row.customerId}</span>
            </td>
            <td className={TD_NUMBER}>{formatMoney(row.revenue)}</td>
            <td className={TD_NUMBER}>{shareText(row.sharePercent)}</td>
            <td className={TD}>{formatDate(row.lastPurchaseDate)}</td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}

/** The customers that bought the product in the base month and did not in the 2 complete months after it. */
export function ProductLostCustomersTable({ lost }: { lost: ProductFichaCustomers['lost'] }) {
  return (
    <MyDayTable minWidth="min-w-[560px]">
      <thead>
        <tr>
          <th className={TH}>Cliente</th>
          <th className={`${TH} text-right`}>Venta del mes base</th>
          <th className={TH}>Última compra</th>
        </tr>
      </thead>
      <tbody>
        {lost.rows.map((row) => (
          <tr key={row.customerId} data-lost-customer={row.customerId}>
            <td className={`${TD_WRAP} font-medium text-slate-900`}>
              <Link to={customerHref(row.customerId)} className="text-blue-700 hover:underline">
                {row.customerName}
              </Link>
              <span className="block text-xs font-normal text-slate-500">{row.customerId}</span>
            </td>
            <td className={TD_NUMBER}>{formatMoney(row.baseRevenue)}</td>
            <td className={TD}>{formatDate(row.lastPurchaseDate)}</td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}
