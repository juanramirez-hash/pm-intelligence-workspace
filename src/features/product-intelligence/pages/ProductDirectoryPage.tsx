// PR-001B: "Productos" directory (/products), served by GET /api/products. The route has no datasets: it never downloads /api/data/*
// (not sales, not products, not customers, not inventory). Mis marcas / Todas is the same shared view as Mi día, Marcas, Pronóstico and
// Clientes (usePortfolioView): "Todas" only with team-wide scope.
//
// Two calls, each with its own loading and error: the indicators and the Top 10 of the period (they change with the view and the period
// only) and the table (search, status, filter, order and page). The screen itself is ProductsDirectoryView; this page only owns the state
// and the calls.

import {
  useEffect,
  useState,
} from 'react'

import {
  useAuth,
} from '../../auth/useAuth'

import {
  usePortfolioView,
} from '../../../shared/portfolioView/usePortfolioView'

import {
  useMyDayBlock,
} from '../../my-day/hooks/useMyDayBlock'

import {
  loadProductDirectory,
  loadProductsExport,
} from '../api/productsApi'

import type {
  ProductCommercialStatus,
  ProductDirectoryResponse,
  ProductFilter,
  ProductSort,
  ProductsView,
} from '../api/productsTypes'

import {
  ProductsDirectoryView,
} from '../components/ProductsDirectoryView'

import {
  directoryRequests,
  exportRequestOf,
  type DirectoryState,
} from '../format/productsFormat'

export function ProductDirectoryPage() {
  const { user } = useAuth()
  const canViewAll = user.scope === 'all'
  const [view, changeView] = usePortfolioView(canViewAll)
  const [period, setPeriod] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<ProductCommercialStatus | ''>('')
  const [filter, setFilter] = useState<ProductFilter>('all')
  const [sort, setSort] = useState<ProductSort>('revenue')
  const [offset, setOffset] = useState(0)

  // The search applies when the user stops typing.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(text)
      setOffset(0)
    }, 300)

    return () => clearTimeout(timer)
  }, [text])

  const state: DirectoryState = { view, period, query, status, filter, sort, offset }
  const requests = directoryRequests(state)
  const summary = useMyDayBlock<ProductDirectoryResponse>(
    `summary|${view}|${period ?? ''}`,
    (signal) => loadProductDirectory(requests.summary, signal),
  )
  const table = useMyDayBlock<ProductDirectoryResponse>(
    `table|${view}|${period ?? ''}|${query}|${status}|${filter}|${sort}|${offset}`,
    (signal) => loadProductDirectory(requests.table, signal),
  )

  return (
    <ProductsDirectoryView
      view={view}
      canViewAll={canViewAll}
      period={period}
      text={text}
      status={status}
      filter={filter}
      sort={sort}
      offset={offset}
      summary={{ status: summary.status, data: summary.data, error: summary.error, onRetry: summary.reload }}
      table={{ status: table.status, data: table.data, error: table.error, onRetry: table.reload }}
      onViewChange={(next: ProductsView) => { changeView(next); setOffset(0) }}
      onPeriodChange={(next) => { setPeriod(next); setOffset(0) }}
      onTextChange={setText}
      onStatusChange={(next) => { setStatus(next); setOffset(0) }}
      onFilterChange={(next) => { setFilter(next); setOffset(0) }}
      onSortChange={(next) => { setSort(next); setOffset(0) }}
      onOffsetChange={setOffset}
      loadExport={() => loadProductsExport(exportRequestOf(state))}
    />
  )
}
