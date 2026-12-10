import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  CLASS_GROUPS, FRESHNESS_STALE_AFTER_DAYS, MOI_ALERT_ABOVE_MONTHS, classGroupOf, hideCostFields, monthsOfInventory, parseCommercialClass,
  photoFreshness, resolveItemClass, resolveMoiMonth, summarizeValueByBrand,
  // @ts-expect-error plain JS module of the server
} from '../../server/services/inventoryValueRules.js'
// @ts-expect-error plain JS module of the server
import { MY_DAY_AVAILABILITY_RULES } from '../../server/services/myDayAvailabilityRules.js'
// @ts-expect-error plain JS module of the server
import { loadInventoryValueOverview, selectStockRuleItems } from '../../server/services/inventoryValueService.js'
// @ts-expect-error plain JS module of the server
import { formatInventoryValueParity } from '../../server/scripts/reconcileInventoryValue.js'

const row = (itemKey: string, brandKey: string, commercialClass: string | null, onHand: number | null, totalValueMxn: number | null, lastPurchaseDate: string | null = '2026-11-01') =>
  ({ itemKey, brandKey, brand: brandKey, commercialClass, onHand, totalValueMxn, lastPurchaseDate })

describe('class groups and value by brand', () => {
  it('groups A-B, C-D, E and keeps "sin clase" apart', () => {
    expect(CLASS_GROUPS).toEqual({ AB: ['A', 'B'], CD: ['C', 'D'], E: ['E'] })
    expect(['A', 'B', 'C', 'D', 'E', null].map(classGroupOf)).toEqual(['AB', 'AB', 'CD', 'CD', 'E', 'none'])
  })

  it('sums by class, shares of the brand total, AGING and PROYECTOS value', () => {
    const rows = [
      row('A1', 'X', 'A', 10, 1000, '2026-01-01'),
      row('B1', 'X', 'C', 5, 500, '2026-11-01'),
      row('N1', 'X', null, 2, 500, null),
      row('Z', 'Y', 'E', 0, 0, null),
    ]
    const { brands, total } = summarizeValueByBrand(rows, '2026-12-04', new Map([['A1', 4], ['B1', 5], ['Z', 3]]))
    const x = brands.find((entry: { brandKey: string }) => entry.brandKey === 'X')

    expect(x.valueMxn).toBe(2000)
    expect(x.valueByClass).toMatchObject({ A: 1000, C: 500, none: 500 })
    expect(x.groups.AB).toEqual({ valueMxn: 1000, share: 0.5 })
    expect(x.groups.none.share).toBe(0.25)
    // AGING: A1 (purchase before 2026-05-04) and N1 (no purchase, on hand 2); B1 is recent
    expect(x.agingValueMxn).toBe(1500)
    expect(x.agingItems).toBe(2)
    // PROYECTOS: 4 pieces × 1000/10 + 5 × 500/5 = 400 + 500
    expect(x.projectsValueMxn).toBe(900)
    // Z has stock in PROYECTOS but On Hand 0 in the value report: no value, counted apart
    expect(total.projectsItemsWithoutValue).toBe(1)
    expect(total.valueMxn).toBe(2000)
  })

  it('PROYECTOS value is null (not 0) when there is no inventory data', () => {
    expect(summarizeValueByBrand([row('A', 'X', 'A', 1, 10)], '2026-12-04', null).total.projectsValueMxn).toBeNull()
  })

  it('share is null when the brand total is not positive', () => {
    expect(summarizeValueByBrand([row('A', 'X', 'A', 1, 0)], '2026-12-04').total.groups.AB.share).toBeNull()
  })
})

describe('MOI', () => {
  it('uses the month of the cut when it is closed, the previous one when it is open', () => {
    expect(resolveMoiMonth('2026-12-04', '2026-12-08')).toMatchObject({ month: '2026-11', reason: 'open-month-uses-previous' })
    expect(resolveMoiMonth('2026-11-30', '2026-12-08')).toMatchObject({ month: '2026-11', reason: 'closed-month' })
    expect(resolveMoiMonth('2026-01-10', '2026-01-12')).toMatchObject({ month: '2025-12' })
    expect(resolveMoiMonth('2026-12-04', null)).toMatchObject({ month: null, reason: 'no-sales-data' })
  })

  it('is value ÷ cost of sales, null without cost (never 0), alert above 6', () => {
    expect(MOI_ALERT_ABOVE_MONTHS).toBe(6)
    expect(monthsOfInventory(600, 100)).toBe(6)
    expect(monthsOfInventory(700, 100)).toBeGreaterThan(MOI_ALERT_ABOVE_MONTHS)
    expect(monthsOfInventory(600, null)).toBeNull()
    expect(monthsOfInventory(600, 0)).toBeNull()
    expect(monthsOfInventory(600, -5)).toBeNull()
  })
})

describe('freshness', () => {
  it('is stale after 7 days (the same threshold as Mi día)', () => {
    expect(FRESHNESS_STALE_AFTER_DAYS).toBe(MY_DAY_AVAILABILITY_RULES.freshness.staleAfterDays)
    expect(photoFreshness('2026-12-04', '2026-12-11').stale).toBe(false)
    expect(photoFreshness('2026-12-04', '2026-12-12')).toMatchObject({ stale: true, daysSince: 8, status: 'stale' })
  })
})

describe('class of an item and the stock rules', () => {
  it('takes the photo class, the master one only as backup and says so', () => {
    expect(resolveItemClass('B', 'A')).toEqual({ commercialClass: 'B', classSource: 'foto' })
    expect(resolveItemClass(null, 'c')).toEqual({ commercialClass: 'C', classSource: 'maestro' })
    expect(resolveItemClass(null, 'Sin clase')).toEqual({ commercialClass: null, classSource: null })
    expect(parseCommercialClass('F')).toBeNull()
  })

  it('keeps De Línea A-D, drops E, no class, inactive for purchases and blocked, and counts each', () => {
    const item = (itemKey: string, catalogStatus = 'DE LINEA') => ({ itemKey, catalogStatus, onHand: 0 })
    const items = [item('OK'), item('MASTER'), item('E1'), item('NOCLASS'), item('INACT'), item('BLOCK'), item('OFFLINE', 'DESCONTINUADO')]
    const photo = new Map<string, string | null>([['OK', 'A'], ['E1', 'E'], ['INACT', 'B'], ['BLOCK', 'D'], ['OFFLINE', 'A']])
    const master = new Map([
      ['MASTER', { commercialStatus: 'C', inactiveForPurchases: false, blockPurchaseRequests: false }],
      ['INACT', { commercialStatus: null, inactiveForPurchases: true, blockPurchaseRequests: false }],
      ['BLOCK', { commercialStatus: null, inactiveForPurchases: false, blockPurchaseRequests: true }],
    ])
    const { selected, classByItem, dataQuality } = selectStockRuleItems(items, photo, master, 'DE LINEA')

    expect(selected.map((entry: { itemKey: string }) => entry.itemKey)).toEqual(['OK', 'MASTER'])
    expect(classByItem.get('MASTER')).toEqual({ commercialClass: 'C', classSource: 'maestro' })
    expect(dataQuality).toEqual({ deLineaItems: 6, withoutClass: 1, classFromMaster: 1, outOfClassRange: 1, inactiveForPurchases: 1, blockedForRequests: 1 })
  })
})

describe('cost scope', () => {
  it('hides every cost figure with null and costHidden, keeps the counts', () => {
    const hidden = hideCostFields({ brandKey: 'X', items: 3, valueMxn: 10, valueByClass: { A: 10 }, groups: {}, agingValueMxn: 5, agingItems: 1, projectsValueMxn: 2, costOfSalesMxn: 7, moi: 1, moiAlert: false })

    expect(hidden).toMatchObject({ items: 3, agingItems: 1, costHidden: true, valueMxn: null, valueByClass: null, groups: null, agingValueMxn: null, projectsValueMxn: null, costOfSalesMxn: null, moi: null, moiAlert: null })
  })

  function fakePool() {
    return {
      async query(sql: string, params: unknown[]) {
        if (/FROM data_imports/.test(sql) && params[0] === 'inventoryValue') {
          return { rows: [{ id: 7, file_name: 'foto.xlsx', completed_at: new Date('2026-12-05T00:00:00Z'), snapshot_date: '2026-12-04' }] }
        }

        if (/FROM inventory_value_snapshots/.test(sql)) {
          return {
            rows: [
              { item_key: 'A1', brand_key: 'X', brand: 'X', commercial_class: 'A', on_hand: '10', total_value_mxn: '1000', last_purchase_date: '2026-01-01' },
              { item_key: 'B1', brand_key: 'Y', brand: 'Y', commercial_class: 'C', on_hand: '1', total_value_mxn: '300', last_purchase_date: null },
            ],
          }
        }

        if (/MAX\(sale_date\)/.test(sql)) {
          return { rows: [{ cutoff: '2026-12-08' }] }
        }

        if (/DISTINCT ON \(dataset_type\)/.test(sql)) {
          return { rows: [] }
        }

        if (/FROM brand_period_metrics/.test(sql)) {
          return { rows: [{ brand_key: 'X', cost_of_sales: '100' }] }
        }

        throw new Error(`unexpected query: ${sql.slice(0, 60)}`)
      },
    }
  }

  const user = (extra: object) => ({ scope: 'assigned', brandIds: ['X'], costAccess: true, ...extra })
  const now = new Date('2026-12-09T18:00:00Z')

  it('a user with cost access to brand X only sees the cost of X; Y and the total are hidden', async () => {
    const result = await loadInventoryValueOverview(fakePool(), { brandKeys: ['X', 'Y'], authUser: user({}), now })
    const x = result.brands.find((entry: { brandKey: string }) => entry.brandKey === 'X')
    const y = result.brands.find((entry: { brandKey: string }) => entry.brandKey === 'Y')

    expect(result.moiMonth).toMatchObject({ month: '2026-11', reason: 'open-month-uses-previous' })
    expect(x).toMatchObject({ valueMxn: 1000, costOfSalesMxn: 100, moi: 10, moiAlert: true, costHidden: false })
    expect(y).toMatchObject({ valueMxn: null, moi: null, costHidden: true, items: 1 })
    expect(result.total).toMatchObject({ valueMxn: null, costHidden: true })
    expect(result.dataQuality.brandsWithoutSales).toEqual(['Y'])
    expect(result.freshness).toMatchObject({ daysSince: 5, stale: false })
    expect(result.stock).toBeNull()
    expect(result.stockReason).toBe('no-inventory-data')
  })

  it('a user without cost access gets null everywhere, never 0', async () => {
    const result = await loadInventoryValueOverview(fakePool(), { brandKeys: null, authUser: user({ costAccess: false, scope: 'all', brandIds: [] }), now })

    for (const entry of [...result.brands, result.total]) {
      expect(entry).toMatchObject({ valueMxn: null, agingValueMxn: null, moi: null, costHidden: true })
    }
  })

  it('full cost access sees everything', async () => {
    const result = await loadInventoryValueOverview(fakePool(), { brandKeys: null, authUser: user({ scope: 'all', brandIds: [] }), now })

    expect(result.total).toMatchObject({ valueMxn: 1300, agingValueMxn: 1300, costHidden: false })
  })
})

describe('registration and the parity script', () => {
  it('the read route is registered with the session and the user, and rate limited', () => {
    const business = readFileSync(resolve(process.cwd(), 'server/registerBusinessRoutes.js'), 'utf8').replace(/\r\n/g, '\n')
    const index = readFileSync(resolve(process.cwd(), 'server/index.js'), 'utf8').replace(/\r\n/g, '\n')

    expect(business).toMatch(/'\/api\/inventory-value',\s+requireAuth,\s+authenticatedUser,\s+createInventoryValueOverviewRouter\(pool\)/)
    expect(index).toMatch(/'\/api\/inventory-value',\s+createApiRateLimit\(\)/)
  })

  it('the parity script is read only: it opens the read-only pool and has no write SQL', () => {
    const source = readFileSync(resolve(process.cwd(), 'server/scripts/reconcileInventoryValue.js'), 'utf8')

    expect(source).toContain('openReadOnlyPool')
    expect(source).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b\s/)
  })

  it('prints by brand the class values, total, AGING, MOI and stock out', () => {
    const text = formatInventoryValueParity({
      snapshot: { snapshotDate: '2026-12-04', fileName: 'f.xlsx', importId: 1, agingThreshold: '2026-05-04' },
      freshness: { daysSince: 5, stale: false },
      moiMonth: { month: '2026-11', reason: 'open-month-uses-previous', salesCutoff: '2026-12-08' },
      brands: [{ brandLabel: 'AJAX', valueByClass: { A: 1, B: 2, C: 3, D: 4, E: 5, none: 6 }, valueMxn: 21, agingValueMxn: 7, projectsValueMxn: null, costOfSalesMxn: 3, moi: 7, moiAlert: true, outOfStockItems: 2, atRiskItems: 1 }],
      total: { valueByClass: {}, valueMxn: 21, moi: null },
      dataQuality: { brandsWithoutSales: [] },
      stock: null,
      stockReason: 'no-inventory-data',
    }, [{ currency: 'USD', lines: 3, revenue: '100', gross_profit: '10' }])

    expect(text).toContain('AJAX')
    expect(text).toContain('7.0 ⚠')
    expect(text).toContain('TOTAL')
    expect(text).toContain('por etiqueta de moneda')
  })
})
