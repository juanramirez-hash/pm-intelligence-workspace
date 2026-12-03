// CU-001B: the pieces of the Clientes directory (/customers): the 4 indicators, the Top 10 of the period
// and the table. All of them are presentational: every figure, status, reason and ranking comes from
// GET /api/customers (server/services/customerRules.js). The variation is "—" before business day 10 of
// an open month (the server sends null; the note says why), as in Marcas.

import {
  Link,
} from 'react-router-dom'

import {
  AlertTriangle,
  PieChart,
  TrendingUp,
  UserPlus,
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
  AttentionReasonChip,
} from '../../my-day/components/AttentionReasonChip'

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
  formatSignedPercent,
} from '../../my-day/format/myDayFormat'

import {
  variationHidden,
} from '../../my-day/format/salesBreakdownText'

import type {
  CustomerDirectoryKpis,
  CustomerDirectoryRow,
} from '../api/customersTypes'

import {
  EXCLUDED_LABEL,
  brandsCellText,
  customerAttentionChip,
  customerHref,
  customerStatusClass,
  shareText,
  variationCell,
  type TopCustomerLine,
} from '../format/customersFormat'

const TD_WRAP = TD.replace('whitespace-nowrap', 'whitespace-normal')

/** The status as a chip, the same style as the brand lifecycle. */
export function CustomerStatusChip({ status }: { status: { code: CustomerDirectoryRow['status']['code'], label: string } }) {
  return (
    <span
      data-customer-status={status.code}
      className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${customerStatusClass(status.code)}`}
    >
      {status.label}
    </span>
  )
}

/** "Excluida": a generic account (044/045), listed but out of the rankings and the signals. */
export function ExcludedTag() {
  return (
    <span
      data-customer-excluded="true"
      className="ml-2 inline-flex rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600"
    >
      {EXCLUDED_LABEL}
    </span>
  )
}

const variationTone = (variation: number | null | undefined) =>
  typeof variation === 'number' && variation < 0
    ? 'text-rose-700'
    : typeof variation === 'number' && variation > 0 ? 'text-emerald-700' : 'text-slate-600'

// -- Indicators --------------------------------------------------------------------------

export function CustomersKpis({
  kpis,
  evaluation,
}: {
  kpis: CustomerDirectoryKpis
  evaluation?: DeclineEvaluation
}) {
  const hidden = variationHidden(evaluation)
  const variationText = hidden || kpis.variationPercentage === null
    ? `Variación: ${EMPTY_VALUE}`
    : `${formatSignedPercent(kpis.variationPercentage)} contra el periodo equivalente`

  return (
    <section aria-label="Indicadores de clientes" data-customers-kpis="true" className="flex flex-col gap-2">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon={Users}
          tone="blue"
          title="Clientes activos"
          value={formatInteger(kpis.activeCustomers)}
          subtitle={`${formatInteger(kpis.attentionCustomers)} requieren atención`}
        />

        <KpiCard
          icon={TrendingUp}
          tone="emerald"
          title="Venta del periodo"
          value={formatMoney(kpis.revenue)}
          subtitle={variationText}
        />

        <KpiCard
          icon={PieChart}
          tone="violet"
          title="Concentración Top 10"
          value={shareText(kpis.top10.sharePercent)}
          subtitle={`${formatMoney(kpis.top10.revenue)} de la venta`}
        />

        <KpiCard
          icon={UserPlus}
          tone="amber"
          title="Nuevos y recuperados"
          value={formatInteger(kpis.newCustomers + kpis.recoveredCustomers)}
          subtitle={`${formatInteger(kpis.newCustomers)} nuevos · ${formatInteger(kpis.recoveredCustomers)} recuperados`}
        />
      </div>

      {typeof kpis.idleCustomers === 'number' ? (
        <p data-customers-idle-note="true" className="text-xs text-slate-500">
          {formatInteger(kpis.idleCustomers)} {kpis.idleCustomers === 1 ? 'inactivo o perdido' : 'inactivos y perdidos'} (estado del cliente): no cuentan en "requieren atención"; tienen su propio filtro.
        </p>
      ) : null}

      {kpis.excluded.customers > 0 ? (
        <p data-customers-excluded-note="true" className="flex items-center gap-1.5 text-xs text-slate-500">
          <AlertTriangle aria-hidden="true" size={12} />
          {formatInteger(kpis.excluded.customers)} {kpis.excluded.customers === 1 ? 'cuenta excluida' : 'cuentas excluidas'} ({formatMoney(kpis.excluded.revenue)}): se listan en la tabla pero no cuentan en estos indicadores, el Top 10 ni la concentración.
        </p>
      ) : null}

      {variationNote(evaluation) ? (
        <p data-customers-variation-note="true" className="text-xs text-slate-500">
          {variationNote(evaluation)}
        </p>
      ) : null}
    </section>
  )
}

// -- Top 10 ------------------------------------------------------------------------------

/** The Top 10 of the period (also the one of the brand tab): a link to the ficha of each customer. */
export function TopCustomersTable({
  rows,
  evaluation,
  brand,
  period,
  showBrands = false,
}: {
  rows: readonly TopCustomerLine[]
  evaluation?: DeclineEvaluation
  // The brand of the page that shows it: the ficha opens with that brand selected.
  brand?: string | null
  period?: string | null
  showBrands?: boolean
}) {
  return (
    <MyDayTable minWidth={showBrands ? 'min-w-[820px]' : 'min-w-[640px]'}>
      <thead>
        <tr>
          <th className={`${TH} w-10`}>#</th>
          <th className={TH}>Cliente</th>
          {showBrands ? <th className={TH}>Marcas</th> : null}
          <th className={`${TH} text-right`}>Venta</th>
          <th className={`${TH} text-right`}>% de la venta</th>
          <th className={`${TH} text-right`}>Variación</th>
          <th className={TH}>Última compra</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={row.customerId} data-top-customer={row.customerId}>
            <td className={`${TD} text-slate-400`}>{index + 1}</td>
            <td className={`${TD_WRAP} font-medium text-slate-900`}>
              <Link to={customerHref(row.customerId, { brand, period })} className="text-blue-700 hover:underline">
                {row.customerName ?? row.customerId}
              </Link>
              <span className="block text-xs font-normal text-slate-500">{row.customerId}</span>
            </td>
            {showBrands ? <td className={TD_WRAP}>{row.brandsText ?? EMPTY_VALUE}</td> : null}
            <td className={TD_NUMBER}>{formatMoney(row.revenue)}</td>
            <td className={TD_NUMBER}>{shareText(row.sharePercent)}</td>
            <td className={`${TD_NUMBER} ${variationTone(row.variationPercentage)}`}>
              {variationCell(row.variationPercentage, row.variationPercentage, evaluation)}
            </td>
            <td className={TD}>{formatDate(row.lastPurchaseDate)}</td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}

// -- Table -------------------------------------------------------------------------------

// Defined widths (the text columns wrap, the numbers never split), as in the Marcas directory.
const COLUMN_WIDTHS = {
  customer: 'w-[260px]',
  status: 'w-[110px]',
  reason: 'w-[120px]',
  brands: 'w-[200px]',
  revenue: 'w-[110px]',
  variation: 'w-[90px]',
  lastPurchase: 'w-[110px]',
} as const

export function CustomersDirectoryTable({
  rows,
  evaluation,
  period,
}: {
  rows: readonly CustomerDirectoryRow[]
  evaluation?: DeclineEvaluation
  period?: string | null
}) {
  const noVariation = variationHidden(evaluation)

  return (
    <MyDayTable minWidth="min-w-[1000px]">
      <colgroup>
        <col className={COLUMN_WIDTHS.customer} />
        <col className={COLUMN_WIDTHS.status} />
        <col className={COLUMN_WIDTHS.reason} />
        <col className={COLUMN_WIDTHS.brands} />
        <col className={COLUMN_WIDTHS.revenue} />
        <col className={COLUMN_WIDTHS.variation} />
        <col className={COLUMN_WIDTHS.lastPurchase} />
      </colgroup>
      <thead>
        <tr>
          <th className={TH}>Cliente</th>
          <th className={TH}>Estado</th>
          <th className={TH}>Motivo de atención</th>
          <th className={TH}>Marcas</th>
          <th className={`${TH} text-right`}>Venta</th>
          <th className={`${TH} text-right`}>Variación</th>
          <th className={TH}>Última compra</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.customerId} data-customer-row={row.customerId}>
            <td className={`${TD_WRAP} break-words font-medium text-slate-900`}>
              <Link to={customerHref(row.customerId, { period })} className="text-blue-700 hover:underline">
                {row.customerName}
              </Link>
              {row.excluded ? <ExcludedTag /> : null}
              <span className="block text-xs font-normal text-slate-500">{row.customerId}</span>
            </td>

            <td className={TD_WRAP}>
              <CustomerStatusChip status={row.status} />
            </td>

            <td className={TD}>
              {row.attention
                ? <AttentionReasonChip chip={customerAttentionChip(row.attention, row.variationPercentage)} />
                : EMPTY_VALUE}
            </td>

            <td className={TD_WRAP}>{brandsCellText(row.brands)}</td>
            <td className={TD_NUMBER}>{formatMoney(row.revenue)}</td>
            <td
              className={`${TD_NUMBER} ${variationTone(row.variation)}`}
              title={noVariation ? variationNote(evaluation) ?? undefined : undefined}
            >
              {variationCell(row.variation, row.variationPercentage, evaluation)}
            </td>
            <td className={TD}>{formatDate(row.lastPurchaseDate)}</td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}
