// CU-001B: the blocks of the customer ficha (/customers/:id), in the order of the approved sketch:
// indicators, 24-month trend, monthly history, brand mix with the PM of each brand, products and signals.
// They are presentational: every figure comes from GET /api/customers/:id (server/services/customersService.js).
// A month without sales is "—" (never $0); the profit and the margin are "—" without cost access
// (SEC-003D); the variation is "—" before business day 10 of an open month.

import {
  Link,
} from 'react-router-dom'

import {
  CalendarClock,
  Layers,
  PackageSearch,
  TrendingUp,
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
  formatDays,
  formatInteger,
  formatMoney,
  formatPercent,
  formatSignedPercent,
  formatUnits,
} from '../../my-day/format/myDayFormat'

import {
  variationHidden,
} from '../../my-day/format/salesBreakdownText'

import {
  shortMonthLabel,
} from '../../brands/format/brandsFormat'

import {
  productHref,
} from '../../product-intelligence/format/productsFormat'

import type {
  CustomerBrandMixRow,
  CustomerFichaKpis,
  CustomerLeftProduct,
  CustomerSeriesMonth,
  CustomerTopProduct,
} from '../api/customersTypes'

import {
  EXCLUDED_LABEL,
  historyRows,
} from '../format/customersFormat'

const TD_WRAP = TD.replace('whitespace-nowrap', 'whitespace-normal')

const variationTone = (value: number | null | undefined) =>
  typeof value === 'number' && value < 0
    ? 'text-rose-700'
    : typeof value === 'number' && value > 0 ? 'text-emerald-700' : 'text-slate-600'

/** The signed percentage, or "—" when it cannot be compared (null). */
const percentText = (value: number | null | undefined) =>
  typeof value === 'number' ? formatSignedPercent(value) : EMPTY_VALUE

// -- Indicators --------------------------------------------------------------------------

export function CustomerFichaKpiGrid({
  kpis,
  evaluation,
}: {
  kpis: CustomerFichaKpis
  evaluation?: DeclineEvaluation
}) {
  const periodVariation = variationHidden(evaluation)
    ? EMPTY_VALUE
    : percentText(kpis.period.variationPercentage)

  return (
    <section aria-label="Indicadores del cliente" data-customer-kpis="true" className="flex flex-col gap-2">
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
          icon={CalendarClock}
          tone="amber"
          title="Última compra"
          value={kpis.lastPurchase.days === null ? EMPTY_VALUE : formatDays(kpis.lastPurchase.days)}
          subtitle={kpis.lastPurchase.date ? `El ${formatDate(kpis.lastPurchase.date)}, al corte del periodo` : 'Sin compras en las marcas de la vista'}
        />

        <KpiCard
          icon={PackageSearch}
          tone="emerald"
          title="Marcas · productos activos"
          value={`${formatInteger(kpis.active.brands)} · ${formatInteger(kpis.active.products)}`}
          subtitle="Marcas y productos de los últimos 12 meses cerrados"
        />
      </div>

      {variationNote(evaluation) ? (
        <p data-customer-variation-note="true" className="text-xs text-slate-500">
          {variationNote(evaluation)}
        </p>
      ) : null}
    </section>
  )
}

// -- 24-month trend ----------------------------------------------------------------------

/** The 24 months, oldest first, as bars; a month without sales is "—" and has no bar. */
export function CustomerTrend({
  series,
  openPeriod,
}: {
  series: readonly CustomerSeriesMonth[]
  // The period that is still open at the cutoff (a lighter bar), or null.
  openPeriod?: string | null
}) {
  if (series.length === 0) {
    return <p className="py-4 text-center text-sm text-slate-500">Sin serie para mostrar.</p>
  }

  const peak = Math.max(1, ...series.map((month) => month.revenue ?? 0))

  return (
    <ol data-customer-trend="true" className="flex flex-col gap-1">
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

export function CustomerHistoryTable({
  series,
  visible,
  expanded,
}: {
  series: readonly CustomerSeriesMonth[]
  visible: number
  expanded: boolean
}) {
  const rows = historyRows(series, visible, expanded)

  return (
    <MyDayTable minWidth="min-w-[760px]">
      <thead>
        <tr>
          <th className={TH}>Mes</th>
          <th className={`${TH} text-right`}>Venta</th>
          <th className={`${TH} text-right`}>Utilidad</th>
          <th className={`${TH} text-right`}>Margen</th>
          <th className={`${TH} text-right`}>Documentos</th>
          <th className={`${TH} text-right`}>Productos</th>
          <th className={`${TH} text-right`}>Marcas</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((month) => (
          <tr key={month.period} data-history-month={month.period}>
            <td className={`${TD} font-medium text-slate-900`}>{shortMonthLabel(month.period)}</td>
            <td className={TD_NUMBER}>{month.hasSales ? formatMoney(month.revenue) : EMPTY_VALUE}</td>
            <td className={TD_NUMBER}>{month.hasSales && !month.costHidden ? formatMoney(month.grossProfit) : EMPTY_VALUE}</td>
            <td className={TD_NUMBER}>{month.hasSales && !month.costHidden ? formatPercent(month.margin) : EMPTY_VALUE}</td>
            <td className={TD_NUMBER}>{month.hasSales ? formatInteger(month.documents) : EMPTY_VALUE}</td>
            <td className={TD_NUMBER}>{month.hasSales ? formatInteger(month.products) : EMPTY_VALUE}</td>
            <td className={TD_NUMBER}>{month.hasSales ? formatInteger(month.brands) : EMPTY_VALUE}</td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}

// -- Brand mix ---------------------------------------------------------------------------

export function CustomerBrandMixTable({ rows }: { rows: readonly CustomerBrandMixRow[] }) {
  return (
    <MyDayTable minWidth="min-w-[820px]">
      <thead>
        <tr>
          <th className={TH}>Marca</th>
          <th className={`${TH} text-right`}>Venta 12 meses</th>
          <th className={`${TH} text-right`}>Variación</th>
          <th className={TH}>Última compra</th>
          <th className={TH}>PM de la marca</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.brandKey} data-mix-brand={row.brandKey}>
            <td className={`${TD_WRAP} font-medium text-slate-900`}>
              {row.brandLabel}
              {row.excluded ? (
                <span className="ml-2 rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                  {EXCLUDED_LABEL}
                </span>
              ) : null}
              {!row.active12 ? <span className="block text-xs font-normal text-slate-500">Sin compras en los últimos 12 meses</span> : null}
            </td>
            <td className={TD_NUMBER}>{formatMoney(row.revenue12)}</td>
            <td className={`${TD_NUMBER} ${variationTone(row.variation)}`}>{percentText(row.variationPercentage)}</td>
            <td className={TD}>{formatDate(row.lastPurchaseDate)}</td>
            <td
              className={TD_WRAP}
              data-mix-pm={row.pmLabel}
              title={row.canCreateAction ? undefined : row.createActionDisabledReason ?? undefined}
            >
              {row.pmLabel}
            </td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}

// -- Products ----------------------------------------------------------------------------

export function CustomerTopProductsTable({ rows }: { rows: readonly CustomerTopProduct[] }) {
  return (
    <MyDayTable minWidth="min-w-[560px]">
      <thead>
        <tr>
          <th className={TH}>Clave</th>
          <th className={TH}>Modelo</th>
          <th className={`${TH} text-right`}>Venta</th>
          <th className={`${TH} text-right`}>Unidades</th>
          <th className={TH}>Última compra</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.itemKey}>
            <td className={`${TD} font-medium text-slate-900`}>
              <Link to={productHref(row.itemKey)} data-product-link={row.itemKey} className="text-blue-700 hover:underline">{row.itemCode ?? row.itemKey}</Link>
            </td>
            <td className={TD_WRAP}>{row.model ?? EMPTY_VALUE}</td>
            <td className={TD_NUMBER}>{formatMoney(row.revenue)}</td>
            <td className={TD_NUMBER}>{formatUnits(row.quantity)}</td>
            <td className={TD}>{formatDate(row.lastPurchaseDate)}</td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}

export function CustomerLeftProductsTable({ rows }: { rows: readonly CustomerLeftProduct[] }) {
  return (
    <MyDayTable minWidth="min-w-[560px]">
      <thead>
        <tr>
          <th className={TH}>Clave</th>
          <th className={TH}>Modelo</th>
          <th className={TH}>Marca</th>
          <th className={`${TH} text-right`}>Venta del mes base</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={`${row.brandKey}|${row.itemKey}`}>
            <td className={`${TD} font-medium text-slate-900`}>
              <Link to={productHref(row.itemKey)} data-product-link={row.itemKey} className="text-blue-700 hover:underline">{row.itemCode ?? row.itemKey}</Link>
            </td>
            <td className={TD_WRAP}>{row.model ?? EMPTY_VALUE}</td>
            <td className={TD_WRAP}>{row.brandLabel}</td>
            <td className={TD_NUMBER}>{formatMoney(row.baseRevenue)}</td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}
