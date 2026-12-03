// CU-001B: "Clientes" directory (/customers), served by GET /api/customers. The route has no datasets: it
// never downloads /api/data/* (not sales, not customers, not products). Mis clientes / Todos is the same
// shared view as Mi día, Marcas and Pronóstico (usePortfolioView): "Todos" only with team-wide scope.
//
// Two calls, each with its own loading and error: the indicators and the Top 10 of the period (they change
// with the view and the period only) and the table (search, filter, order and page). The screen itself is
// CustomersDirectoryView; this page only owns the state and the calls.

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
  loadCustomerDirectory,
} from '../api/customersApi'

import type {
  CustomerDirectoryResponse,
  CustomerFilter,
  CustomerSort,
  CustomersView,
} from '../api/customersTypes'

import {
  CustomersDirectoryView,
} from '../components/CustomersDirectoryView'

import {
  directoryRequests,
} from '../format/customersFormat'

export function CustomerDirectoryPage() {
  const { user } = useAuth()
  const canViewAll = user.scope === 'all'
  const [view, changeView] = usePortfolioView(canViewAll)
  const [period, setPeriod] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<CustomerFilter>('all')
  const [sort, setSort] = useState<CustomerSort>('revenue')
  const [offset, setOffset] = useState(0)

  // The search applies when the user stops typing.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(text)
      setOffset(0)
    }, 300)

    return () => clearTimeout(timer)
  }, [text])

  const requests = directoryRequests({ view, period, query, filter, sort, offset })
  const summary = useMyDayBlock<CustomerDirectoryResponse>(
    `summary|${view}|${period ?? ''}`,
    (signal) => loadCustomerDirectory(requests.summary, signal),
  )
  const table = useMyDayBlock<CustomerDirectoryResponse>(
    `table|${view}|${period ?? ''}|${query}|${filter}|${sort}|${offset}`,
    (signal) => loadCustomerDirectory(requests.table, signal),
  )

  return (
    <CustomersDirectoryView
      view={view}
      canViewAll={canViewAll}
      period={period}
      text={text}
      filter={filter}
      sort={sort}
      offset={offset}
      summary={{ status: summary.status, data: summary.data, error: summary.error, onRetry: summary.reload }}
      table={{ status: table.status, data: table.data, error: table.error, onRetry: table.reload }}
      onViewChange={(next: CustomersView) => { changeView(next); setOffset(0) }}
      onPeriodChange={(next) => { setPeriod(next); setOffset(0) }}
      onTextChange={setText}
      onFilterChange={(next) => { setFilter(next); setOffset(0) }}
      onSortChange={(next) => { setSort(next); setOffset(0) }}
      onOffsetChange={setOffset}
    />
  )
}
