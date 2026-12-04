// PR-001B: product ficha (/products/:itemKey), served by GET /api/products/:itemKey. The route has no datasets: it never downloads
// /api/data/*. The links that arrive today keep working: the global search (/products/:id), the product of the brand tab, Mi día,
// Inventario, Compras, the customer ficha and the substitutes. The key can be a SALES::BRAND::NAME or AMBIGUOUS::… one (an article that
// is not in the master): it is read from the path and encoded again to ask for it. The period (?period=) lives in the URL; the view
// (Mis marcas / Todas) is the shared one.
//
// A product without sales or stock in the brands of the view is a 404 of the server: the screen says so in plain words (and, for a user
// who can see "Todas", where to look) instead of a bare status.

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
  ProductsApiError,
  loadProductFicha,
} from '../api/productsApi'

import type {
  ProductFichaResponse,
  ProductsView,
} from '../api/productsTypes'

import {
  ProductFichaView,
} from '../components/ProductFichaView'

/** The panel of a ficha that cannot be shown (404, 403, error): a message and the way back. */
export function ProductUnavailable({
  itemKey,
  message,
  notFound,
  canSwitchToAll,
  onSwitchToAll,
  onRetry,
}: {
  itemKey: string | null
  message: string
  notFound: boolean
  // A user with team-wide scope who is looking at "Mis marcas" may find the product in "Todas".
  canSwitchToAll: boolean
  onSwitchToAll: () => void
  onRetry?: () => void
}) {
  return (
    <main className="min-h-screen bg-slate-50 p-10" data-product-unavailable={notFound ? 'not-found' : 'error'}>
      <h1 className="text-2xl font-semibold text-slate-950">
        Ficha de producto no disponible
      </h1>
      <p role="alert" className="mt-3 max-w-2xl text-slate-600">
        {itemKey ? `${itemKey}: ` : ''}{message}
      </p>

      <div className="mt-6 flex flex-wrap items-center gap-4">
        {notFound && canSwitchToAll ? (
          <button
            type="button"
            data-product-switch-all="true"
            onClick={onSwitchToAll}
            className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Buscar en Todas las marcas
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

        <Link className="font-semibold text-sky-700" to="/products">
          Volver al directorio de productos
        </Link>
      </div>
    </main>
  )
}

export function ProductIntelligencePage() {
  const { user } = useAuth()
  const { itemKey = null } = useParams<{ itemKey: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const canViewAll = user.scope === 'all'
  const [view, changeView] = usePortfolioView(canViewAll)
  const period = searchParams.get('period')

  const block = useMyDayBlock<ProductFichaResponse>(
    itemKey === null ? null : `${itemKey}|${view}|${period ?? ''}`,
    (signal) => loadProductFicha(itemKey ?? '', { view, period }, signal),
  )

  const setPeriod = useCallback((value: string) => {
    const next = new URLSearchParams(searchParams)

    if (value) {
      next.set('period', value)
    } else {
      next.delete('period')
    }

    setSearchParams(next)
  }, [searchParams, setSearchParams])

  if (block.status === 'error') {
    const status = block.error instanceof ProductsApiError ? block.error.status : null

    return (
      <ProductUnavailable
        itemKey={itemKey}
        message={block.error?.message ?? 'No se pudo cargar la ficha del producto.'}
        notFound={status === 404}
        canSwitchToAll={canViewAll && view === 'mine'}
        onSwitchToAll={() => changeView('all' satisfies ProductsView)}
        onRetry={block.reload}
      />
    )
  }

  if (!block.data) {
    return (
      <main className="min-h-screen bg-slate-50 p-10">
        <p data-product-loading="true" className="text-sm text-slate-500">
          Cargando la ficha del producto…{view === 'all' ? ' La vista Todas puede tardar unos segundos.' : ''}
        </p>
      </main>
    )
  }

  return (
    <ProductFichaView
      data={block.data}
      view={view}
      canViewAll={canViewAll}
      canWrite={user.writeAccess}
      onViewChange={changeView}
      onPeriodChange={setPeriod}
    />
  )
}
