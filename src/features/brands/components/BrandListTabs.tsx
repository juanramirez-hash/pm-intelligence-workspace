// MB-001: "Clientes" and "Productos" tabs of the brand page. Each filter is
// its own server call (/api/brands/:brand/customers | products), 50 rows per
// page. Gross profit is "—" without cost access; missing stock is "—".

import {
  useState,
} from 'react'

import {
  Link,
  useSearchParams,
} from 'react-router-dom'

import type {
  BrandCustomerFilter,
  BrandCustomerRow,
  BrandCustomersResponse,
  BrandProductFilter,
  BrandProductRow,
  BrandProductsResponse,
} from '../api/brandsTypes'

import {
  loadBrandCustomers,
  loadBrandCustomersExport,
  loadBrandProducts,
  loadBrandProductsExport,
} from '../api/brandsApi'

import {
  variationNote,
} from '../../../shared/calendar/calendarText'

import {
  COST_HIDDEN_NOTE,
  CUSTOMER_FILTER_IDS,
  PRODUCT_FILTER_IDS,
  brandReasonMessage,
  describeDates,
  lossWindowNote,
  readFilterParam,
  variationText,
} from '../format/brandsFormat'

import {
  EMPTY_VALUE,
  formatDate,
  formatInteger,
  formatMoney,
  formatUnits,
} from '../../my-day/format/myDayFormat'

import {
  useMyDayBlock,
} from '../../my-day/hooks/useMyDayBlock'

import {
  MyDayBlock,
  MyDayTable,
  Pager,
  TD,
  TD_NUMBER,
  TH,
} from '../../my-day/components/MyDayBlock'

import {
  useBrandContext,
} from './brandContext'

import {
  ActionBadge,
  DriverProductsList,
} from '../../brand-insights/components/DriversBlock'

import {
  DRIVERS_NOTE,
  customerLink,
  lastPreviousText,
  projectsText,
} from '../../brand-insights/format/driversFormat'

import {
  ListExportButton,
} from './ListExportButton'

import {
  TopCustomersTable,
} from '../../customer-intelligence/components/CustomersDirectoryParts'

import {
  shareText,
} from '../../customer-intelligence/format/customersFormat'

import {
  productHref,
} from '../../product-intelligence/format/productsFormat'

const PAGE_SIZE = 50

interface FilterOption<T extends string> {
  id: T
  label: string
}

const CUSTOMER_FILTERS: ReadonlyArray<FilterOption<BrandCustomerFilter>> = [
  { id: 'activos', label: 'Activos' },
  { id: 'por-recuperar', label: 'Por recuperar' },
  { id: 'suben', label: 'Suben' },
  { id: 'bajan', label: 'Bajan' },
  // MB-004: the customers that drive the sales, with profile and action.
  { id: 'impulsan', label: 'Impulsan' },
]

const PRODUCT_FILTERS: ReadonlyArray<FilterOption<BrandProductFilter>> = [
  { id: 'vendidos', label: 'Vendidos' },
  { id: 'por-recuperar', label: 'Por recuperar' },
  { id: 'agotados', label: 'Agotados' },
]

function FilterTabs<T extends string>({
  label,
  options,
  value,
  counts,
  onChange,
}: {
  label: string
  options: ReadonlyArray<FilterOption<T>>
  value: T
  counts?: Partial<Record<T, number | null>> | null
  onChange: (value: T) => void
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-1">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="tab"
          aria-selected={value === option.id}
          data-brand-filter={option.id}
          onClick={() => onChange(option.id)}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
            value === option.id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          {option.label}
          {counts && typeof counts[option.id] === 'number'
            ? ` (${formatInteger(counts[option.id])})`
            : ''}
        </button>
      ))}
    </div>
  )
}

const noReason = brandReasonMessage

// -- Customers ------------------------------------------------------------------------

export function CustomersTable({
  rows,
  filter,
  hidden,
}: {
  rows: BrandCustomerRow[]
  filter: BrandCustomerFilter
  hidden: boolean
}) {
  if (filter === 'impulsan') {
    return <DriverCustomerRowsTable rows={rows} />
  }

  if (filter === 'por-recuperar') {
    return (
      <MyDayTable minWidth="min-w-[760px]">
        <thead>
          <tr>
            <th className={TH}>Cliente</th>
            <th className={`${TH} text-right`}>Venta del mes base</th>
            <th className={`${TH} text-right`}>Promedio mensual</th>
            <th className={`${TH} text-right`}>Meses con venta</th>
            <th className={TH}>Última compra</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.customerId ?? `sin-id-${index}`}>
              <td className={`${TD} font-medium text-slate-900`}>{row.customerName ?? row.customerId ?? EMPTY_VALUE}</td>
              <td className={TD_NUMBER}>{formatMoney(row.baseRevenue)}</td>
              <td className={TD_NUMBER}>{formatMoney(row.avgMonthlyRevenue)}</td>
              <td className={TD_NUMBER}>{formatInteger(row.activeMonths)}</td>
              <td className={TD}>{formatDate(row.lastSaleDate)}</td>
            </tr>
          ))}
        </tbody>
      </MyDayTable>
    )
  }

  return (
    <MyDayTable minWidth="min-w-[940px]">
      <thead>
        <tr>
          <th className={TH}>Cliente</th>
          <th className={`${TH} text-right`}>Venta</th>
          <th className={`${TH} text-right`}>Periodo anterior</th>
          <th className={`${TH} text-right`}>Variación</th>
          <th className={`${TH} text-right`}>%</th>
          <th className={`${TH} text-right`}>Utilidad bruta</th>
          <th className={`${TH} text-right`}>Documentos</th>
          <th className={TH}>Última compra</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={row.customerId ?? `sin-id-${index}`}>
            <td className={`${TD} font-medium text-slate-900`}>{row.customerName ?? row.customerId ?? EMPTY_VALUE}</td>
            <td className={TD_NUMBER}>{formatMoney(row.revenue)}</td>
            <td className={TD_NUMBER}>{formatMoney(row.previousRevenue)}</td>
            <td className={TD_NUMBER}>{formatMoney(row.variation)}</td>
            <td className={TD_NUMBER}>{variationText({ amount: row.variation ?? null, percentage: row.variationPercentage ?? null })}</td>
            <td className={TD_NUMBER}>{hidden ? EMPTY_VALUE : formatMoney(row.grossProfit)}</td>
            <td className={TD_NUMBER}>{formatInteger(row.documents)}</td>
            <td className={TD}>{formatDate(row.lastSaleDate)}</td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}

// MB-004: the cells of MyDayTable never wrap (whitespace-nowrap); these columns must.
const TD_WRAP = TD.replace('whitespace-nowrap', 'whitespace-normal')

/** MB-004 "Impulsan": every customer that grew, its profile, its kind of sale, its products and its action. */
export function DriverCustomerRowsTable({ rows, brandKey }: { rows: BrandCustomerRow[], brandKey?: string }) {
  return (
    <MyDayTable minWidth="min-w-[1320px]">
      <thead>
        <tr>
          <th className={TH}>Cliente</th>
          <th className={`${TH} text-right`}>Crecimiento</th>
          <th className={`${TH} text-right`}>Venta</th>
          <th className={`${TH} text-right`}>Periodo anterior</th>
          <th className={TH}>Perfil</th>
          <th className={TH}>Última compra previa</th>
          <th className={TH}>Tipo de venta</th>
          <th className={TH}>Productos que subieron</th>
          <th className={TH}>Acción</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={row.customerId ?? `sin-id-${index}`} data-driver-customer={row.customerId ?? ''}>
            <td className={`${TD_WRAP} min-w-[200px] max-w-[260px] font-medium text-slate-900`}>
              {row.customerId && brandKey ? (
                <Link to={customerLink(row.customerId, brandKey)} className="text-blue-700 hover:underline">
                  {row.customerName ?? row.customerId}
                </Link>
              ) : row.customerName ?? row.customerId ?? EMPTY_VALUE}
            </td>
            <td className={`${TD_NUMBER} font-semibold text-slate-900`}>{formatMoney(row.growth)}</td>
            <td className={TD_NUMBER}>{formatMoney(row.revenue)}</td>
            <td className={TD_NUMBER}>{formatMoney(row.previousRevenue)}</td>
            <td className={`${TD_WRAP} min-w-[170px] max-w-[220px]`}>
              <span className="font-medium text-slate-800">{row.profileLabel ?? EMPTY_VALUE}</span>
              {row.reason ? <span className="block text-xs text-slate-500">{row.reason}</span> : null}
            </td>
            <td className={TD}>{lastPreviousText(row.lastPreviousSale)}</td>
            <td className={`${TD_WRAP} min-w-[130px]`}>
              {row.saleTypeLabel ?? EMPTY_VALUE}
              <span className="block text-xs text-slate-500">
                {formatInteger(row.documents)} {row.documents === 1 ? 'factura' : 'facturas'}
                {row.projects && row.projects.length > 0 ? ` · ${projectsText(row.projects)}` : ''}
              </span>
            </td>
            <td className={`${TD_WRAP} min-w-[280px] max-w-[360px] text-xs`}><DriverProductsList products={row.products} /></td>
            <td className={TD}>{row.action ? <ActionBadge action={row.action} label={row.actionLabel} /> : EMPTY_VALUE}</td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}

/**
 * CU-001B: the Top 10 customers of the period and their concentration (the share of the brand's revenue that
 * they are). It comes with every filter of the tab; each customer opens its ficha with this brand selected.
 * Without customers with sales in the period it says so (never an empty table).
 */
export function BrandTopCustomersBlock({
  data,
  status,
  period,
}: {
  data: BrandCustomersResponse | null
  status: 'loading' | 'error' | 'success'
  period: string | null
}) {
  const rows = data?.top10 ?? []
  const concentration = data?.concentration ?? null
  const blockStatus = status === 'success' ? (rows.length > 0 ? 'ready' : 'empty') : status

  return (
    <MyDayBlock
      title="Top 10 del periodo"
      subtitle={concentration ? `Concentración ${shareText(concentration.sharePercent)} · ${formatMoney(concentration.top10Revenue)} de ${formatMoney(concentration.totalRevenue)}` : undefined}
      note="Los 10 clientes con más venta de la marca en el periodo; sin el fabricante, cuentas genéricas ni ventas sin clave de cliente."
      status={blockStatus}
      emptyMessage="No hay clientes con venta en esta marca en el periodo."
    >
      <div data-brand-top10="true">
        <TopCustomersTable
          rows={rows.map((row) => ({
            customerId: row.customerId,
            customerName: row.customerName,
            revenue: row.revenue,
            variationPercentage: row.variationPercentage,
            sharePercent: row.sharePercent,
            lastPurchaseDate: row.lastSaleDate,
          }))}
          evaluation={data?.declineEvaluation}
          brand={data?.brandKey}
          period={period}
        />
      </div>
    </MyDayBlock>
  )
}

export function BrandCustomersTab() {
  const { routeBrand, period, header } = useBrandContext()
  // MB-003: Inteligencia links here with ?filter=por-recuperar.
  const [searchParams] = useSearchParams()
  const [filter, setFilter] = useState<BrandCustomerFilter>(
    readFilterParam(searchParams.get('filter'), CUSTOMER_FILTER_IDS, 'activos'),
  )
  const [offset, setOffset] = useState(0)
  const block = useMyDayBlock<BrandCustomersResponse>(
    `${routeBrand}|${period ?? ''}|customers|${filter}|${offset}`,
    (signal) => loadBrandCustomers(routeBrand, { period, filter, limit: PAGE_SIZE, offset }, signal),
  )
  const data = block.data
  const status = block.status === 'success'
    ? (data?.rows.length ? 'ready' : 'empty')
    : block.status
  const hidden = header.costHidden

  return (
    <div className="flex flex-col gap-4" data-brand-tab-panel="clientes">
      {hidden ? (
        <p data-brand-cost-note="true" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {COST_HIDDEN_NOTE}
        </p>
      ) : null}

      <BrandTopCustomersBlock data={data} status={block.status} period={period} />

      <MyDayBlock
        title="Clientes de la marca"
        subtitle={data?.comparison ? `Periodo ${describeDates(data.comparison.currentFrom, data.comparison.currentTo)} contra ${describeDates(data.comparison.previousFrom, data.comparison.previousTo)}` : undefined}
        note={filter === 'impulsan'
          ? DRIVERS_NOTE
          : filter === 'por-recuperar' ? lossWindowNote(data?.lossWindow) ?? undefined : undefined}
        // MB-002-HOTFIX2: the variation column is "—" until business day 10 of an open month.
        warnings={[
          noReason(data?.reason),
          filter === 'activos' || filter === 'suben' || filter === 'bajan' ? variationNote(data?.declineEvaluation) : null,
        ]}
        status={status}
        errorMessage={block.error?.message}
        onRetry={block.reload}
        emptyMessage="No hay clientes para este filtro en el periodo."
        toolbar={(
          <div className="flex flex-wrap items-start justify-between gap-3">
            <FilterTabs
              label="Filtro de clientes"
              options={CUSTOMER_FILTERS}
              value={filter}
              counts={data?.counts}
              onChange={(next) => { setFilter(next); setOffset(0) }}
            />
            {/* CU-001B-HOTFIX1: the whole list of the active filter, not only the visible page. */}
            {data && data.rows.length > 0 ? (
              <ListExportButton
                key={filter}
                kind="clientes"
                costHidden={hidden && (filter === 'activos' || filter === 'suben' || filter === 'bajan')}
                load={() => loadBrandCustomersExport(routeBrand, { period, filter })}
              />
            ) : null}
          </div>
        )}
        footer={data && (data.hasMore || offset > 0) ? (
          <Pager offset={offset} limit={PAGE_SIZE} total={data.counts?.[filter] ?? null} hasMore={data.hasMore} onChange={setOffset} />
        ) : null}
      >
        {data
          ? filter === 'impulsan'
            ? <DriverCustomerRowsTable rows={data.rows} brandKey={data.brandKey} />
            : <CustomersTable rows={data.rows} filter={filter} hidden={hidden} />
          : null}
      </MyDayBlock>
    </div>
  )
}

// -- Products -------------------------------------------------------------------------

const stockText = (value: number | null | undefined) =>
  typeof value === 'number' ? formatUnits(value) : EMPTY_VALUE

export function ProductsTable({
  rows,
  filter,
  hidden,
}: {
  rows: BrandProductRow[]
  filter: BrandProductFilter
  hidden: boolean
}) {
  const stockCells = (row: BrandProductRow) => (
    <>
      <td className={TD_NUMBER}>{stockText(row.onHand)}</td>
      <td className={TD_NUMBER}>{stockText(row.pendingReceiptUnits)}</td>
      <td className={TD}>{row.catalogStatus ?? EMPTY_VALUE}</td>
    </>
  )
  const stockHead = (
    <>
      <th className={`${TH} text-right`}>Existencia</th>
      <th className={`${TH} text-right`}>Por recibir</th>
      <th className={TH}>Estatus de catálogo</th>
    </>
  )

  if (filter === 'vendidos') {
    return (
      <MyDayTable minWidth="min-w-[1100px]">
        <thead>
          <tr>
            <th className={TH}>Clave</th>
            <th className={TH}>Modelo</th>
            <th className={`${TH} text-right`}>Unidades</th>
            <th className={`${TH} text-right`}>Venta</th>
            <th className={`${TH} text-right`}>Periodo anterior</th>
            <th className={`${TH} text-right`}>%</th>
            <th className={`${TH} text-right`}>Utilidad bruta</th>
            {stockHead}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.itemKey}>
              <td className={`${TD} font-medium text-slate-900`}><Link to={productHref(row.itemKey)} data-product-link={row.itemKey} className="text-blue-700 hover:underline">{row.itemCode ?? row.itemKey}</Link></td>
              <td className={TD}>{row.model ?? EMPTY_VALUE}</td>
              <td className={TD_NUMBER}>{formatInteger(row.quantity)}</td>
              <td className={TD_NUMBER}>{formatMoney(row.revenue)}</td>
              <td className={TD_NUMBER}>{formatMoney(row.previousRevenue)}</td>
              <td className={TD_NUMBER}>{variationText({ amount: row.variation ?? null, percentage: row.variationPercentage ?? null })}</td>
              <td className={TD_NUMBER}>{hidden ? EMPTY_VALUE : formatMoney(row.grossProfit)}</td>
              {stockCells(row)}
            </tr>
          ))}
        </tbody>
      </MyDayTable>
    )
  }

  if (filter === 'por-recuperar') {
    return (
      <MyDayTable minWidth="min-w-[960px]">
        <thead>
          <tr>
            <th className={TH}>Clave</th>
            <th className={TH}>Modelo</th>
            <th className={`${TH} text-right`}>Venta del mes base</th>
            <th className={`${TH} text-right`}>Unidades base</th>
            {stockHead}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.itemKey}>
              <td className={`${TD} font-medium text-slate-900`}><Link to={productHref(row.itemKey)} data-product-link={row.itemKey} className="text-blue-700 hover:underline">{row.itemCode ?? row.itemKey}</Link></td>
              <td className={TD}>{row.model ?? EMPTY_VALUE}</td>
              <td className={TD_NUMBER}>{formatMoney(row.baseRevenue)}</td>
              <td className={TD_NUMBER}>{formatInteger(row.baseQuantity)}</td>
              {stockCells(row)}
            </tr>
          ))}
        </tbody>
      </MyDayTable>
    )
  }

  return (
    <MyDayTable minWidth="min-w-[860px]">
      <thead>
        <tr>
          <th className={TH}>Clave</th>
          <th className={TH}>Modelo</th>
          {stockHead}
          <th className={`${TH} text-right`}>Promedio mensual</th>
          <th className={TH}>Última venta</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.itemKey}>
            <td className={`${TD} font-medium text-slate-900`}><Link to={productHref(row.itemKey)} data-product-link={row.itemKey} className="text-blue-700 hover:underline">{row.itemCode ?? row.itemKey}</Link></td>
            <td className={TD}>{row.model ?? EMPTY_VALUE}</td>
            {stockCells(row)}
            <td className={TD_NUMBER}>{stockText(row.avgMonthlyUnits)}</td>
            <td className={TD}>{formatDate(row.lastSaleDate)}</td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}

export function BrandProductsTab() {
  const { routeBrand, period, header } = useBrandContext()
  const [searchParams] = useSearchParams()
  const [filter, setFilter] = useState<BrandProductFilter>(
    readFilterParam(searchParams.get('filter'), PRODUCT_FILTER_IDS, 'vendidos'),
  )
  const [offset, setOffset] = useState(0)
  const block = useMyDayBlock<BrandProductsResponse>(
    `${routeBrand}|${period ?? ''}|products|${filter}|${offset}`,
    (signal) => loadBrandProducts(routeBrand, { period, filter, limit: PAGE_SIZE, offset }, signal),
  )
  const data = block.data
  const status = block.status === 'success'
    ? (data?.rows.length ? 'ready' : 'empty')
    : block.status
  const hidden = header.costHidden

  return (
    <div className="flex flex-col gap-4" data-brand-tab-panel="productos">
      {hidden ? (
        <p data-brand-cost-note="true" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {COST_HIDDEN_NOTE}
        </p>
      ) : null}

      <MyDayBlock
        title="Productos de la marca"
        subtitle={data ? `${formatInteger(data.total)} en este filtro` : undefined}
        note={filter === 'por-recuperar' ? lossWindowNote(data?.lossWindow) ?? undefined : undefined}
        warnings={[
          noReason(data?.reason),
          filter === 'vendidos' ? variationNote(data?.declineEvaluation) : null,
          data?.sources?.inventory?.status === 'stale' ? 'El inventario no está al día: la existencia puede haber cambiado.' : null,
        ]}
        status={status}
        errorMessage={block.error?.message}
        onRetry={block.reload}
        emptyMessage="No hay productos para este filtro en el periodo."
        toolbar={(
          <div className="flex flex-wrap items-start justify-between gap-3">
            <FilterTabs
              label="Filtro de productos"
              options={PRODUCT_FILTERS}
              value={filter}
              onChange={(next) => { setFilter(next); setOffset(0) }}
            />
            {/* CU-001B-HOTFIX1: the same button as Clientes, the whole list of the active filter. */}
            {data && data.rows.length > 0 ? (
              <ListExportButton
                key={filter}
                kind="productos"
                costHidden={hidden && filter === 'vendidos'}
                load={() => loadBrandProductsExport(routeBrand, { period, filter })}
              />
            ) : null}
          </div>
        )}
        footer={data && (data.hasMore || offset > 0) ? (
          <Pager offset={offset} limit={PAGE_SIZE} total={data.total} hasMore={data.hasMore} onChange={setOffset} />
        ) : null}
      >
        {data ? <ProductsTable rows={data.rows} filter={filter} hidden={hidden} /> : null}
      </MyDayBlock>
    </div>
  )
}
