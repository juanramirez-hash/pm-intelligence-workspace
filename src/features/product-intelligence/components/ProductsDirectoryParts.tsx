// PR-001B: the pieces of the Productos directory (/products): the 4 indicators, the Top 10 of the period and the table. All of them are
// presentational: every figure, state, reason and ranking comes from GET /api/products (server/services/productRules.js). The variation
// is "—" before business day 10 of an open month (the server sends null; the note says why), as in Marcas and Clientes. A missing stock
// is "—", never 0.

import {
  Link,
} from 'react-router-dom'

import {
  AlertTriangle,
  Package,
  PackageX,
  PieChart,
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
} from '../../my-day/format/myDayFormat'

import {
  variationHidden,
} from '../../my-day/format/salesBreakdownText'

import type {
  ProductCommercialStatus,
  ProductDirectoryKpis,
  ProductDirectoryRow,
  ProductState,
  ProductTopRow,
} from '../api/productsTypes'

import {
  NO_STATUS_LABEL,
  PRODUCT_STATUS_CLASSES,
  coverageText,
  productAttentionChip,
  productHref,
  productStateClass,
  shareText,
  stockText,
  variationCell,
  variationTone,
} from '../format/productsFormat'

const TD_WRAP = TD.replace('whitespace-nowrap', 'whitespace-normal')

/** The state as a chip: Nuevo, Activo or Dormido (the server decides it). */
export function ProductStateChip({ state }: { state: ProductState }) {
  return (
    <span
      data-product-state={state.code}
      className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${productStateClass(state.code)}`}
    >
      {state.label}
    </span>
  )
}

/** The A-E status of the master, as it comes; "Sin estatus" when the product has none (or is not in the master). */
export function ProductStatusChip({ status }: { status: ProductCommercialStatus | null }) {
  if (!status) {
    return <span data-product-status="none" className="text-xs text-slate-500">{NO_STATUS_LABEL}</span>
  }

  return (
    <span
      data-product-status={status}
      className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${PRODUCT_STATUS_CLASSES[status]}`}
    >
      {status}
    </span>
  )
}

// -- Indicators --------------------------------------------------------------------------

export function ProductsKpis({
  kpis,
  evaluation,
}: {
  kpis: ProductDirectoryKpis
  evaluation?: DeclineEvaluation
}) {
  const hidden = variationHidden(evaluation)
  const variationText = hidden || kpis.variationPercentage === null
    ? `Variación: ${EMPTY_VALUE}`
    : `${variationCell(kpis.variation, kpis.variationPercentage, evaluation)} contra el periodo equivalente`
  const other = kpis.otherSales

  return (
    <section aria-label="Indicadores de productos" data-products-kpis="true" className="flex flex-col gap-2">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon={Package}
          tone="blue"
          title="Productos con venta"
          value={formatInteger(kpis.withSales)}
          subtitle={`${formatInteger(kpis.products)} en el universo · ${formatInteger(kpis.attentionProducts)} requieren atención`}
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
          icon={PackageX}
          tone="amber"
          title="Agotados · por agotarse"
          value={`${formatInteger(kpis.outOfStockWithDemand)} · ${formatInteger(kpis.lowStock)}`}
          subtitle="Agotados con demanda · por agotarse (30 días o menos)"
        />
      </div>

      {other && (other.unlisted.products > 0 || other.unlisted.revenue !== 0 || other.withoutProduct.visible) ? (
        <div data-products-other-sales="true" className="flex flex-col gap-1 text-xs text-slate-500">
          <p className="flex items-center gap-1.5">
            <AlertTriangle aria-hidden="true" size={12} />
            La venta del periodo es toda la de la vista ({formatMoney(kpis.revenue)}): {formatMoney(kpis.listed.revenue)} son productos de la tabla.
          </p>
          {other.unlisted.revenue !== 0 || other.unlisted.products > 0 ? (
            <p data-products-adjustments="true" className="pl-[18px]">
              {other.unlisted.label}: {formatMoney(other.unlisted.revenue)}
              {other.unlisted.products > 0 ? ` (${formatInteger(other.unlisted.products)} ${other.unlisted.products === 1 ? 'artículo' : 'artículos'})` : ''}
            </p>
          ) : null}
          {other.withoutProduct.visible ? (
            <p data-products-without-article="true" className="pl-[18px]">
              {other.withoutProduct.label}: {formatMoney(other.withoutProduct.revenue)}
            </p>
          ) : null}
        </div>
      ) : null}

      {variationNote(evaluation) ? (
        <p data-products-variation-note="true" className="text-xs text-slate-500">
          {variationNote(evaluation)}
        </p>
      ) : null}
    </section>
  )
}

// -- Top 10 ------------------------------------------------------------------------------

/** The product as a link to its ficha, with the model and the brand below it. */
function ProductCell({ itemKey, itemCode, model, period }: { itemKey: string, itemCode: string, model: string | null, period?: string | null }) {
  return (
    <>
      <Link to={productHref(itemKey, { period })} className="text-blue-700 hover:underline" data-product-link={itemKey}>
        {itemCode}
      </Link>
      {model && model.toUpperCase() !== itemCode.toUpperCase() ? (
        <span className="block text-xs font-normal text-slate-500">{model}</span>
      ) : null}
    </>
  )
}

/** The Top 10 of the period: a link to the ficha of each product. */
export function TopProductsTable({
  rows,
  evaluation,
  period,
}: {
  rows: readonly ProductTopRow[]
  evaluation?: DeclineEvaluation
  period?: string | null
}) {
  return (
    <MyDayTable minWidth="min-w-[820px]">
      <thead>
        <tr>
          <th className={`${TH} w-10`}>#</th>
          <th className={TH}>Producto</th>
          <th className={TH}>Marca</th>
          <th className={`${TH} text-right`}>Venta</th>
          <th className={`${TH} text-right`}>% de la venta</th>
          <th className={`${TH} text-right`}>Variación</th>
          <th className={TH}>Última venta</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={row.itemKey} data-top-product={row.itemKey}>
            <td className={`${TD} text-slate-400`}>{index + 1}</td>
            <td className={`${TD_WRAP} font-medium text-slate-900`}>
              <ProductCell itemKey={row.itemKey} itemCode={row.itemCode} model={row.model} period={period} />
            </td>
            <td className={TD_WRAP}>{row.brandLabel ?? EMPTY_VALUE}</td>
            <td className={TD_NUMBER}>{formatMoney(row.revenue)}</td>
            <td className={TD_NUMBER}>{shareText(row.sharePercent)}</td>
            <td className={`${TD_NUMBER} ${variationTone(row.variationPercentage)}`}>
              {variationCell(row.variation, row.variationPercentage, evaluation)}
            </td>
            <td className={TD}>{formatDate(row.lastSaleDate)}</td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}

// -- Table -------------------------------------------------------------------------------

// Defined widths (the text columns wrap, the numbers never split), as in the Marcas directory.
const COLUMN_WIDTHS = {
  product: 'w-[230px]',
  brand: 'w-[130px]',
  status: 'w-[80px]',
  state: 'w-[90px]',
  reason: 'w-[130px]',
  available: 'w-[100px]',
  coverage: 'w-[90px]',
  revenue: 'w-[110px]',
  variation: 'w-[90px]',
  customers: 'w-[80px]',
  lastSale: 'w-[110px]',
} as const

export function ProductsDirectoryTable({
  rows,
  evaluation,
  period,
}: {
  rows: readonly ProductDirectoryRow[]
  evaluation?: DeclineEvaluation
  period?: string | null
}) {
  const noVariation = variationHidden(evaluation)

  return (
    <MyDayTable minWidth="min-w-[1240px]">
      <colgroup>
        <col className={COLUMN_WIDTHS.product} />
        <col className={COLUMN_WIDTHS.brand} />
        <col className={COLUMN_WIDTHS.status} />
        <col className={COLUMN_WIDTHS.state} />
        <col className={COLUMN_WIDTHS.reason} />
        <col className={COLUMN_WIDTHS.available} />
        <col className={COLUMN_WIDTHS.coverage} />
        <col className={COLUMN_WIDTHS.revenue} />
        <col className={COLUMN_WIDTHS.variation} />
        <col className={COLUMN_WIDTHS.customers} />
        <col className={COLUMN_WIDTHS.lastSale} />
      </colgroup>
      <thead>
        <tr>
          <th className={TH}>Clave y modelo</th>
          <th className={TH}>Marca</th>
          <th className={TH}>Estatus</th>
          <th className={TH}>Estado</th>
          <th className={TH}>Motivo de atención</th>
          <th className={`${TH} text-right`}>Disponible</th>
          <th className={`${TH} text-right`}>Cobertura</th>
          <th className={`${TH} text-right`}>Venta</th>
          <th className={`${TH} text-right`}>Variación</th>
          <th className={`${TH} text-right`}>Clientes</th>
          <th className={TH}>Última venta</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.itemKey} data-product-row={row.itemKey}>
            <td className={`${TD_WRAP} break-words font-medium text-slate-900`}>
              <ProductCell itemKey={row.itemKey} itemCode={row.itemCode} model={row.model} period={period} />
            </td>

            <td className={TD_WRAP}>{row.brandLabel ?? EMPTY_VALUE}</td>

            <td className={TD}>
              <ProductStatusChip status={row.commercialStatus} />
            </td>

            <td className={TD_WRAP}>
              <ProductStateChip state={row.state} />
            </td>

            <td className={TD}>
              <AttentionReasonChip chip={productAttentionChip(row.attention, row.variationPercentage)} />
            </td>

            <td className={TD_NUMBER} data-product-available={row.available ?? 'none'}>
              {stockText(row.available)}
              {typeof row.projectsOnHand === 'number' && row.projectsOnHand > 0 ? (
                <span className="block text-xs font-normal text-slate-500" title="Almacén de proyectos: no cuenta en el disponible">
                  + {formatInteger(row.projectsOnHand)} proyectos
                </span>
              ) : null}
            </td>

            <td className={TD_NUMBER}>{coverageText(row.coverageDays)}</td>
            <td className={TD_NUMBER}>{formatMoney(row.revenue)}</td>
            <td
              className={`${TD_NUMBER} ${variationTone(row.variation)}`}
              title={noVariation ? variationNote(evaluation) ?? undefined : undefined}
            >
              {variationCell(row.variation, row.variationPercentage, evaluation)}
            </td>
            <td className={TD_NUMBER}>{formatInteger(row.customers)}</td>
            <td className={TD}>{formatDate(row.lastSaleDate)}</td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}
