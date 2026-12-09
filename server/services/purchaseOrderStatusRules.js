// IC-001A: the ONE rule of "purchase order open" for the whole app (Compras, Inventario, Forecast, Mi día, ficha de producto).
//
// A whitelist, never a blacklist: a status that is not listed here does not count (Fully Billed, Pending Bill, Closed, ...).
//   - "por recibir": the goods have not arrived (or only partly). The only statuses that can be overdue.
//   - "por aprobar": waiting for the supervisor. Shown APART, never added to "por recibir" and never overdue.
//
// The statuses are compared normalized (trimmed, repeated spaces collapsed, upper case). The browser keeps its own copy of
// these lists in src/core/business/analytics/purchasing/purchaseOrderStatus.ts; tests/architecture/purchaseOrderStatusParity.test.ts
// fails if the two copies differ.

export const PURCHASE_ORDER_RECEIVABLE_STATUSES = Object.freeze([
  'PENDING RECEIPT',
  'PARTIALLY RECEIVED',
  'PENDING BILLING/PARTIALLY RECEIVED',
])

export const PURCHASE_ORDER_APPROVAL_STATUSES = Object.freeze([
  'PENDING SUPERVISOR APPROVAL',
])

/** A status as the rule compares it: trimmed, spaces collapsed, upper case. Empty when there is none. */
export function normalizePurchaseOrderStatus(status) {
  return String(status ?? '').trim().replace(/\s+/g, ' ').toUpperCase()
}

export const isReceivablePurchaseOrderStatus = (status) =>
  PURCHASE_ORDER_RECEIVABLE_STATUSES.includes(normalizePurchaseOrderStatus(status))

export const isApprovalPendingPurchaseOrderStatus = (status) =>
  PURCHASE_ORDER_APPROVAL_STATUSES.includes(normalizePurchaseOrderStatus(status))

/** The same normalization in SQL, for a text column: compare it with `= ANY($n::TEXT[])` and one of the lists above. */
export const normalizedPurchaseOrderStatusSql = (column) =>
  `UPPER(REGEXP_REPLACE(BTRIM(COALESCE(${column}, '')), '\\s+', ' ', 'g'))`
