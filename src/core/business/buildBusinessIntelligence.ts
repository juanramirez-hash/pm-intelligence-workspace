import type {
  NormalizedSalesRow,
} from '../../features/data-center/importers/sales/salesTypes'

import type {
  NormalizedProductMasterRow,
} from '../../features/data-center/importers/products/productMasterTypes'

import type {
  NormalizedCustomerMasterRow,
} from '../../features/data-center/importers/customers/customerMasterTypes'

import type {
  NormalizedInventoryRow,
} from '../../features/data-center/importers/inventory/inventoryTypes'

import type {
  NormalizedPurchaseOrderRow,
} from '../../features/data-center/importers/purchases/purchaseOrderTypes'

import type {
  NormalizedPurchaseRequestRow,
} from '../../features/data-center/importers/purchase-requests/purchaseRequestTypes'

import type {
  NormalizedProjectRow,
} from '../../features/data-center/importers/projects/projectTypes'

import type {
  NormalizedProjectBillingRow,
} from '../../features/data-center/importers/project-billings/projectBillingTypes'

import type {
  NormalizedExchangeRateRow,
} from '../../features/data-center/importers/exchange-rates/exchangeRateTypes'

import type {
  NormalizedPricingRow,
} from '../../features/data-center/importers/pricing/pricingTypes'

import type {
  BusinessIntelligenceModel,
} from './businessIntelligenceModel'

import type {
  BusinessBrandTargetInput,
} from './targets'

import {
  buildBusinessDataModel,
} from './builders'

import {
  BusinessRepository,
} from './repository'

export interface BuildBusinessIntelligenceOptions {
  brandTargets?: readonly BusinessBrandTargetInput[]
  productMaster?: readonly NormalizedProductMasterRow[]
  customerMaster?: readonly NormalizedCustomerMasterRow[]
  inventory?: readonly NormalizedInventoryRow[]
  purchaseOrders?: readonly NormalizedPurchaseOrderRow[]
  purchaseRequests?: readonly NormalizedPurchaseRequestRow[]
  projects?: readonly NormalizedProjectRow[]
  projectBillings?: readonly NormalizedProjectBillingRow[]
  exchangeRates?: readonly NormalizedExchangeRateRow[]
  prices?: readonly NormalizedPricingRow[]
  // SEC-003D: the sales came with the gross profit hidden (no cost access).
  salesCostHidden?: boolean
  // C-001B: periods with sales whose rows were not sent (the demand of Compras is a window).
  knownPeriodIds?: readonly string[]
}

export function buildBusinessIntelligence(
  rows: NormalizedSalesRow[],
  options: BuildBusinessIntelligenceOptions = {},
): BusinessIntelligenceModel {
  const data =
    buildBusinessDataModel(
      rows,
      {
        brandTargets:
          options.brandTargets,
                productMaster:
          options.productMaster,

        customerMaster:
          options.customerMaster,

        inventory:
          options.inventory,
        purchaseOrders:
          options.purchaseOrders,
        purchaseRequests:
          options.purchaseRequests,
        projects:
          options.projects,
        projectBillings:
          options.projectBillings,
        exchangeRates:
          options.exchangeRates,
        prices:
          options.prices,
        knownPeriodIds:
          options.knownPeriodIds,
      },
    )

  const repository =
    new BusinessRepository(
      data,
      {
        salesCostHidden:
          options.salesCostHidden,
      },
    )

  // C-001A: the metrics, the customer and brand intelligence and the insights are not built any
  // more: no screen reads them (the brand list of Configuración comes from GET /api/settings/brands).
  return {
    generatedAt:
      data.generatedAt,

    data,

    repository,
  }
}