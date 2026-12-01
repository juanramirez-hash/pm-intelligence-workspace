// MB-003: the server calls of the brand "Inteligencia": it reads
// /api/brands/:brand/intelligence and "Crear acción" writes /api/actions. It
// never reads the /api/data/* datasets. authenticatedFetch sends the session
// cookie and, on 401, sends the user back to the login screen.

import {
  authenticatedFetch,
} from '../../../shared/http/authenticatedFetch'

import type {
  BrandIntelligenceResponse,
  CreateActionBody,
  CreateActionResult,
} from './insightsTypes'

export class InsightsApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'InsightsApiError'
    this.status = status
  }
}

/** Path of the intelligence of a brand, with the period when there is one. */
export function intelligencePath(brand: string, period: string | null): string {
  const base = `/api/brands/${encodeURIComponent(brand)}/intelligence`

  return period ? `${base}?period=${encodeURIComponent(period)}` : base
}

function errorMessage(status: number, payload: unknown, fallback: string): string {
  if (
    payload &&
    typeof payload === 'object' &&
    'error' in payload &&
    typeof payload.error === 'string'
  ) {
    return payload.error
  }

  if (status === 403) {
    return 'No tienes permiso para esta operación.'
  }

  return fallback
}

export async function loadBrandIntelligence(
  brand: string,
  period: string | null,
  signal?: AbortSignal,
): Promise<BrandIntelligenceResponse> {
  const response = await authenticatedFetch(intelligencePath(brand, period), {
    headers: { Accept: 'application/json' },
    signal,
  })
  const payload: unknown = await response.json().catch(() => null)

  if (!response.ok) {
    throw new InsightsApiError(
      response.status,
      response.status === 404
        ? 'Marca no encontrada'
        : errorMessage(response.status, payload, `La consulta respondió ${response.status}`),
    )
  }

  return payload as BrandIntelligenceResponse
}

/**
 * "Crear acción": sends the action of the plan to the Actions of the PM. The
 * server answers 201 when it creates it and 200 when an open action of the same
 * rule and brand already exists (it does not duplicate). The owner is the PM of
 * the brand: 409 when the brand has no active PM or has several.
 */
export async function createRuleAction(body: CreateActionBody): Promise<CreateActionResult> {
  const response = await authenticatedFetch('/api/actions', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload: unknown = await response.json().catch(() => null)

  if (!response.ok) {
    throw new InsightsApiError(
      response.status,
      errorMessage(response.status, payload, 'No se pudo crear la acción.'),
    )
  }

  const result = (payload ?? {}) as { created?: boolean, actionId?: string | number }

  return {
    kind: result.created === false ? 'exists' : 'created',
    actionId: String(result.actionId ?? ''),
  }
}
