// A tiny in-memory brand_targets that answers the two target statements of
// brandsService.js (the brand page and the portfolio) the way PostgreSQL does: the LATEST row
// of each brand and month (DISTINCT ON ... ORDER BY updated_at DESC, id DESC), and, for the
// portfolio, the sums, the weighted margin and the coverage counts by month (NULLs ignored by
// SUM / MAX, FILTER clauses applied). Numbers come back as strings, like pg returns NUMERIC.
//
// It lets the parity tests run the REAL loaders (and the real rule) against the same targets,
// instead of mocking what each side returns (a mock with the margin null on both sides is what
// hid the difference between the brand page and the portfolio).

export interface MemoryTarget {
  brand: string
  period: string
  revenue: number | null
  grossProfit: number | null
  margin: number | null
  updatedAt?: number
  id?: number
}

const text = (value: number | null) => (value === null ? null : String(value))
const sum = (values: number[]) => (values.length === 0 ? null : values.reduce((total, value) => total + value, 0))

function latestPerBrandAndMonth(targets: MemoryTarget[]) {
  const latest = new Map<string, MemoryTarget>()

  for (const target of targets) {
    const key = `${target.period}|${target.brand}`
    const current = latest.get(key)
    const newer = !current
      || (target.updatedAt ?? 0) > (current.updatedAt ?? 0)
      || ((target.updatedAt ?? 0) === (current.updatedAt ?? 0) && (target.id ?? 0) > (current.id ?? 0))

    if (newer) {
      latest.set(key, target)
    }
  }

  return [...latest.values()]
}

export function memoryTargetsPool(targets: MemoryTarget[]) {
  const query = async (sql: string, params: unknown[]) => {
    const flat = sql.replace(/\s+/g, ' ')

    // The brand page: the latest target of ONE brand per month.
    if (flat.includes('SELECT DISTINCT ON (period_id) period_id, target_revenue')) {
      const [brand, from, to] = params as [string, string, string]

      return {
        rows: latestPerBrandAndMonth(targets)
          .filter((row) => row.brand === brand && row.period >= from && row.period <= to)
          .sort((a, b) => a.period.localeCompare(b.period))
          .map((row) => ({
            period_id: row.period,
            target_revenue: text(row.revenue),
            target_gross_profit: text(row.grossProfit),
            target_gross_margin: text(row.margin),
          })),
      }
    }

    // The portfolio: the latest target of each brand and month, aggregated by month.
    if (flat.includes('COUNT(*) AS brands')) {
      const [from, to, brands] = params as [string, string, string[] | undefined]
      const inScope = flat.includes('ANY($3::TEXT[])') ? brands ?? [] : null
      const rows = latestPerBrandAndMonth(targets)
        .filter((row) => row.period >= from && row.period <= to && (inScope === null || inScope.includes(row.brand)))
      const periods = [...new Set(rows.map((row) => row.period))].sort()

      return {
        rows: periods.map((period) => {
          const month = rows.filter((row) => row.period === period)
          const withRevenue = month.filter((row) => row.revenue !== null && row.revenue > 0)
          const withGrossProfit = withRevenue.filter((row) => row.grossProfit !== null)
          const withMargin = withRevenue.filter((row) => row.margin !== null)
          const margins = month.map((row) => row.margin).filter((value): value is number => value !== null)

          return {
            period_id: period,
            brands: String(month.length),
            target_revenue: text(sum(month.flatMap((row) => (row.revenue === null ? [] : [row.revenue])))),
            target_gross_profit: text(sum(month.flatMap((row) => (row.grossProfit === null ? [] : [row.grossProfit])))),
            max_margin: text(margins.length === 0 ? null : Math.max(...margins)),
            with_revenue: String(withRevenue.length),
            with_gross_profit: String(withGrossProfit.length),
            with_margin: String(withMargin.length),
            revenue_base: text(sum(withRevenue.map((row) => row.revenue as number))),
            gross_profit_base: text(sum(withRevenue.flatMap((row) => (row.grossProfit === null ? [] : [row.grossProfit])))),
            weighted_margin: text(sum(withMargin.map((row) => (row.revenue as number) * (row.margin as number)))),
          }
        }),
      }
    }

    throw new Error(`memoryTargetsPool does not know this statement: ${flat.slice(0, 80)}`)
  }

  return { query }
}
