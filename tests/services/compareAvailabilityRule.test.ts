// PR-001A-HOTFIX1: the read-only comparison of the availability of Mi día under the old rule (the existence of every warehouse)
// and the new one (the commercial existence, without the warehouse of the projects).

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { resolveSalesWindow } from '../../server/services/myDayAvailabilityRules.js'
import { compareAvailability, formatComparison } from '../../server/scripts/compareAvailabilityRule.js'

const CUTOFF = '2026-11-24'
const WINDOW = resolveSalesWindow(CUTOFF)!
const SOURCE = readFileSync(join(process.cwd(), 'server', 'scripts', 'compareAvailabilityRule.js'), 'utf8')

const item = (key: string, total: number, projects: number, overrides: Record<string, unknown> = {}) => ({
  itemKey: key,
  itemCode: key,
  brand: 'UNV (UNIVIEW)',
  brandKey: 'UNVUNIVIEW',
  catalogStatus: 'DE LINEA',
  lastSaleDate: null,
  totalOnHand: total,
  projectsOnHand: projects,
  onHand: total - projects,
  pendingReceiptUnits: 0,
  ...overrides,
})

describe('PR-001A-HOTFIX1 the availability of Mi día with the commercial existence', () => {
  // 92 units in the window = 1 a day.
  const sales = new Map([['HIDDEN', 92], ['LOW', 92], ['FINE', 92], ['NODEMAND', 0], ['OUT', 92], ['OLDLOW', 92]])
  const items = [
    // 50 in the projects warehouse only: before it was in stock (50 days), now it is out of stock with demand.
    item('HIDDEN', 50, 50),
    // 60 in total: before 60 days of coverage (fine), now 20 commercial: low stock.
    item('LOW', 60, 40),
    // The projects warehouse does not matter here.
    item('FINE', 200, 0),
    // Stock only in projects but nobody buys it: out of stock WITHOUT demand now.
    item('NODEMAND', 10, 10),
    // Already out of stock before and now.
    item('OUT', 0, 0),
    // Low before (20 days) and also low now (10 days).
    item('OLDLOW', 20, 10),
    // Not de línea: never classified.
    item('OTHER', 0, 0, { catalogStatus: 'DESCONTINUADO' }),
  ]
  const result = compareAvailability({ items, salesByItem: sales, window: WINDOW, cutoff: CUTOFF })

  it('counts every group under the two rules', () => {
    expect(result.before).toEqual({ 'out-of-stock-with-demand': 1, 'out-of-stock': 0, 'low-stock': 1 })
    expect(result.after).toEqual({ 'out-of-stock-with-demand': 2, 'out-of-stock': 1, 'low-stock': 2 })
  })

  it('lists the articles that change group, with the existence of each warehouse kind', () => {
    expect(result.articles).toBe(7)
    expect(result.withProjectsStock).toBe(4)
    expect(result.changes.map((change) => [change.itemKey, change.from, change.to])).toEqual([
      ['HIDDEN', 'none', 'out-of-stock-with-demand'],
      ['LOW', 'none', 'low-stock'],
      ['NODEMAND', 'none', 'out-of-stock'],
    ])
    expect(result.changes.find((change) => change.itemKey === 'HIDDEN')).toMatchObject({ totalOnHand: 50, onHand: 0, projectsOnHand: 50, units: 92 })
    expect(result.transitions.reduce((total, transition) => total + transition.count, 0)).toBe(3)
  })

  it('an article that does not change group is not listed', () => {
    const keys = result.changes.map((change) => change.itemKey)

    for (const key of ['FINE', 'OUT', 'OLDLOW', 'OTHER']) {
      expect(keys).not.toContain(key)
    }
  })

  it('says it in words: how many change and which ones, in Spanish', () => {
    const text = formatComparison(result, { scope: 'todas las marcas', cutoff: CUTOFF, limit: 2 })

    expect(text).toContain('regla anterior (existencia de todos los almacenes) contra regla nueva (existencia comercial, sin PROYECTOS)')
    expect(text).toContain('Agotados con demanda')
    expect(text).toContain('antes      1 · ahora      2 · cambio +1')
    expect(text).toContain('Artículos que cambian de grupo: 3')
    expect(text).toContain('Sin alerta → Agotado con demanda: 1')
    expect(text).toContain('HIDDEN · Sin alerta → Agotado con demanda')
  })

  it('without any warehouse of the projects nothing changes', () => {
    const same = compareAvailability({ items: [item('A', 10, 0), item('B', 0, 0)], salesByItem: new Map([['A', 920], ['B', 5]]), window: WINDOW, cutoff: CUTOFF })

    expect(same.changes).toEqual([])
    expect(same.before).toEqual(same.after)
  })
})

describe('PR-001A-HOTFIX1 the comparison is read only and has no copy of the rules', () => {
  it('opens the database with the shared read-only opener and never imports the pool itself', () => {
    expect(SOURCE).toContain('openReadOnlyPool')
    expect(SOURCE).not.toMatch(/from '\.\.\/db\/pool\.js'/)
  })

  it('writes nothing, and the rules are the ones of Mi día (buildStockAlerts and the inventory loaders)', () => {
    expect(SOURCE).not.toMatch(/\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+(TABLE|INDEX|VIEW)|DROP\s+|ALTER\s+TABLE|TRUNCATE)\b/i)
    expect(SOURCE).toContain('buildStockAlerts')
    expect(SOURCE).toContain('loadInventoryView')
    expect(SOURCE).toContain('loadItemSales')
  })
})
