// IC-001B: calls of Configuración > Objetivos de AGING (administrators only):
// /api/settings/aging-targets. The AGING target per brand and quarter, in MXN.

import {
  authenticatedFetch,
} from '../../shared/http/authenticatedFetch'

export interface AgingTarget {
  quarter: string
  brandKey: string
  brandLabel: string
  targetMxn: number
  updatedAt: string | null
  // Whether the brand matches a brand of the sales and of the latest inventory photo.
  inSales: boolean
  inPhoto: boolean
}

export interface AgingTargetBrand {
  brandKey: string
  brandLabel: string
  inSales: boolean
  inPhoto: boolean
}

export interface AgingTargetsResponse {
  ok: true
  quarter: string
  quarters: string[]
  targets: AgingTarget[]
  brands: AgingTargetBrand[]
}

const BASE = '/api/settings/aging-targets'

async function requestJson<T>(
  path: string,
  init?: RequestInit,
  signal?: AbortSignal,
): Promise<T> {
  const response = await authenticatedFetch(path, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
    },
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
        : `La consulta respondió ${response.status}`

    throw new Error(message)
  }

  return payload as T
}

export function loadAgingTargets(
  quarter: string | null,
  signal?: AbortSignal,
): Promise<AgingTargetsResponse> {
  return requestJson(quarter === null ? BASE : `${BASE}?quarter=${encodeURIComponent(quarter)}`, undefined, signal)
}

export function saveAgingTarget(
  quarter: string,
  brandKey: string,
  targetMxn: number,
): Promise<{ ok: true, created: boolean }> {
  return requestJson(`${BASE}/${encodeURIComponent(quarter)}/${encodeURIComponent(brandKey)}`, {
    method: 'PUT',
    body: JSON.stringify({ targetMxn }),
  })
}

export function removeAgingTarget(quarter: string, brandKey: string): Promise<{ ok: true, removed: string }> {
  return requestJson(`${BASE}/${encodeURIComponent(quarter)}/${encodeURIComponent(brandKey)}`, { method: 'DELETE' })
}
