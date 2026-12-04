// PR-001B: the only server calls of "Productos". It reads GET /api/products (directory), GET /api/products/:itemKey (ficha) and
// GET /api/products/export (Excel); it never reads the /api/data/* datasets. authenticatedFetch sends the session cookie and, on 401,
// sends the user back to the login screen.

import {
  authenticatedFetch,
} from '../../../shared/http/authenticatedFetch'

import type {
  ProductDirectoryRequest,
  ProductDirectoryResponse,
  ProductFichaResponse,
  ProductsExportResponse,
  ProductsView,
} from './productsTypes'

export class ProductsApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ProductsApiError'
    this.status = status
  }
}

type QueryValue = string | number | null | undefined

/** Path plus query string; empty values are left out. */
export function productsPath(path: string, params: Record<string, QueryValue> = {}): string {
  const query = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') {
      query.set(key, String(value))
    }
  }

  const text = query.toString()

  return text ? `${path}?${text}` : path
}

export const PRODUCT_NOT_FOUND_MESSAGE =
  'No encontramos este producto en las marcas de tu vista. Puede no tener venta ni existencia en ellas o estar fuera de tu alcance.'

/** The message the screen shows for a failed call; 404 and 403 are explained, never a bare status. */
export function productsErrorMessage(status: number, serverMessage: string | null): string {
  if (status === 404) {
    return PRODUCT_NOT_FOUND_MESSAGE
  }

  if (status === 403) {
    return serverMessage ?? 'No tienes acceso a esta vista o a esta marca.'
  }

  return serverMessage ?? `La consulta respondió ${status}`
}

async function requestJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await authenticatedFetch(path, {
    headers: { Accept: 'application/json' },
    signal,
  })
  const payload: unknown = await response.json().catch(() => null)

  if (!response.ok) {
    const serverMessage =
      payload &&
      typeof payload === 'object' &&
      'error' in payload &&
      typeof payload.error === 'string'
        ? payload.error
        : null

    throw new ProductsApiError(response.status, productsErrorMessage(response.status, serverMessage))
  }

  return payload as T
}

/** The view is sent only when it is "all" (the server default is "mine"). */
const viewParam = (view: ProductsView) => (view === 'all' ? 'all' : undefined)

/** The filters of the directory and of its Excel (the same, so the file is the list on the screen). */
function filterParams(request: Pick<ProductDirectoryRequest, 'view' | 'period' | 'q' | 'status' | 'filter' | 'sort' | 'dir'>) {
  return {
    view: viewParam(request.view),
    period: request.period,
    q: request.q?.trim(),
    status: request.status,
    filter: request.filter && request.filter !== 'all' ? request.filter : undefined,
    sort: request.sort === 'revenue' ? undefined : request.sort,
    dir: request.dir === 'asc' ? 'asc' : undefined,
  }
}

export function directoryPath(request: ProductDirectoryRequest): string {
  return productsPath('/api/products', {
    ...filterParams(request),
    sections: request.sections.join(','),
    limit: request.limit,
    offset: request.offset || undefined,
  })
}

export function loadProductDirectory(
  request: ProductDirectoryRequest,
  signal?: AbortSignal,
): Promise<ProductDirectoryResponse> {
  return requestJson(directoryPath(request), signal)
}

export function exportPath(request: Pick<ProductDirectoryRequest, 'view' | 'period' | 'q' | 'status' | 'filter' | 'sort' | 'dir'>): string {
  return productsPath('/api/products/export', filterParams(request))
}

export function loadProductsExport(
  request: Pick<ProductDirectoryRequest, 'view' | 'period' | 'q' | 'status' | 'filter' | 'sort' | 'dir'>,
  signal?: AbortSignal,
): Promise<ProductsExportResponse> {
  return requestJson(exportPath(request), signal)
}

export function fichaPath(
  itemKey: string,
  { view, period }: { view: ProductsView, period?: string | null },
): string {
  // SALES::BRAND::NAME and AMBIGUOUS::… keys travel encoded in the path.
  return productsPath(`/api/products/${encodeURIComponent(itemKey)}`, {
    view: viewParam(view),
    period,
  })
}

export function loadProductFicha(
  itemKey: string,
  options: { view: ProductsView, period?: string | null },
  signal?: AbortSignal,
): Promise<ProductFichaResponse> {
  return requestJson(fichaPath(itemKey, options), signal)
}
