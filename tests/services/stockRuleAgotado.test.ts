// IC-001A (decision of Juan): ONE rule of "agotado" for the whole app.
// Out of stock = en mano comercial <= 0, only De Línea A-D, not inactive for purchases, not blocked for requests.
// "Sin disponible para vender" (en mano > 0, disponible <= 0) is counted apart and is NOT out of stock.
import { describe, expect, it } from 'vitest'

import {
  MY_DAY_AVAILABILITY_RULES, buildStockAlerts, resolveSalesWindow, resolveStockRule, stockRuleVerdict,
  // @ts-expect-error plain JS module of the server
} from '../../server/services/myDayAvailabilityRules.js'
// @ts-expect-error plain JS module of the server
import { STOCK_RULE_CLASSES } from '../../server/services/inventoryValueRules.js'
// @ts-expect-error plain JS module of the server
import { attachStockRule } from '../../server/services/myDayAvailabilityService.js'

const window = resolveSalesWindow('2026-12-08')
const rule = (commercialClass: string | null, extra: object = {}) => ({
  commercialClass, classSource: commercialClass ? 'foto' : null, inMaster: true, inactiveForPurchases: false, blockPurchaseRequests: false, ...extra,
})
const item = (itemKey: string, onHand: number, stockRule: unknown, extra: object = {}) => ({
  itemKey, itemCode: itemKey, brand: 'X', brandKey: 'X', catalogStatus: 'DE LINEA', onHand, availableOnHand: onHand, pendingReceiptUnits: 0, stockRule, ...extra,
})
const run = (items: unknown[], sales: [string, number][] = []) =>
  buildStockAlerts({ items, salesByItem: new Map(sales), linesByItem: new Map(), window, cutoff: '2026-12-08' })

describe('the one rule of agotado', () => {
  it('shares the classes with the value rules', () => {
    expect(MY_DAY_AVAILABILITY_RULES.stockClasses).toEqual(STOCK_RULE_CLASSES)
    expect(STOCK_RULE_CLASSES).toEqual(['A', 'B', 'C', 'D'])
  })

  it('agotado = en mano <= 0 of an eligible article; E, no class, inactive and blocked are left out and counted', () => {
    const { outOfStock, dataQuality } = run([
      item('OK-A', 0, rule('A')),
      item('OK-NEG', -2, rule('D')),
      item('E1', 0, rule('E')),
      item('NOCLASS', 0, rule(null)),
      item('NULLRULE', 0, null),
      item('INACT', 0, rule('B', { inactiveForPurchases: true })),
      item('BLOCK', 0, rule('C', { blockPurchaseRequests: true })),
      item('STOCKED-E', 5, rule('E')),
      item('OFFLINE', 0, rule('A'), { catalogStatus: 'DESCONTINUADO' }),
    ])

    expect(outOfStock.map((row: { itemKey: string }) => row.itemKey).sort()).toEqual(['OK-A', 'OK-NEG'])
    // Only what WAS out of stock under the old rule counts as "left out" (STOCKED-E has stock; OFFLINE is not De Línea).
    expect(dataQuality.stockRuleExcludedOutOfStock).toEqual({ outOfMaster: 0, withoutClass: 2, outOfClassRange: 1, inactiveForPurchases: 1, blockedForRequests: 1 })
  })

  it('"sin disponible" is en mano > 0 and disponible <= 0: apart, never agotado', () => {
    const { outOfStock, noAvailable, lowStock } = run([
      item('ALL-COMMITTED', 10, rule('A'), { availableOnHand: 0 }),
      item('OVER-COMMITTED', 10, rule('B'), { availableOnHand: -3 }),
      item('FREE', 10, rule('A'), { availableOnHand: 10 }),
      item('UNKNOWN', 10, rule('A'), { availableOnHand: null }),
      item('OUT', 0, rule('A'), { availableOnHand: 0 }),
    ])

    expect(noAvailable.map((row: { itemKey: string }) => row.itemKey)).toEqual(['ALL-COMMITTED', 'OVER-COMMITTED'])
    expect(outOfStock.map((row: { itemKey: string }) => row.itemKey)).toEqual(['OUT'])
    expect(lowStock).toEqual([])
    expect(noAvailable[0]).toMatchObject({ onHand: 10, availableOnHand: 0, commercialClass: 'A', classSource: 'foto' })
  })

  it('"en riesgo" is unchanged: with stock and coverage <= 30 days; an article can be both at risk and sin disponible', () => {
    const days = window.days
    const { lowStock, noAvailable, outOfStock } = run(
      [item('RISK', 10, rule('A'), { availableOnHand: 0 }), item('SAFE', 10000, rule('A'))],
      [['RISK', days * 1], ['SAFE', days * 1]],
    )

    expect(lowStock.map((row: { itemKey: string }) => row.itemKey)).toEqual(['RISK'])
    expect(noAvailable.map((row: { itemKey: string }) => row.itemKey)).toEqual(['RISK'])
    expect(outOfStock).toEqual([])
  })

  it('the class from the master is marked and counted', () => {
    const { outOfStock, dataQuality } = run([item('M', 0, { ...rule('B'), classSource: 'maestro' })])

    expect(outOfStock[0]).toMatchObject({ commercialClass: 'B', classSource: 'maestro' })
    expect(dataQuality.classFromMaster).toBe(1)
  })

  it('"sin disponible" rows do not add to the arrival counters of the classic alerts', () => {
    const { dataQuality } = run([item('NA', 10, rule('A'), { availableOnHand: 0, pendingReceiptUnits: 5 })])

    expect(dataQuality.onOrderWithoutPurchaseOrder).toBe(0)
  })

  it('an item that did not go through the rule (stockRule undefined, unit fixtures) is judged as before', () => {
    const { outOfStock } = run([{ itemKey: 'LEGACY', itemCode: 'LEGACY', brand: 'X', brandKey: 'X', catalogStatus: 'DE LINEA', onHand: 0, pendingReceiptUnits: 0 }])

    expect(outOfStock).toHaveLength(1)
  })
})

describe('IC-001A-HOTFIX2: an article with no record in the Product Master is not judged', () => {
  const outside = (itemKey: string, onHand: number, extra: object = {}) => item(itemKey, onHand, rule('B', { inMaster: false }), { brandKey: 'BELDEN', brand: 'BELDEN', ...extra })

  it('enters no list (agotado, sin disponible, en riesgo): its inactive and blocked flags cannot be confirmed', () => {
    const days = window.days
    const { outOfStock, noAvailable, lowStock } = run(
      [outside('OUT', 0), outside('COMMITTED', 10, { availableOnHand: 0 }), outside('RISK', 5), item('IN-MASTER', 0, rule('A'))],
      [['RISK', days], ['COMMITTED', 0]],
    )

    expect(outOfStock.map((row: { itemKey: string }) => row.itemKey)).toEqual(['IN-MASTER'])
    expect(noAvailable).toEqual([])
    expect(lowStock).toEqual([])
  })

  it('counts them apart by brand, and the ones with no existence in the line of the excluded agotados', () => {
    const { dataQuality } = run([
      outside('A1', 0), outside('A2', 0), outside('A3', 7),
      outside('Z1', 0, { brandKey: 'UNV', brand: 'UNV' }),
      // De Línea, out of the master, with no class: counted as out of master (the first cause), not as no class
      item('NC', 0, rule(null, { inMaster: false }), { brandKey: 'UNV', brand: 'UNV' }),
      item('IN', 0, rule('A')),
    ])

    expect(dataQuality.outOfMasterByBrand).toEqual({
      BELDEN: { brandKey: 'BELDEN', items: 3, withoutStock: 2 },
      UNV: { brandKey: 'UNV', items: 2, withoutStock: 2 },
    })
    expect(dataQuality.stockRuleExcludedOutOfStock).toEqual({ outOfMaster: 4, withoutClass: 0, outOfClassRange: 0, inactiveForPurchases: 0, blockedForRequests: 0 })
  })

  it('does not count articles that are not De Línea', () => {
    expect(run([outside('X', 0, { catalogStatus: 'DESCONTINUADO' })]).dataQuality.outOfMasterByBrand).toEqual({})
  })

  it('resolveStockRule and the verdict carry it', () => {
    expect(resolveStockRule({ photoClass: 'A', masterClass: null, inMaster: false })).toMatchObject({ inMaster: false })
    expect(resolveStockRule({ photoClass: 'A', masterClass: null })).toMatchObject({ inMaster: true })
    expect(stockRuleVerdict({ stockRule: rule('A', { inMaster: false }) })).toMatchObject({ eligible: false, reason: 'outOfMaster' })
  })

  it('the loader reads whether the article has a master record (and nothing about cost)', async () => {
    const pool = {
      async query() {
        return { rows: [
          { item_key: 'IN', photo_class: 'A', commercial_status: null, inactive_for_purchases: false, block_purchase_requests: false, in_master: true },
          { item_key: 'OUT', photo_class: 'A', commercial_status: null, inactive_for_purchases: null, block_purchase_requests: null, in_master: false },
        ] }
      },
    }
    const items = await attachStockRule(pool, [{ itemKey: 'IN', catalogStatus: 'DE LINEA' }, { itemKey: 'OUT', catalogStatus: 'DE LINEA' }])

    expect(items[0].stockRule).toMatchObject({ inMaster: true })
    expect(items[1].stockRule).toMatchObject({ inMaster: false })
  })
})

describe('stockRuleVerdict and resolveStockRule', () => {
  it('takes the photo class, the master one as backup (marked), and the flags of the master', () => {
    expect(resolveStockRule({ photoClass: 'B', masterClass: 'A' })).toMatchObject({ commercialClass: 'B', classSource: 'foto' })
    expect(resolveStockRule({ photoClass: null, masterClass: 'C' })).toMatchObject({ commercialClass: 'C', classSource: 'maestro' })
    expect(resolveStockRule({ photoClass: null, masterClass: 'x', inactiveForPurchases: true })).toMatchObject({ commercialClass: null, inactiveForPurchases: true })
  })

  it('eligible only with a class A-D and no flag', () => {
    expect(stockRuleVerdict({ stockRule: rule('D') }).eligible).toBe(true)
    expect(stockRuleVerdict({ stockRule: rule('E') })).toMatchObject({ eligible: false, reason: 'outOfClassRange' })
    expect(stockRuleVerdict({ stockRule: rule(null) })).toMatchObject({ eligible: false, reason: 'withoutClass' })
    expect(stockRuleVerdict({ stockRule: null })).toMatchObject({ eligible: false, reason: 'withoutClass' })
  })
})

describe('the loaders attach the rule attributes, only for De Línea articles', () => {
  it('reads classes and flags in ONE query for the De Línea articles; the others are not read', async () => {
    const queries: { text: string; params: unknown[][] }[] = []
    const pool = {
      async query(text: string, params: unknown[][]) {
        queries.push({ text, params })

        return { rows: [{ item_key: 'A', photo_class: 'B', commercial_status: 'D', inactive_for_purchases: false, block_purchase_requests: true }] }
      },
    }
    const items = await attachStockRule(pool, [
      { itemKey: 'A', catalogStatus: 'DE LINEA' },
      { itemKey: 'Z', catalogStatus: 'DESCONTINUADO' },
      { itemKey: 'N', catalogStatus: 'DE LINEA' },
    ])

    expect(queries).toHaveLength(1)
    expect(queries[0].params[0]).toEqual(['A', 'N'])
    expect(queries[0].text).not.toMatch(/FOR\s+UPDATE|total_value|cost/i)
    expect(items[0].stockRule).toMatchObject({ commercialClass: 'B', classSource: 'foto', blockPurchaseRequests: true })
    expect(items[1].stockRule).toBeUndefined()
    expect(items[2].stockRule).toBeNull()
  })

  it('does not query when there is no De Línea article', async () => {
    const pool = { query: async () => { throw new Error('no query expected') } }

    await expect(attachStockRule(pool, [{ itemKey: 'Z', catalogStatus: 'X' }])).resolves.toHaveLength(1)
  })
})
