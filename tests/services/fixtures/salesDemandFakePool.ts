// C-001B: a pool that answers the two queries of server/services/purchasingDemandService.js from
// in-memory sales rows, with the semantics of the SQL (period of the sale date, brand scope with
// the same normalization, group by period + brand + code + name + model, SUM, MAX of the date,
// order). It lets the tests run the REAL service. The SQL text itself is checked against the real
// database by the production simulation (server/scripts/simulatePurchasingDemand.js).

import type {
  NormalizedSalesRow,
} from '../../../src/features/data-center/importers/sales/salesTypes'

interface Query {
  text: string
  values: unknown[]
}

const brandKey = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '')

function inScope(row: NormalizedSalesRow, text: string, values: unknown[], paramIndex: number): boolean {
  if (!text.includes(`ANY($${paramIndex}::TEXT[])`)) {
    return true
  }

  return (values[paramIndex - 1] as string[]).includes(brandKey(row.brand))
}

function compareNullsFirst(left: string | null | undefined, right: string | null | undefined): number {
  if ((left ?? null) === (right ?? null)) {
    return 0
  }

  if (left == null) {
    return -1
  }

  if (right == null) {
    return 1
  }

  return left < right ? -1 : 1
}

export function fakeSalesPool(rows: readonly NormalizedSalesRow[]) {
  const queries: Query[] = []

  return {
    queries,

    async query(text: string, values: unknown[] = []) {
      queries.push({ text, values })

      if (!text.includes('FROM sales_facts')) {
        throw new Error(`Unexpected query: ${text}`)
      }

      // The periods that have sales in the scope.
      if (!text.includes('SUM(quantity)')) {
        const periods = [
          ...new Set(
            rows
              .filter((row) => inScope(row, text, values, 1))
              .map((row) => row.date.slice(0, 7)),
          ),
        ].sort()

        return { rows: periods.map((period_id) => ({ period_id })) }
      }

      const window = values[0] as string[]
      const groups = new Map<string, {
        period_id: string
        brand: string
        product_code: string | null
        product_name: string | null
        model: string | null
        quantity: number
        revenue: number
        last_date: string
      }>()

      for (const row of rows) {
        const period = row.date.slice(0, 7)

        if (!window.includes(period) || !inScope(row, text, values, 2)) {
          continue
        }

        const key = JSON.stringify([period, row.brand, row.productCode ?? null, row.productName ?? null, row.model ?? null])
        const group = groups.get(key) ?? {
          period_id: period,
          brand: row.brand,
          product_code: row.productCode ?? null,
          product_name: row.productName ?? null,
          model: row.model ?? null,
          quantity: 0,
          revenue: 0,
          last_date: row.date,
        }

        group.quantity += row.quantity
        group.revenue += row.revenue
        group.last_date = row.date > group.last_date ? row.date : group.last_date
        groups.set(key, group)
      }

      return {
        rows: [...groups.values()]
          .sort((left, right) =>
            left.period_id.localeCompare(right.period_id) ||
            (left.brand < right.brand ? -1 : left.brand > right.brand ? 1 : 0) ||
            compareNullsFirst(left.product_name, right.product_name) ||
            compareNullsFirst(left.product_code, right.product_code) ||
            compareNullsFirst(left.model, right.model))
          // pg returns NUMERIC as text.
          .map((group) => ({
            ...group,
            quantity: String(group.quantity),
            revenue: String(group.revenue),
          })),
      }
    },
  }
}
