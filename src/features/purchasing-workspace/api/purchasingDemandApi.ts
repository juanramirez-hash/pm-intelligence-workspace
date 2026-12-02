// C-001B: GET /api/purchasing/item-demand — the sales demand per item for the forecast of Compras,
// aggregated by the server (a window of periods, quantity and revenue only). The browser revalidates
// it with the ETag like every dataset: this call sets no cache mode.

import type {
  PurchasingDemand,
} from '../../../core/business/purchasingDemand/purchasingDemand'

import {
  authenticatedFetch,
} from '../../../shared/http/authenticatedFetch'

export async function loadPurchasingDemand(
  signal?: AbortSignal,
): Promise<PurchasingDemand> {
  const response = await authenticatedFetch(
    '/api/purchasing/item-demand',
    {
      method: 'GET',
      signal,
    },
  )

  const payload = await response.json().catch(() => null)

  if (!response.ok || !payload?.data) {
    throw new Error(
      typeof payload?.error === 'string'
        ? payload.error
        : `Request failed with status ${response.status}`,
    )
  }

  return payload.data as PurchasingDemand
}
