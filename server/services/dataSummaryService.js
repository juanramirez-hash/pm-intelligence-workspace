// C-001A: GET /api/data/summary — the summary of the 11 datasets for the Data Center catalog, WITHOUT
// rows. Before, the catalog needed the browser to download every dataset (247 MB) just to count
// them and read their first and last date.
//
// Per dataset: how many rows it has (COUNT(*) of its table), the first and last date of its own
// date column, the ignored rows and the file and date of the last completed load (data_imports).
// The same figures the browser derived from the rows (see tests/services/dataSummary.test.ts):
// - sales and inventory: the browser built their summary with 0 ignored rows, so they are 0 here;
// - the rest: the ignored rows of the last completed import.
// A dataset with no rows and no completed import is null ("Sin cargar").

/**
 * id: the dataset id of /api/data/<id> (the one the browser uses).
 * datasetType: data_imports.dataset_type.
 * table / dateColumn: where the rows and their dates live.
 * ignoredFromImport: false = the browser summary always had 0 ignored rows.
 */
export const SUMMARY_DATASETS = Object.freeze([
  { id: 'sales', datasetType: 'sales', table: 'sales_facts', dateColumn: 'sale_date', ignoredFromImport: false },
  { id: 'targets', datasetType: 'salesTargets', table: 'brand_targets', dateColumn: 'period_id', ignoredFromImport: true },
  { id: 'products', datasetType: 'products', table: 'products', dateColumn: null, ignoredFromImport: true },
  { id: 'inventory', datasetType: 'inventory', table: 'inventory_snapshots', dateColumn: 'snapshot_date', ignoredFromImport: false },
  { id: 'purchases', datasetType: 'purchases', table: 'purchase_orders', dateColumn: 'purchase_order_date', ignoredFromImport: true },
  { id: 'purchase-requests', datasetType: 'purchaseRequests', table: 'purchase_requests', dateColumn: 'request_date', ignoredFromImport: true },
  { id: 'projects', datasetType: 'projects', table: 'projects', dateColumn: 'estimated_billing_date', ignoredFromImport: true },
  { id: 'project-billings', datasetType: 'projectBillings', table: 'project_billings', dateColumn: 'billing_date', ignoredFromImport: true },
  { id: 'exchange-rates', datasetType: 'exchangeRates', table: 'exchange_rates', dateColumn: 'period_id', ignoredFromImport: true },
  { id: 'pricing', datasetType: 'pricing', table: 'pricing_records', dateColumn: 'effective_date', ignoredFromImport: true },
  { id: 'customers', datasetType: 'customers', table: 'customers', dateColumn: null, ignoredFromImport: true },
])

/** One statement per dataset: rows and the first and last date (text, so YYYY-MM-DD or YYYY-MM). */
export function datasetStatsQuery(dataset) {
  const dates = dataset.dateColumn
    ? `MIN(${dataset.dateColumn})::TEXT AS period_start, MAX(${dataset.dateColumn})::TEXT AS period_end`
    : 'NULL::TEXT AS period_start, NULL::TEXT AS period_end'

  return {
    sql: `SELECT COUNT(*)::INTEGER AS total_rows, ${dates} FROM ${dataset.table}`,
    params: [],
  }
}

/** The last completed load of every dataset, in one statement. */
export function latestImportsQuery() {
  return {
    sql: `SELECT DISTINCT ON (dataset_type)
                 dataset_type, file_name, uploaded_at, ignored_rows
            FROM data_imports
           WHERE status = 'completed'
             AND dataset_type = ANY($1::TEXT[])
           ORDER BY dataset_type, completed_at DESC NULLS LAST, id DESC`,
    params: [SUMMARY_DATASETS.map((dataset) => dataset.datasetType)],
  }
}

function toIso(value) {
  if (value instanceof Date) {
    return value.toISOString()
  }

  return typeof value === 'string' && value !== '' ? value : null
}

function periodOrNull(value) {
  if (typeof value !== 'string' || value === '') {
    return null
  }

  // A DATE comes back as YYYY-MM-DD; a period id as YYYY-MM (kept as it is).
  return value.slice(0, 10)
}

export async function loadDataSummary(pool) {
  const imports = await pool.query(latestImportsQuery().sql, latestImportsQuery().params)
  const latest = new Map(imports.rows.map((row) => [row.dataset_type, row]))

  const stats = await Promise.all(
    SUMMARY_DATASETS.map(async (dataset) => {
      const { sql, params } = datasetStatsQuery(dataset)

      return (await pool.query(sql, params)).rows[0] ?? null
    }),
  )

  const datasets = {}

  SUMMARY_DATASETS.forEach((dataset, index) => {
    const row = stats[index]
    const lastImport = latest.get(dataset.datasetType) ?? null
    const totalRows = Number(row?.total_rows ?? 0)

    if (totalRows === 0 && !lastImport) {
      datasets[dataset.id] = null

      return
    }

    datasets[dataset.id] = {
      processedRows: totalRows,
      ignoredRows: dataset.ignoredFromImport
        ? Number(lastImport?.ignored_rows ?? 0)
        : 0,
      periodStart: periodOrNull(row?.period_start),
      periodEnd: periodOrNull(row?.period_end),
      lastImportedFile: lastImport?.file_name ?? null,
      lastImportedAt: toIso(lastImport?.uploaded_at),
    }
  })

  return datasets
}
