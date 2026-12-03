// CU-001B: customer ficha (/customers/:customerId), served by GET /api/customers/:id. The route has no
// datasets: it never downloads /api/data/*. The links that arrive today keep working: the global search
// (/customers/:id), "Clientes que impulsan la venta" and the product ficha (?brand=BRAND). The brand
// (?brand=) and the period (?period=) live in the URL; the view (Mis clientes / Todos) is the shared one.
//
// A customer without sales in the brands of the view is a 404 of the server: the screen says so in plain
// words (and, for a user who can see "Todos", where to look) instead of a bare status.

import {
  useCallback,
} from 'react'

import {
  Link,
  useParams,
  useSearchParams,
} from 'react-router-dom'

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
  CustomersApiError,
  loadCustomerFicha,
} from '../api/customersApi'

import type {
  CustomerFichaResponse,
  CustomersView,
} from '../api/customersTypes'

import {
  CustomerFichaView,
} from '../components/CustomerFichaView'

/** The panel of a ficha that cannot be shown (404, 403, error): a message and the way back. */
export function CustomerUnavailable({
  customerId,
  message,
  notFound,
  canSwitchToAll,
  onSwitchToAll,
  onRetry,
}: {
  customerId: string | null
  message: string
  notFound: boolean
  // A user with team-wide scope who is looking at "Mis clientes" may find the customer in "Todos".
  canSwitchToAll: boolean
  onSwitchToAll: () => void
  onRetry?: () => void
}) {
  return (
    <main className="min-h-screen bg-slate-50 p-10" data-customer-unavailable={notFound ? 'not-found' : 'error'}>
      <h1 className="text-2xl font-semibold text-slate-950">
        Ficha de cliente no disponible
      </h1>
      <p role="alert" className="mt-3 max-w-2xl text-slate-600">
        {customerId ? `${customerId}: ` : ''}{message}
      </p>

      <div className="mt-6 flex flex-wrap items-center gap-4">
        {notFound && canSwitchToAll ? (
          <button
            type="button"
            data-customer-switch-all="true"
            onClick={onSwitchToAll}
            className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Buscar en Todos los clientes
          </button>
        ) : null}

        {!notFound && onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Reintentar
          </button>
        ) : null}

        <Link className="font-semibold text-sky-700" to="/customers">
          Volver al directorio de clientes
        </Link>
      </div>
    </main>
  )
}

export function CustomerIntelligencePage() {
  const { user } = useAuth()
  const { customerId = null } = useParams<{ customerId: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const canViewAll = user.scope === 'all'
  const [view, changeView] = usePortfolioView(canViewAll)
  const brand = searchParams.get('brand')
  const period = searchParams.get('period')

  const block = useMyDayBlock<CustomerFichaResponse>(
    customerId === null ? null : `${customerId}|${view}|${brand ?? ''}|${period ?? ''}`,
    (signal) => loadCustomerFicha(customerId ?? '', { view, period, brand }, signal),
  )

  const setParam = useCallback((name: 'brand' | 'period', value: string) => {
    const next = new URLSearchParams(searchParams)

    if (value) {
      next.set(name, value)
    } else {
      next.delete(name)
    }

    setSearchParams(next)
  }, [searchParams, setSearchParams])

  if (block.status === 'error') {
    const status = block.error instanceof CustomersApiError ? block.error.status : null

    return (
      <CustomerUnavailable
        customerId={customerId}
        message={block.error?.message ?? 'No se pudo cargar la ficha del cliente.'}
        notFound={status === 404}
        canSwitchToAll={canViewAll && view === 'mine'}
        onSwitchToAll={() => changeView('all' satisfies CustomersView)}
        onRetry={block.reload}
      />
    )
  }

  if (!block.data) {
    return (
      <main className="min-h-screen bg-slate-50 p-10">
        <p data-customer-loading="true" className="text-sm text-slate-500">Cargando la ficha del cliente…</p>
      </main>
    )
  }

  return (
    <CustomerFichaView
      data={block.data}
      view={view}
      canViewAll={canViewAll}
      canWrite={user.writeAccess}
      onViewChange={changeView}
      onBrandChange={(next) => setParam('brand', next)}
      onPeriodChange={(next) => setParam('period', next)}
    />
  )
}
