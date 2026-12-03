// CU-001B: the only server calls of "Clientes". It reads GET /api/customers (directory) and
// GET /api/customers/:id (ficha); it never reads the /api/data/* datasets. authenticatedFetch sends the
// session cookie and, on 401, sends the user back to the login screen.

import {
  authenticatedFetch,
} from '../../../shared/http/authenticatedFetch'

import type {
  CustomerDirectoryRequest,
  CustomerDirectoryResponse,
  CustomerFichaResponse,
  CustomersView,
} from './customersTypes'

export class CustomersApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'CustomersApiError'
    this.status = status
  }
}

type QueryValue = string | number | null | undefined

/** Path plus query string; empty values are left out. */
export function customersPath(path: string, params: Record<string, QueryValue> = {}): string {
  const query = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') {
      query.set(key, String(value))
    }
  }

  const text = query.toString()

  return text ? `${path}?${text}` : path
}

export const CUSTOMER_NOT_FOUND_MESSAGE =
  'No encontramos este cliente en las marcas de tu vista. Puede no tener venta en ellas o estar fuera de tu alcance.'

/** The message the screen shows for a failed call; 404 and 403 are explained, never a bare status. */
export function customersErrorMessage(status: number, serverMessage: string | null): string {
  if (status === 404) {
    return CUSTOMER_NOT_FOUND_MESSAGE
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

    throw new CustomersApiError(response.status, customersErrorMessage(response.status, serverMessage))
  }

  return payload as T
}

/** The view is sent only when it is "all" (the server default is "mine"). */
const viewParam = (view: CustomersView) => (view === 'all' ? 'all' : undefined)

export function directoryPath(request: CustomerDirectoryRequest): string {
  return customersPath('/api/customers', {
    view: viewParam(request.view),
    period: request.period,
    sections: request.sections.join(','),
    q: request.q?.trim(),
    filter: request.filter && request.filter !== 'all' ? request.filter : undefined,
    sort: request.sort === 'revenue' ? undefined : request.sort,
    dir: request.dir === 'asc' ? 'asc' : undefined,
    limit: request.limit,
    offset: request.offset || undefined,
  })
}

export function loadCustomerDirectory(
  request: CustomerDirectoryRequest,
  signal?: AbortSignal,
): Promise<CustomerDirectoryResponse> {
  return requestJson(directoryPath(request), signal)
}

export function fichaPath(
  customerId: string,
  { view, period, brand }: { view: CustomersView, period?: string | null, brand?: string | null },
): string {
  return customersPath(`/api/customers/${encodeURIComponent(customerId)}`, {
    view: viewParam(view),
    period,
    brand,
  })
}

export function loadCustomerFicha(
  customerId: string,
  options: { view: CustomersView, period?: string | null, brand?: string | null },
  signal?: AbortSignal,
): Promise<CustomerFichaResponse> {
  return requestJson(fichaPath(customerId, options), signal)
}
