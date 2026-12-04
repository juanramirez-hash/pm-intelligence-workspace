// PR-001B: the Productos directory as a presentational view: header (Mis marcas / Todas and period), the 4 indicators, the Top 10 and the
// table with its search, status, "Requieren atención", order, Excel and pager. The page (ProductDirectoryPage) owns the state and the two
// calls; the tests render this view with sample answers.

import {
  declineNote,
  variationNote,
} from '../../../shared/calendar/calendarText'

import {
  ListExportButton,
} from '../../brands/components/ListExportButton'

import type {
  ListExportKind,
} from '../../brands/export/exportBrandList'

import {
  MyDayBlock,
  Pager,
  type MyDayBlockStatus,
} from '../../my-day/components/MyDayBlock'

import {
  capitalizeFirst,
  formatDate,
  formatInteger,
  formatPeriod,
} from '../../my-day/format/myDayFormat'

import type {
  ProductCommercialStatus,
  ProductDirectoryResponse,
  ProductFilter,
  ProductSort,
  ProductsExportResponse,
  ProductsView,
} from '../api/productsTypes'

import {
  downloadProducts,
} from '../export/exportProducts'

import {
  DIRECTORY_FILTERS,
  DIRECTORY_PAGE_SIZE,
  DIRECTORY_SORTS,
  LOADING_ALL_NOTE,
  STATUS_OPTIONS,
  productsReasonMessage,
} from '../format/productsFormat'

import {
  ProductsDirectoryTable,
  ProductsKpis,
  TopProductsTable,
} from './ProductsDirectoryParts'

export interface DirectoryCall {
  status: 'loading' | 'error' | 'success'
  data: ProductDirectoryResponse | null
  error: Error | null
  onRetry: () => void
}

export interface ProductsDirectoryViewProps {
  view: ProductsView
  canViewAll: boolean
  period: string | null
  text: string
  status: ProductCommercialStatus | ''
  filter: ProductFilter
  sort: ProductSort
  offset: number
  // The indicators and the Top 10 (view and period) and the table (search, status, filter, order and page).
  summary: DirectoryCall
  table: DirectoryCall
  onViewChange: (view: ProductsView) => void
  onPeriodChange: (period: string) => void
  onTextChange: (text: string) => void
  onStatusChange: (status: ProductCommercialStatus | '') => void
  onFilterChange: (filter: ProductFilter) => void
  onSortChange: (sort: ProductSort) => void
  onOffsetChange: (offset: number) => void
  // The call of the server for the filters that are active when the user clicks "Descargar Excel".
  loadExport: () => Promise<ProductsExportResponse>
  // Injectable for the tests: the writer of the file.
  writeExport?: (kind: ListExportKind, response: ProductsExportResponse) => Promise<{ fileName: string, rows: number }>
}

export function ProductsDirectoryView({
  view,
  canViewAll,
  period,
  text,
  status,
  filter,
  sort,
  offset,
  summary,
  table,
  onViewChange,
  onPeriodChange,
  onTextChange,
  onStatusChange,
  onFilterChange,
  onSortChange,
  onOffsetChange,
  loadExport,
  writeExport,
}: ProductsDirectoryViewProps) {
  const summaryData = summary.data
  const tableData = table.data
  // The first answer that brings them tells the periods and the cutoff.
  const head = summaryData ?? tableData
  const periods = head?.periods ?? []
  const notes = head?.notes ?? {}

  const summaryReason = productsReasonMessage(summaryData?.reason)
  const summaryStatus: MyDayBlockStatus = summary.status === 'success'
    ? (summaryData?.kpis ? 'ready' : 'empty')
    : summary.status
  const top = summaryData?.top10 ?? []
  const topStatus: MyDayBlockStatus = summaryStatus === 'ready' && top.length === 0 ? 'empty' : summaryStatus
  const tableReason = productsReasonMessage(tableData?.reason)
  const tableStatus: MyDayBlockStatus = table.status === 'success'
    ? (tableData?.page?.rows.length ? 'ready' : 'empty')
    : table.status
  const evaluation = summaryData?.declineEvaluation ?? tableData?.declineEvaluation
  const loading = summary.status === 'loading' || table.status === 'loading'
  const filtered = filter !== 'all' || status !== '' || text.trim() !== ''

  return (
    <main className="min-h-screen bg-slate-50" data-products-directory="true">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-5 py-6 sm:px-8 lg:px-10">
        <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#F58220]">
              Análisis
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">
              Productos
            </h1>
            {head ? (
              <p data-products-cutoff="true" className="mt-1 text-sm text-slate-600">
                Datos al corte: <strong className="font-semibold text-slate-900">{formatDate(head.dataCutoff)}</strong>
                {summaryData?.kpis ? ` · ${formatInteger(summaryData.kpis.products)} productos en el universo` : ''}
                {tableData?.page && filtered ? ` · ${formatInteger(tableData.page.total)} en este filtro` : ''}
              </p>
            ) : null}
            {view === 'all' && loading ? (
              <p data-products-loading-all="true" role="status" className="mt-1 text-xs font-medium text-blue-700">
                {LOADING_ALL_NOTE}
              </p>
            ) : null}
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
                value={period ?? head?.period ?? ''}
                disabled={periods.length === 0}
                onChange={(event) => onPeriodChange(event.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 shadow-sm disabled:opacity-50"
              >
                {periods.map((value) => (
                  <option key={value} value={value}>{capitalizeFirst(formatPeriod(value))}</option>
                ))}
              </select>
            </label>
          </div>
        </header>

        <MyDayBlock
          title="Resumen del periodo"
          subtitle={view === 'all' ? 'Todas las marcas' : 'Mis marcas'}
          note={notes.total}
          warnings={[summaryReason, declineNote(evaluation)]}
          status={summaryStatus}
          errorMessage={summary.error?.message}
          onRetry={summary.onRetry}
          emptyMessage={summaryReason ?? 'No hay productos con venta para este periodo.'}
        >
          {summaryData?.kpis ? <ProductsKpis kpis={summaryData.kpis} evaluation={summaryData.declineEvaluation} /> : null}
        </MyDayBlock>

        <MyDayBlock
          title="Top 10 del periodo"
          subtitle={summaryData?.kpis ? `${formatInteger(top.length)} productos` : undefined}
          note="Los 10 productos con más venta del periodo."
          status={topStatus}
          errorMessage={summary.error?.message}
          onRetry={summary.onRetry}
          emptyMessage="No hay productos con venta en este periodo."
        >
          <div data-products-top10="true">
            <TopProductsTable rows={top} evaluation={summaryData?.declineEvaluation} period={period} />
          </div>
        </MyDayBlock>

        <MyDayBlock
          title="Directorio de productos"
          subtitle={tableData?.page ? `${formatInteger(tableData.page.total)} productos` : undefined}
          note={[notes.universe, notes.state, notes.attention].filter(Boolean).join(' ') || undefined}
          warnings={[tableReason, variationNote(tableData?.declineEvaluation)]}
          status={tableStatus}
          errorMessage={table.error?.message}
          onRetry={table.onRetry}
          emptyMessage={tableReason ?? 'No hay productos que coincidan con el filtro.'}
          toolbar={(
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
                Buscar producto
                <input
                  type="search"
                  value={text}
                  data-products-search="true"
                  onChange={(event) => onTextChange(event.target.value)}
                  placeholder="Clave, modelo o descripción"
                  className="w-60 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
                Estatus
                <select
                  value={status}
                  data-products-status-filter="true"
                  onChange={(event) => onStatusChange(event.target.value as ProductCommercialStatus | '')}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm"
                >
                  {STATUS_OPTIONS.map((option) => (
                    <option key={option.id || 'all'} value={option.id}>{option.label}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
                Mostrar
                <select
                  value={filter}
                  data-products-attention-filter="true"
                  onChange={(event) => onFilterChange(event.target.value as ProductFilter)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm"
                >
                  {DIRECTORY_FILTERS.map((option) => (
                    <option key={option.id} value={option.id}>{option.label}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
                Ordenar por
                <select
                  value={sort}
                  data-products-sort="true"
                  onChange={(event) => onSortChange(event.target.value as ProductSort)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm"
                >
                  {DIRECTORY_SORTS.map((option) => (
                    <option key={option.id} value={option.id}>{option.label}</option>
                  ))}
                </select>
              </label>

              <ListExportButton<ProductsExportResponse>
                kind="productos"
                load={loadExport}
                write={writeExport ?? downloadProducts}
              />
            </div>
          )}
          footer={tableData?.page && (tableData.page.hasMore || offset > 0) ? (
            <Pager offset={offset} limit={DIRECTORY_PAGE_SIZE} total={tableData.page.total} hasMore={tableData.page.hasMore} onChange={onOffsetChange} />
          ) : null}
        >
          {tableData?.page
            ? <ProductsDirectoryTable rows={tableData.page.rows} evaluation={tableData.declineEvaluation} period={period} />
            : null}
        </MyDayBlock>
      </div>
    </main>
  )
}
