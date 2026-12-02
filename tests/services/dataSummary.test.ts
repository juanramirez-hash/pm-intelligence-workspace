// C-001A: GET /api/data/summary — the summary of the 11 datasets without rows. It must be the same
// summary the browser built from the rows (processedRows, ignoredRows, periodStart, periodEnd) plus
// the file and date of the last load.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import {
  SUMMARY_DATASETS,
  datasetStatsQuery,
  latestImportsQuery,
  loadDataSummary,
} from '../../server/services/dataSummaryService.js'
import { buildDatasetRegistryFromServerSummary } from '../../src/core/registry/buildDatasetRegistry'
import { buildCustomerMasterBusinessModel } from '../../src/features/data-center/importers/customers/customerMasterBusinessModel'
import { buildExchangeRateBusinessModel } from '../../src/features/data-center/importers/exchange-rates/exchangeRateBusinessModel'
import { buildInventoryBusinessModel } from '../../src/features/data-center/importers/inventory/inventoryBusinessModel'
import { buildProductMasterBusinessModel } from '../../src/features/data-center/importers/products/productMasterBusinessModel'
import { buildSalesBusinessModel } from '../../src/features/data-center/importers/sales/salesBusinessModel'
import { processSalesBusinessModel } from '../../src/features/data-center/importers/sales/salesProcessor'
import { buildTargetBusinessModel } from '../../src/features/data-center/importers/targets/targetBusinessModel'
import * as data from '../architecture/fixtures/routeDatasetsData'

const flat = (sql: string) => sql.replace(/\s+/g, ' ').trim()

type Row = Record<string, unknown>

/**
 * A pool that answers the two kinds of statements of the service as PostgreSQL would: COUNT(*) and
 * MIN/MAX of the column over the rows of the table, and the last completed import per dataset.
 */
function poolFor(tables: Record<string, Row[]>, imports: Row[]) {
  const query = vi.fn(async (sql: string) => {
    const text = flat(sql)

    if (text.includes('FROM data_imports')) {
      return { rows: imports }
    }

    const table = /FROM ([a-z_]+)$/.exec(text)?.[1] ?? ''
    const rows = tables[table] ?? []
    const column = /MIN\(([a-z_]+)\)/.exec(text)?.[1]
    const values = column
      ? rows.map((row) => row[column]).filter((value) => value !== null && value !== undefined).map(String).sort()
      : []

    return {
      rows: [{
        total_rows: rows.length,
        period_start: values[0] ?? null,
        period_end: values.at(-1) ?? null,
      }],
    }
  })

  return { pool: { query }, query }
}

const importRow = (datasetType: string, ignoredRows = 0, fileName = `${datasetType}.xlsx`) => ({
  dataset_type: datasetType,
  file_name: fileName,
  uploaded_at: new Date('2026-12-01T10:00:00Z'),
  ignored_rows: ignoredRows,
})

describe('C-001A data summary: SQL', () => {
  it('reads the same table each dataset endpoint reads (no rows, only COUNT and MIN/MAX)', () => {
    const services: Record<string, string> = {
      sales: 'salesReadService',
      targets: 'targetReadService',
      products: 'productReadService',
      inventory: 'inventoryReadService',
      purchases: 'purchaseOrderReadService',
      'purchase-requests': 'purchaseRequestReadService',
      projects: 'projectReadService',
      'project-billings': 'projectBillingReadService',
      'exchange-rates': 'exchangeRateReadService',
      pricing: 'pricingReadService',
      customers: 'customerReadService',
    }

    expect(SUMMARY_DATASETS.map((dataset) => dataset.id)).toEqual(Object.keys(services))

    for (const dataset of SUMMARY_DATASETS) {
      const service = readFileSync(join(process.cwd(), 'server', 'services', `${services[dataset.id]}.js`), 'utf8')
      const { sql, params } = datasetStatsQuery(dataset)

      expect(service, dataset.id).toContain(`FROM ${dataset.table}`)
      expect(service, dataset.id).toContain(`dataset_type = '${dataset.datasetType}'`)
      expect(flat(sql), dataset.id).toMatch(/^SELECT COUNT\(\*\)::INTEGER AS total_rows, .* FROM [a-z_]+$/)
      expect(sql).not.toMatch(/SELECT \*|LIMIT|OFFSET/i)
      expect(params).toEqual([])
    }
  })

  it('reads the last completed import of every dataset in ONE statement', () => {
    const { sql, params } = latestImportsQuery()

    expect(flat(sql)).toContain("WHERE status = 'completed'")
    expect(flat(sql)).toContain('ORDER BY dataset_type, completed_at DESC NULLS LAST, id DESC')
    expect(params[0]).toHaveLength(11)
    expect(params[0]).toContain('salesTargets')
  })

  it('makes 1 + 11 statements: it never loads a dataset', async () => {
    const { pool, query } = poolFor({}, [])

    await loadDataSummary(pool)

    expect(query).toHaveBeenCalledTimes(12)
  })
})

describe('C-001A data summary: result', () => {
  it('a dataset with no rows and no completed load is null ("Sin cargar")', async () => {
    const { pool } = poolFor({}, [])
    const summary = await loadDataSummary(pool)

    expect(Object.keys(summary)).toHaveLength(11)
    expect(Object.values(summary).every((value) => value === null)).toBe(true)
  })

  it('brings rows, ignored rows, period, file and date of the last load', async () => {
    const { pool } = poolFor(
      { exchange_rates: [{ period_id: '2026-02' }, { period_id: '2026-03' }] },
      [importRow('exchangeRates', 3, 'Registro manual')],
    )
    const summary = await loadDataSummary(pool)

    expect(summary['exchange-rates']).toEqual({
      processedRows: 2,
      ignoredRows: 3,
      periodStart: '2026-02',
      periodEnd: '2026-03',
      lastImportedFile: 'Registro manual',
      lastImportedAt: '2026-12-01T10:00:00.000Z',
    })
    expect(summary.sales).toBeNull()
  })

  it('sales and inventory count 0 ignored rows, like the browser summary (it built them with 0)', async () => {
    const { pool } = poolFor(
      { sales_facts: [{ sale_date: '2026-01-02' }], inventory_snapshots: [{ snapshot_date: '2026-03-13' }] },
      [importRow('sales', 9), importRow('inventory', 4)],
    )
    const summary = await loadDataSummary(pool)

    expect(summary.sales?.ignoredRows).toBe(0)
    expect(summary.inventory?.ignoredRows).toBe(0)
  })

  it('a date with time is cut to the day; a period id (YYYY-MM) stays', async () => {
    const { pool } = poolFor(
      { brand_targets: [{ period_id: '2026-03' }], sales_facts: [{ sale_date: '2026-01-02T00:00:00' }] },
      [],
    )
    const summary = await loadDataSummary(pool)

    expect(summary.targets).toMatchObject({ periodStart: '2026-03', periodEnd: '2026-03' })
    expect(summary.sales).toMatchObject({ periodStart: '2026-01-02' })
  })
})

describe('C-001A the summary of the server is the summary the browser builds from the rows', () => {
  // The rows of each table as PostgreSQL holds them (the date column the service reads).
  const tables = {
    sales_facts: data.sales.map((row) => ({ sale_date: row.date })),
    brand_targets: data.targets.map((row) => ({ period_id: row.periodId })),
    products: data.productMaster.map((row) => ({ name: row.name })),
    inventory_snapshots: data.inventory.map((row) => ({ snapshot_date: row.snapshotDate })),
    exchange_rates: data.exchangeRates.map((row) => ({ period_id: row.periodId })),
    customers: data.customers.map((row) => ({ customer_id: row.customerId })),
  }
  const imports = [
    importRow('salesTargets', 2),
    importRow('products', 5),
    importRow('exchangeRates', 1),
    importRow('customers', 7),
    importRow('sales'),
    importRow('inventory'),
  ]
  const key = (summary: { processedRows: number, ignoredRows: number, periodStart: string | null, periodEnd: string | null }) =>
    [summary.processedRows, summary.ignoredRows, summary.periodStart, summary.periodEnd]

  it.each([
    ['sales', () => processSalesBusinessModel(buildSalesBusinessModel(data.sales, 0))],
    ['targets', () => buildTargetBusinessModel(data.targets, 2).summary],
    ['products', () => ({ ...buildProductMasterBusinessModel(data.productMaster, 5).summary, periodStart: null, periodEnd: null })],
    ['inventory', () => buildInventoryBusinessModel(data.inventory, 0).summary],
    ['exchange-rates', () => buildExchangeRateBusinessModel(data.exchangeRates, 1).summary],
    ['customers', () => ({ ...buildCustomerMasterBusinessModel(data.customers, 7).summary, periodStart: null, periodEnd: null })],
  ] as const)('%s: rows, ignored rows and period', async (id, clientSummary) => {
    const { pool } = poolFor(tables, imports)
    const server = (await loadDataSummary(pool))[id]

    expect(server).not.toBeNull()
    expect(key(server!)).toEqual(key(clientSummary()))
  })

  it('the catalog built from it has the same cards as the one built from the rows', async () => {
    const { pool } = poolFor(tables, imports)
    const registry = buildDatasetRegistryFromServerSummary(await loadDataSummary(pool))
    const sales = registry.find((item) => item.type === 'sales')

    expect(sales).toMatchObject({
      status: 'active',
      storage: 'postgresql',
      totalRows: data.sales.length,
      periodStart: '2026-01-30',
      periodEnd: '2026-03-13',
    })
    expect(registry.find((item) => item.type === 'projects')).toMatchObject({ status: 'not_loaded', totalRows: 0 })
    expect(registry).toHaveLength(11)
  })
})
