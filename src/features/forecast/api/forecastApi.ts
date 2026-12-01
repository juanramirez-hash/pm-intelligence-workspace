// MB-002: the only server calls of the Pronóstico screens. They read
// /api/forecast and /api/brands/:brand/forecast, never the /api/data/*
// datasets. authenticatedFetch sends the session cookie and, on 401, sends
// the user back to the login screen.

import {
  authenticatedFetch,
} from '../../../shared/http/authenticatedFetch'

import type {
  BrandForecastResponse,
  ForecastResponse,
  ForecastView,
} from './forecastTypes'

export class ForecastApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ForecastApiError'
    this.status = status
  }
}

/** Path plus query string; empty values are left out. */
export function forecastPath(
  path: string,
  params: Record<string, string | null | undefined> = {},
): string {
  const query = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') {
      query.set(key, value)
    }
  }

  const text = query.toString()

  return text ? `${path}?${text}` : path
}

async function requestJson<T>(
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  const response = await authenticatedFetch(path, {
    headers: { Accept: 'application/json' },
    signal,
  })
  const payload: unknown = await response.json().catch(() => null)

  if (!response.ok) {
    const message =
      payload &&
      typeof payload === 'object' &&
      'error' in payload &&
      typeof payload.error === 'string'
        ? payload.error
        : response.status === 403
          ? 'No tienes acceso a este pronóstico.'
          : response.status === 404
            ? 'Marca no encontrada'
            : `La consulta respondió ${response.status}`

    throw new ForecastApiError(response.status, message)
  }

  return payload as T
}

/** The month close of Mis marcas (default) or Todas. */
export function loadForecast(
  { view, period }: { view: ForecastView, period: string | null },
  signal?: AbortSignal,
): Promise<ForecastResponse> {
  return requestJson(
    forecastPath('/api/forecast', {
      // The server default is view=mine; only view=all is sent.
      view: view === 'all' ? 'all' : undefined,
      period,
    }),
    signal,
  )
}

/** The month close of one brand (tab Pronóstico of the brand page). */
export function loadBrandForecast(
  brand: string,
  period: string | null,
  signal?: AbortSignal,
): Promise<BrandForecastResponse> {
  return requestJson(
    forecastPath(`/api/brands/${encodeURIComponent(brand)}/forecast`, { period }),
    signal,
  )
}
