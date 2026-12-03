// CU-001B: the Clientes directory as a presentational view: header (Mis clientes / Todos and period), the
// indicators, the Top 10 and the table with its search, filter, order and pager. The page
// (CustomerDirectoryPage) owns the state and the two calls; the tests render this view with sample answers.

import {
  declineNote,
  variationNote,
} from '../../../shared/calendar/calendarText'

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
  CustomerDirectoryResponse,
  CustomerFilter,
  CustomerSort,
  CustomersView,
} from '../api/customersTypes'

import {
  topLineOfRow,
  DIRECTORY_FILTERS,
  DIRECTORY_PAGE_SIZE,
  DIRECTORY_SORTS,
  ATTENTION_NOTE,
  EXCLUDED_NOTE,
  UNIVERSE_NOTE,
  customersReasonMessage,
  universeText,
} from '../format/customersFormat'

import {
  CustomersDirectoryTable,
  CustomersKpis,
  TopCustomersTable,
} from './CustomersDirectoryParts'

export interface DirectoryCall {
  status: 'loading' | 'error' | 'success'
  data: CustomerDirectoryResponse | null
  error: Error | null
  onRetry: () => void
}

export interface CustomersDirectoryViewProps {
  view: CustomersView
  canViewAll: boolean
  period: string | null
  text: string
  filter: CustomerFilter
  sort: CustomerSort
  offset: number
  // The indicators and the Top 10 (view and period) and the table (search, filter, order and page).
  summary: DirectoryCall
  table: DirectoryCall
  onViewChange: (view: CustomersView) => void
  onPeriodChange: (period: string) => void
  onTextChange: (text: string) => void
  onFilterChange: (filter: CustomerFilter) => void
  onSortChange: (sort: CustomerSort) => void
  onOffsetChange: (offset: number) => void
}

export function CustomersDirectoryView({
  view,
  canViewAll,
  period,
  text,
  filter,
  sort,
  offset,
  summary,
  table,
  onViewChange,
  onPeriodChange,
  onTextChange,
  onFilterChange,
  onSortChange,
  onOffsetChange,
}: CustomersDirectoryViewProps) {
  const summaryData = summary.data
  const tableData = table.data
  // The first answer that brings them tells the periods and the cutoff.
  const head = summaryData ?? tableData
  const periods = head?.periods ?? []

  const summaryReason = customersReasonMessage(summaryData?.reason)
  const summaryStatus: MyDayBlockStatus = summary.status === 'success'
    ? (summaryData?.kpis ? 'ready' : 'empty')
    : summary.status
  const top = summaryData?.top10 ?? []
  const topStatus: MyDayBlockStatus = summaryStatus === 'ready' && top.length === 0 ? 'empty' : summaryStatus
  const tableReason = customersReasonMessage(tableData?.reason)
  const tableStatus: MyDayBlockStatus = table.status === 'success'
    ? (tableData?.page?.rows.length ? 'ready' : 'empty')
    : table.status
  const evaluation = summaryData?.declineEvaluation ?? tableData?.declineEvaluation

  return (
    <main className="min-h-screen bg-slate-50">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-5 py-6 sm:px-8 lg:px-10">
        <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#F58220]">
              Mi trabajo
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">
              Clientes
            </h1>
            {head ? (
              <p data-customers-cutoff="true" className="mt-1 text-sm text-slate-600">
                Datos al corte: <strong className="font-semibold text-slate-900">{formatDate(head.dataCutoff)}</strong>
                {universeText(summaryData?.kpis?.customers) ? ` · ${universeText(summaryData?.kpis?.customers)}` : ''}
                {tableData?.page && (filter !== 'all' || text.trim() !== '') ? ` · ${formatInteger(tableData.page.total)} en este filtro` : ''}
              </p>
            ) : null}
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
          subtitle={view === 'all' ? 'Todos los clientes' : 'Mis clientes (venta en mis marcas)'}
          warnings={[summaryReason, declineNote(evaluation)]}
          status={summaryStatus}
          errorMessage={summary.error?.message}
          onRetry={summary.onRetry}
          emptyMessage={summaryReason ?? 'No hay clientes con venta para este periodo.'}
        >
          {summaryData?.kpis ? <CustomersKpis kpis={summaryData.kpis} evaluation={summaryData.declineEvaluation} /> : null}
        </MyDayBlock>

        <MyDayBlock
          title="Top 10 del periodo"
          subtitle={summaryData?.kpis ? `${formatInteger(top.length)} clientes` : undefined}
          note="Los 10 clientes con más venta del periodo, sin cuentas excluidas."
          status={topStatus}
          errorMessage={summary.error?.message}
          onRetry={summary.onRetry}
          emptyMessage="No hay clientes con venta en este periodo."
        >
          <div data-customers-top10="true">
            <TopCustomersTable
              rows={top.map(topLineOfRow)}
              evaluation={summaryData?.declineEvaluation}
              period={period}
              showBrands
            />
          </div>
        </MyDayBlock>

        <MyDayBlock
          title="Directorio de clientes"
          subtitle={tableData?.page ? `${formatInteger(tableData.page.total)} clientes` : undefined}
          note={`${UNIVERSE_NOTE} ${ATTENTION_NOTE} ${EXCLUDED_NOTE}`}
          warnings={[tableReason, variationNote(tableData?.declineEvaluation)]}
          status={tableStatus}
          errorMessage={table.error?.message}
          onRetry={table.onRetry}
          emptyMessage={tableReason ?? 'No hay clientes que coincidan con el filtro.'}
          toolbar={(
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
                Buscar cliente
                <input
                  type="search"
                  value={text}
                  onChange={(event) => onTextChange(event.target.value)}
                  placeholder="Código o nombre"
                  className="w-56 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
                Mostrar
                <select
                  value={filter}
                  data-customers-attention-filter="true"
                  onChange={(event) => onFilterChange(event.target.value as CustomerFilter)}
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
                  data-customers-sort="true"
                  onChange={(event) => onSortChange(event.target.value as CustomerSort)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm"
                >
                  {DIRECTORY_SORTS.map((option) => (
                    <option key={option.id} value={option.id}>{option.label}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
          footer={tableData?.page && (tableData.page.hasMore || offset > 0) ? (
            <Pager offset={offset} limit={DIRECTORY_PAGE_SIZE} total={tableData.page.total} hasMore={tableData.page.hasMore} onChange={onOffsetChange} />
          ) : null}
        >
          {tableData?.page
            ? <CustomersDirectoryTable rows={tableData.page.rows} evaluation={tableData.declineEvaluation} period={period} />
            : null}
        </MyDayBlock>
      </div>
    </main>
  )
}
