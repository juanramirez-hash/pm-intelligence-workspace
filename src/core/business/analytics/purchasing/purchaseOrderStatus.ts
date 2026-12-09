// IC-001A: the ONE rule of "purchase order open" (browser copy). A whitelist, never a blacklist: a status that is not listed
// does not count (Fully Billed, Pending Bill, Closed, ...).
//   - "por recibir": the goods have not arrived (or only partly). The only statuses that can be overdue.
//   - "por aprobar": waiting for the supervisor. Shown APART, never added to "por recibir" and never overdue.
//
// The server keeps its own copy in server/services/purchaseOrderStatusRules.js; tests/architecture/purchaseOrderStatusParity.test.ts
// fails if the two copies differ. Statuses are compared normalized (trimmed, repeated spaces collapsed, upper case).

export const PURCHASE_ORDER_RECEIVABLE_STATUSES = [
  'PENDING RECEIPT',
  'PARTIALLY RECEIVED',
  'PENDING BILLING/PARTIALLY RECEIVED',
] as const

export const PURCHASE_ORDER_APPROVAL_STATUSES = [
  'PENDING SUPERVISOR APPROVAL',
] as const

export function normalizePurchaseOrderStatus(
  status: string | null | undefined,
): string {
  return (
    status
      ?.trim()
      .replace(/\s+/g, ' ')
      .toUpperCase() ??
    ''
  )
}

/** True when the purchase order is still to be received (open, and the only one that can be overdue). */
export function isReceivablePurchaseOrderStatus(
  status: string | null | undefined,
): boolean {
  return (PURCHASE_ORDER_RECEIVABLE_STATUSES as readonly string[]).includes(
    normalizePurchaseOrderStatus(status),
  )
}

/** True when the purchase order waits for the supervisor ("por aprobar"): counted apart, not open for receiving. */
export function isApprovalPendingPurchaseOrderStatus(
  status: string | null | undefined,
): boolean {
  return (PURCHASE_ORDER_APPROVAL_STATUSES as readonly string[]).includes(
    normalizePurchaseOrderStatus(status),
  )
}
