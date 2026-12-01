// MB-003: calls of Configuración > Cuentas excluidas (administrators only):
// /api/settings/excluded-accounts. Accounts that are not customers to recover:
// the manufacturer of a brand and the generic accounts of every brand.

import {
  authenticatedFetch,
} from '../../shared/http/authenticatedFetch'

export interface ExcludedAccount {
  id: string
  // null = every brand (a generic account).
  brandKey: string | null
  brandLabel: string | null
  scope: 'brand' | 'all'
  customerId: string
  customerName: string | null
  note: string | null
  createdAt: string | null
}

export interface ExcludedAccountsResponse {
  ok: true
  accounts: ExcludedAccount[]
  brands: Array<{ brandKey: string, brandLabel: string }>
  limits: { noteMax: number, searchMinimum: number, searchLimit: number }
}

export interface ExcludedCustomerMatch {
  customerId: string
  customerName: string | null
  revenue: number | null
  brands: string[]
}

const BASE = '/api/settings/excluded-accounts'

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

export function loadExcludedAccounts(signal?: AbortSignal): Promise<ExcludedAccountsResponse> {
  return requestJson(BASE, undefined, signal)
}

export function searchExcludedCustomers(
  text: string,
  brandKey: string | null,
  signal?: AbortSignal,
): Promise<{ ok: true, customers: ExcludedCustomerMatch[] }> {
  const query = new URLSearchParams({ q: text })

  if (brandKey) {
    query.set('brand', brandKey)
  }

  return requestJson(`${BASE}/customers?${query.toString()}`, undefined, signal)
}

export function addExcludedAccount(input: {
  brandKey: string | null
  customerId: string
  note: string | null
}): Promise<{ ok: true, account: ExcludedAccount }> {
  return requestJson(BASE, { method: 'POST', body: JSON.stringify(input) })
}

export function updateExcludedAccount(
  id: string,
  input: { brandKey: string | null, note: string | null },
): Promise<{ ok: true, account: ExcludedAccount }> {
  return requestJson(`${BASE}/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(input) })
}

export function removeExcludedAccount(id: string): Promise<{ ok: true, removed: string }> {
  return requestJson(`${BASE}/${encodeURIComponent(id)}`, { method: 'DELETE' })
}
