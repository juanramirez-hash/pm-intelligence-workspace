// C-001A: a screen builds its repository ONLY from the datasets of its route (routeDatasets.ts),
// even when the store holds more because another screen loaded them earlier in the session.
// Without this the same screen would show different things depending on where the user came from
// (Inventario with or without sales in the store: sales mark products with a status and create
// products that only exist in sales, and the inventory catalog reads them).

import type {
  HydratedDatasetId,
} from '../../../data-center/datasets/routeDatasets'

/** The store fields of each dataset, as the loaders leave them when it is NOT loaded. */
const EMPTY_FIELDS: Record<HydratedDatasetId, Record<string, unknown>> = {
  sales: {
    salesSummary: null,
    normalizedSales: [],
    salesCostHidden: false,
    lastImportedFile: null,
    lastImportedAt: null,
  },
  targets: {
    targetSummary: null,
    normalizedTargets: [],
    targetsLastImportedFile: null,
    targetsLastImportedAt: null,
  },
  products: {
    productMasterSummary: null,
    normalizedProductMaster: [],
    productMasterLastImportedFile: null,
    productMasterLastImportedAt: null,
  },
  inventory: {
    inventorySummary: null,
    normalizedInventory: [],
    inventoryLastImportedFile: null,
    inventoryLastImportedAt: null,
  },
  purchases: {
    purchaseOrderSummary: null,
    normalizedPurchaseOrders: [],
    purchaseOrderLastImportedFile: null,
    purchaseOrderLastImportedAt: null,
  },
  'purchase-requests': {
    purchaseRequestSummary: null,
    normalizedPurchaseRequests: [],
    purchaseRequestLastImportedFile: null,
    purchaseRequestLastImportedAt: null,
  },
  projects: {
    projectsSummary: null,
    normalizedProjects: [],
    projectsLastImportedFile: null,
    projectsLastImportedAt: null,
  },
  'project-billings': {
    projectBillingSummary: null,
    normalizedProjectBillings: [],
    projectBillingLastImportedFile: null,
    projectBillingLastImportedAt: null,
  },
  'exchange-rates': {
    exchangeRateSummary: null,
    normalizedExchangeRates: [],
    exchangeRateLastImportedFile: null,
    exchangeRateLastImportedAt: null,
  },
  pricing: {
    pricingSummary: null,
    normalizedPricing: [],
    pricingLastImportedFile: null,
    pricingLastImportedAt: null,
  },
  'purchasing-demand': {
    purchasingDemand: null,
  },
  customers: {
    customerMasterSummary: null,
    normalizedCustomerMaster: [],
    customerMasterLastImportedFile: null,
    customerMasterLastImportedAt: null,
  },
}

export function maskWorkspaceState<State extends object>(
  state: State,
  datasets: readonly HydratedDatasetId[],
): State {
  const masked: Record<string, unknown> = { ...(state as Record<string, unknown>) }

  for (const [id, fields] of Object.entries(EMPTY_FIELDS)) {
    if (!datasets.includes(id as HydratedDatasetId)) {
      Object.assign(masked, fields)
    }
  }

  return masked as State
}
