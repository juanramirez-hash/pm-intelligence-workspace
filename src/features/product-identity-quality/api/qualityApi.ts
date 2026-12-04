// PR-001C: the only server calls of "Calidad de producto": GET /api/data-quality/products (the gate, the coverage and a page of the
// exceptions) and its export. It never reads the /api/data/* datasets. authenticatedFetch sends the session cookie and, on 401, sends the
// user back to the login screen.

import {
  authenticatedFetch,
} from '../../../shared/http/authenticatedFetch'

import type {
  QualityExportResponse,
  QualityRequest,
  QualityResponse,
} from './qualityTypes'

export class QualityApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'QualityApiError'
    this.status = status
  }
}

/** The message the screen shows for a failed call; 403 is explained, never a bare status. */
export function qualityErrorMessage(status: number, serverMessage: string | null): string {
  if (status === 403) {
    return 'Calidad de producto es solo para administradores y gerentes con acceso al Centro de datos.'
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

    throw new QualityApiError(response.status, qualityErrorMessage(response.status, serverMessage))
  }

  return payload as T
}

/** Path plus query string; empty values are left out. */
export function qualityPath(path: string, params: Record<string, string | number | null | undefined> = {}): string {
  const query = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') {
      query.set(key, String(value))
    }
  }

  const text = query.toString()

  return text ? `${path}?${text}` : path
}

export const QUALITY_PATH = '/api/data-quality/products'

export const reportPath = (request: QualityRequest): string =>
  qualityPath(QUALITY_PATH, { reason: request.reason, limit: request.limit, offset: request.offset || undefined })

export const exportPath = (request: Pick<QualityRequest, 'reason'>): string =>
  qualityPath(`${QUALITY_PATH}/export`, { reason: request.reason })

export function loadQualityReport(request: QualityRequest, signal?: AbortSignal): Promise<QualityResponse> {
  return requestJson(reportPath(request), signal)
}

export function loadQualityExport(request: Pick<QualityRequest, 'reason'>, signal?: AbortSignal): Promise<QualityExportResponse> {
  return requestJson(exportPath(request), signal)
}
