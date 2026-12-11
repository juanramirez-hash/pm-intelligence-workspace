// MD-002 "Mi día" availability: SQL reads with a fake pool (no PostgreSQL).

import {
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import {
  groupLinesByItem,
  loadInventoryCoverage,
  loadInventoryItemRecords,
  loadInventoryItems,
  loadItemSales,
  loadLatestImports,
  loadPendingPurchaseOrderLines,
} from '../../server/services/myDayAvailabilityService.js'

import {
  PURCHASE_ORDER_APPROVAL_STATUSES,
  PURCHASE_ORDER_RECEIVABLE_STATUSES,
} from '../../server/services/purchaseOrderStatusRules.js'

function fakePool(rows: Array<Record<string, unknown>> = []) {
  const query = vi.fn(async () => ({ rows }))

  return {
    pool: { query },
    calls: () => query.mock.calls.length,
    sql: () => String((query.mock.calls[0] as unknown[])[0]),
    params: () => (query.mock.calls[0] as unknown[])[1] as unknown[],
  }
}

const ITEM_KEY = "UPPER(BTRIM(REGEXP_REPLACE(product_name, '\\s+', ' ', 'g')))"

describe('MD-002 availability service', () => {
  it('finds the last completed import per dataset like the read services', async () => {
    const { pool, sql, params } = fakePool([
      { dataset_type: 'inventory', id: '41', uploaded_at: '2026-11-26T15:00:00.000Z' },
    ])

    const imports = await loadLatestImports(pool)

    expect(sql()).toContain("status = 'completed'")
    expect(sql()).toContain('ORDER BY dataset_type, completed_at DESC NULLS LAST, id DESC')
    expect(params()).toEqual([['inventory', 'purchases', 'sales']])
    expect(imports.get('inventory')).toEqual({
      importId: 41, uploadedAt: '2026-11-26T15:00:00.000Z',
    })
    expect(imports.has('purchases')).toBe(false)
  })

  it('summarizes the item records and the positions of the import (MD-002-HOTFIX1)', async () => {
    const { pool, sql, params } = fakePool([{
      item_records: '4682', item_records_with_positions: '2098', item_records_with_status: '4682',
      position_articles: '2098', positions_have_status: true,
    }])

    expect(await loadInventoryCoverage(pool, 41)).toEqual({
      itemRecords: 4682,
      itemRecordsWithPositions: 2098,
      itemRecordsWithStatus: 4682,
      positionArticles: 2098,
      positionsHaveStatus: true,
    })
    expect(sql()).toContain('FROM inventory_items')
    expect(sql()).toContain('positions > 0')
    expect(sql()).toContain('catalog_status IS NOT NULL')
    expect(sql()).toContain(`COUNT(DISTINCT ${ITEM_KEY}) FROM inventory_snapshots`)
    expect(params()).toEqual([41])

    const empty = fakePool([])

    expect(await loadInventoryCoverage(empty.pool, 41)).toMatchObject({
      itemRecords: 0, positionsHaveStatus: false,
    })
  })

  it('reads every article of the item records, without costs (MD-002-HOTFIX1)', async () => {
    const { pool, sql, params } = fakePool([
      {
        item_key: 'AH041UNI01', item_code: 'AH041UNI01', brand: '- Unassigned -',
        brand_key: 'UNASSIGNED', catalog_status: 'DE LINEA', last_sale_date: null,
        on_hand: '0.0000', projects_on_hand: '0.0000', total_on_hand: '0.0000', on_order: '0.0000', positions: '0',
      },
    ])

    const items = await loadInventoryItemRecords(pool, 41, ['UNASSIGNED'])

    expect(sql()).toContain('FROM inventory_items')
    expect(sql()).toContain("UPPER(BTRIM(REGEXP_REPLACE(item_code, '\\s+', ' ', 'g')))")
    expect(sql()).toContain('WHERE import_id = $1')
    expect(sql()).toContain('brand_key(items.brand) = ANY($3::TEXT[])')
    expect(sql()).not.toMatch(/unit_cost|inventory_value/)
    // PR-001A-HOTFIX1: the import, the normalized names of the warehouse of the projects and the brands.
    expect(params()).toEqual([41, ['PROYECTOS', '002 CDMX PROYECTOS'], ['UNASSIGNED']])
    expect(items).toEqual([{
      itemKey: 'AH041UNI01', itemCode: 'AH041UNI01', brand: '- Unassigned -',
      brandKey: 'UNASSIGNED', catalogStatus: 'DE LINEA', lastSaleDate: null,
      onHand: 0, availableOnHand: null, projectsOnHand: 0, totalOnHand: 0, pendingReceiptUnits: 0, positions: 0,
      // IC-001A: the loader attaches the rule attributes of the DE LINEA articles (the fake pool finds no class anywhere).
      stockRule: { commercialClass: null, classSource: null, inMaster: false, inactiveForPurchases: false, blockPurchaseRequests: false },
    }])

    const all = fakePool()

    await loadInventoryItemRecords(all.pool, 41, null)

    expect(all.sql()).not.toContain('brand_key(items.brand) = ANY')
    expect(all.params()).toEqual([41, ['PROYECTOS', '002 CDMX PROYECTOS']])
  })

  it('sums stock and on order of every branch of the latest import, by item code', async () => {
    const { pool, sql, params } = fakePool([
      {
        item_key: '5I100MER01', item_code: '5I100MER01', brand: '- Unassigned -',
        brand_key: 'UNASSIGNED', catalog_status: 'DE LINEA', last_sale_date: '2026-11-20',
        on_hand: '0.0000', projects_on_hand: '0.0000', total_on_hand: '0.0000', on_order: '40.0000',
      },
    ])

    const items = await loadInventoryItems(pool, 41, ['UNASSIGNED', 'UNV'])

    expect(sql()).toContain(ITEM_KEY)
    expect(sql()).toContain('WHERE import_id = $1')
    expect(sql()).toContain('SUM(on_hand)')
    expect(sql()).toContain('SUM(COALESCE(on_order, 0))')
    expect(sql()).not.toContain('in_transit')
    expect(sql()).toContain('brand_key(items.brand) = ANY($3::TEXT[])')
    expect(params()).toEqual([41, ['PROYECTOS', '002 CDMX PROYECTOS'], ['UNASSIGNED', 'UNV']])
    // "- Unassigned -" is not hidden.
    expect(items).toEqual([{
      itemKey: '5I100MER01', itemCode: '5I100MER01', brand: '- Unassigned -',
      brandKey: 'UNASSIGNED', catalogStatus: 'DE LINEA', lastSaleDate: '2026-11-20',
      onHand: 0, availableOnHand: null, projectsOnHand: 0, totalOnHand: 0, pendingReceiptUnits: 40,
      stockRule: { commercialClass: null, classSource: null, inMaster: false, inactiveForPurchases: false, blockPurchaseRequests: false },
    }])
  })

  it('reads every brand without a brand filter in all-brands mode', async () => {
    const { pool, sql, params } = fakePool()

    await loadInventoryItems(pool, 41, null)

    expect(sql()).not.toContain('brand_key(items.brand) = ANY')
    expect(params()).toEqual([41, ['PROYECTOS', '002 CDMX PROYECTOS']])
  })

  it('reads net units of the window by item code', async () => {
    const { pool, sql, params } = fakePool([{ item_key: 'A', units: '-2' }])

    const sales = await loadItemSales(
      pool, ['A'], { from: '2026-08-25', to: '2026-11-24', days: 92, months: 3 },
    )

    expect(sql()).toContain('sale_date BETWEEN $1::DATE AND $2::DATE')
    expect(sql()).toContain('SUM(quantity)')
    expect(params()).toEqual(['2026-08-25', '2026-11-24', ['A']])
    expect(sales.get('A')).toBe(-2)

    const none = fakePool()

    expect(await loadItemSales(none.pool, [], { from: 'x', to: 'y' })).toEqual(new Map())
    expect(none.calls()).toBe(0)
  })

  it('reads pending product lines with the statuses as parameters, without cost', async () => {
    const { pool, sql, params } = fakePool([
      {
        item_key: 'A', purchase_order_number: 'PO1', supplier_name: 'Prov', status: 'Pending Bill',
        shipment_status: null, expected_receipt_date: '2026-12-01', currency: 'USD',
        brand: 'UNV', brand_key: 'UNV', cost_visible: false, amount: null,
      },
    ])

    const lines = await loadPendingPurchaseOrderLines(pool, { itemKeys: ['A'] }, { mode: 'none' })

    expect(sql()).toContain('line_type = $1')
    // IC-001A: the status is compared normalized, against the whitelist of the one rule.
    expect(sql()).toContain("UPPER(REGEXP_REPLACE(BTRIM(COALESCE(status, '')), '\\s+', ' ', 'g')) = ANY($2::TEXT[])")
    expect(sql()).toContain("UPPER(BTRIM(REGEXP_REPLACE(item_code, '\\s+', ' ', 'g'))) = ANY($3::TEXT[])")
    expect(sql()).toContain('CASE WHEN FALSE THEN amount_foreign_currency END AS amount')
    expect(sql()).not.toContain('Pending Supervisor Approval')
    expect(params()).toEqual(['product', [...PURCHASE_ORDER_RECEIVABLE_STATUSES], ['A']])
    expect(lines).toEqual([{
      itemKey: 'A', purchaseOrderNumber: 'PO1', supplierName: 'Prov', status: 'Pending Bill',
      shipmentStatus: null, expectedReceiptDate: '2026-12-01', currency: 'USD',
      brand: 'UNV', brandKey: 'UNV', costVisible: false, amount: null,
    }])
  })

  it('reads the ones waiting for the supervisor (por aprobar) apart, with the approval statuses', async () => {
    const { pool, params } = fakePool()

    await loadPendingPurchaseOrderLines(pool, { brandKeys: null, approval: true }, { mode: 'none' })

    expect(params()[1]).toEqual([...PURCHASE_ORDER_APPROVAL_STATUSES])
    expect(params()[1]).toEqual(['PENDING SUPERVISOR APPROVAL'])
  })

  it('applies the cost scope of the purchases service by purchase order brand', async () => {
    const assigned = fakePool()

    await loadPendingPurchaseOrderLines(
      assigned.pool,
      { brandKeys: ['UNV'] },
      { mode: 'assigned', brandKeys: ['UNV', 'HIKVISION'] },
    )

    expect(assigned.sql()).toContain('AND brand_key(brand) = ANY($3::TEXT[])')
    expect(assigned.sql()).toContain(
      'CASE WHEN brand_key(brand) = ANY($4::TEXT[]) THEN amount_foreign_currency END',
    )
    expect(assigned.params()).toEqual([
      'product', [...PURCHASE_ORDER_RECEIVABLE_STATUSES], ['UNV'], ['UNV', 'HIKVISION'],
    ])

    const all = fakePool()

    await loadPendingPurchaseOrderLines(all.pool, { brandKeys: null }, { mode: 'all' })

    expect(all.sql()).toContain('CASE WHEN TRUE THEN amount_foreign_currency END')
    expect(all.sql()).not.toContain('brand_key(brand) = ANY')

    const empty = fakePool()

    expect(await loadPendingPurchaseOrderLines(empty.pool, { itemKeys: [] }, { mode: 'all' })).toEqual([])
    expect(empty.calls()).toBe(0)
  })

  it('groups lines by item', () => {
    const grouped = groupLinesByItem([
      { itemKey: 'A', purchaseOrderNumber: '1' },
      { itemKey: 'A', purchaseOrderNumber: '2' },
      { itemKey: 'B', purchaseOrderNumber: '3' },
    ])

    expect(grouped.get('A')).toHaveLength(2)
    expect(grouped.get('B')).toHaveLength(1)
  })
})
