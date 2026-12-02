// C-001B: the sales demand per item that Compras needs for its inventory forecast, as the server
// aggregates it (GET /api/purchasing/item-demand, server/services/purchasingDemandService.js).
//
// The browser no longer downloads the sales for Compras. It turns the demand rows into the sales
// rows the model builder already understands (one row per period, brand, code, name and model),
// so the product of each row is reconciled with the product master by the SAME rules and the
// forecast engine reads the SAME series it read with the raw sales. Nothing here is a second
// forecast: it is only the input of the one that exists.

import type {
  NormalizedSalesRow,
} from '../../../features/data-center/importers/sales/salesTypes'

export interface PurchasingDemandRow {
  /** Period of the sales (YYYY-MM). */
  period: string
  brand: string
  productCode: string | null
  productName: string | null
  model: string | null
  /** Units sold in the period by this brand, code, name and model. */
  quantity: number
  /** Revenue of the same group (it only feeds the confidence of the projection). */
  revenue: number
  /** The latest sale date of the group: the cutoff of the data comes from the latest of all. */
  lastDate: string
}

export interface PurchasingDemand {
  /** The last period with sales (the month in progress). */
  currentPeriodId: string | null
  /** The latest sale date of the user's scope. */
  dataCutoff: string | null
  /** Every period with sales: the engine reads whether the history is consecutive. */
  periodIds: string[]
  /** The periods the rows belong to: the current one, the 6 before it and the same month of last year. */
  windowPeriodIds: string[]
  rows: PurchasingDemandRow[]
}

/**
 * The demand rows as sales rows for the model builder. The gross profit is 0 here because the
 * demand carries none: build the repository with salesCostHidden so no screen shows it as a 0
 * profit (SEC-003D). Compras shows no profit at all.
 */
export function purchasingDemandToSalesRows(
  demand: Pick<PurchasingDemand, 'rows'>,
): NormalizedSalesRow[] {
  return demand.rows.map((row) => ({
    date: row.lastDate,
    brand: row.brand,
    revenue: row.revenue,
    grossProfit: 0,
    customerId: null,
    customerName: null,
    productName: row.productName,
    productCode: row.productCode,
    model: row.model,
    productStatus: null,
    quantity: row.quantity,
    documentNumber: null,
    location: null,
    salesRep: null,
    currency: null,
  }))
}
