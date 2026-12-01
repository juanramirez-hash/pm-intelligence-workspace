// MB-003-HOTFIX1/2: the model of the items of a page of rows (Mi día "agotados" and
// "por agotarse", and the "agotados" of the Productos tab). The source is
// sales_facts.model (the column the sales queries use), with the model of the
// inventory positions for an item without sales. HOTFIX2: read through the
// (brand_key(brand), sale_date) index with the brands of the page, with the SAME
// result as before. 3C: an article with no brand shows only its key (no query).

import { describe, expect, it, vi } from 'vitest'

import {
  attachItemModels,
  itemModelsQuery,
  loadItemModels,
} from '../../server/services/myDayAvailabilityService.js'

const flat = (sql: string) => sql.replace(/\s+/g, ' ').trim()
const KEY = "UPPER(BTRIM(REGEXP_REPLACE(f.product_name, '\\s+', ' ', 'g')))"

describe('MB-003-HOTFIX2 the query of the models', () => {
  const { sql, params } = itemModelsQuery(['CB02BBEL03'], '2026-11-30', 41, ['BELDEN'])
  const text = flat(sql)

  it('filters the sales by the brands of the page and the date range FIRST (idx_sales_facts_brand_key_sale_date), then by the key', () => {
    expect(text).toContain("FROM sales_facts f WHERE brand_key(f.brand) = ANY($4::TEXT[]) AND f.sale_date >= ($2::DATE - INTERVAL '24 months')::DATE")
    expect(text.indexOf('brand_key(f.brand) = ANY($4::TEXT[])')).toBeLessThan(text.indexOf('= ANY($1::TEXT[])'))
    expect(params).toEqual([['CB02BBEL03'], '2026-11-30', 41, ['BELDEN']])
  })

  it('the key is normalized on the ARTICLE column exactly as before (itemKeySql), so the result is the same', () => {
    expect(text).toContain(`${KEY} = ANY($1::TEXT[])`)
    expect(text).toContain(`${KEY} AS item_key`)
  })

  it('the cheap test (the row has a model) goes before the regular expression', () => {
    expect(text.indexOf("NULLIF(BTRIM(f.model), '') IS NOT NULL")).toBeLessThan(text.indexOf(`${KEY} = ANY($1::TEXT[])`))
  })

  it('the positions of the inventory import are filtered by the same brands and by the import', () => {
    expect(text).toContain('FROM inventory_snapshots WHERE brand_key(brand) = ANY($4::TEXT[]) AND import_id = $3::BIGINT')
  })

  it('there is no query without the brand filter any more (3C): it is always by brand', () => {
    expect(itemModelsQuery(['A'], '2026-11-30', undefined, ['X']).params).toEqual([['A'], '2026-11-30', null, ['X']])
    expect(flat(itemModelsQuery(['A'], '2026-11-30', 41, ['X']).sql).match(/brand_key\(/g)).toHaveLength(2)
  })

  it('is a SELECT', () => {
    expect(sql.replace(/'[^']*'/g, '')).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE)\b/)
  })
})

// The same result: the new query keeps exactly the rows of the old one that belong to
// the brands of the page, and the model of an article is the same MAX of its rows.
describe('MB-003-HOTFIX2 same keys, same models', () => {
  interface Sale { product: string, model: string | null, brand: string, date: string }

  const itemKey = (name: string) => name.replace(/\s+/g, ' ').trim().toUpperCase()
  const cleaned = (model: string | null) => (model === null || model.trim() === '' ? null : model.trim())
  const SALES: Sale[] = [
    { product: 'CB02BBEL03', model: '5302UE 008U1000', brand: 'BELDEN', date: '2026-10-01' },
    { product: 'cb02bbel03 ', model: '5302UE 008U1000', brand: 'BELDEN', date: '2025-01-15' },
    { product: 'CB02  BBEL03', model: '5302UE 0080000', brand: 'BELDEN', date: '2025-06-01' },
    { product: 'FDSD012P9', model: '   ', brand: 'UNV', date: '2026-09-01' },
    { product: 'FDSD012P9', model: 'DS-2CD 5326', brand: 'UNV', date: '2026-02-01' },
    { product: 'SINMODELO', model: null, brand: 'UNV', date: '2026-09-01' },
    { product: 'OTRA', model: 'X-1', brand: 'ZKTECO', date: '2026-09-01' },
    { product: 'VIEJA', model: 'Y-1', brand: 'UNV', date: '2023-01-01' },
  ]
  const SINCE = '2024-11-30'

  /** The query of HOTFIX1: every brand, the 24 months, the key compared on the column. */
  function oldModels(keys: string[]) {
    const found = new Map<string, string>()

    for (const sale of SALES.filter((item) => item.date >= SINCE && keys.includes(itemKey(item.product)))) {
      const model = cleaned(sale.model)

      if (model !== null && (found.get(itemKey(sale.product)) ?? '') < model) {
        found.set(itemKey(sale.product), model)
      }
    }

    return found
  }

  /** HOTFIX2: the brands of the page first, the cheap test, then the key. */
  function newModels(keys: string[], brands: string[]) {
    const found = new Map<string, string>()

    for (const sale of SALES) {
      const model = cleaned(sale.model)

      if (brands.includes(sale.brand) && sale.date >= SINCE && model !== null && keys.includes(itemKey(sale.product))) {
        if ((found.get(itemKey(sale.product)) ?? '') < model) {
          found.set(itemKey(sale.product), model)
        }
      }
    }

    return found
  }

  it('the same keys give the same models (an article keeps its brand): MAX of its rows, normalized key, 24 months', () => {
    const keys = ['CB02BBEL03', 'FDSD012P9', 'SINMODELO', 'VIEJA']
    const before = oldModels(keys)
    const after = newModels(keys, ['BELDEN', 'UNV'])

    expect([...after.entries()].sort()).toEqual([...before.entries()].sort())
    expect(after.get('CB02BBEL03')).toBe('5302UE 008U1000')
    expect(after.get('FDSD012P9')).toBe('DS-2CD 5326')
    // No model, or a sale older than 24 months: no model (the key alone), as before.
    expect(after.has('SINMODELO')).toBe(false)
    expect(after.has('VIEJA')).toBe(false)
  })

  it('the cheap test is the same condition as the old NULLIF: null, empty and blanks are no model', () => {
    for (const model of [null, '', '   ', 'X', ' X ', 'DS-2CD 5326']) {
      const old = (model === null ? null : model.trim() === '' ? null : model.trim()) !== null
      const cheap = model !== null && model.trim() !== ''

      expect(cheap, String(model)).toBe(old)
    }
  })

  it('the only rows left out are those of other brands, which are not on the page', () => {
    const keys = ['OTRA', 'CB02BBEL03']

    expect([...newModels(keys, ['BELDEN']).keys()]).toEqual(['CB02BBEL03'])
    expect([...oldModels(keys).keys()].sort()).toEqual(['CB02BBEL03', 'OTRA'])
  })
})

describe('MB-003-HOTFIX2 the rows of a page', () => {
  it('reads the models of the brands of the rows in ONE query (not one per brand)', async () => {
    const query = vi.fn(async () => ({ rows: [{ item_key: 'CB02BBEL03', model: '5302UE 008U1000' }, { item_key: 'FDSD012P9', model: 'DS-2CD 5326' }] }))
    const rows = await attachItemModels(
      { query },
      [
        { itemKey: 'CB02BBEL03', itemCode: 'CB02BBEL03', brandKey: 'BELDEN' },
        { itemKey: 'FDSD012P9', itemCode: 'FDSD012P9', brandKey: 'UNVUNIVIEW' },
        { itemKey: 'SINMODELO', itemCode: 'SINMODELO', brandKey: 'BELDEN' },
      ],
      '2026-11-30',
      41,
    )

    expect(rows.map((row) => row.model)).toEqual(['5302UE 008U1000', 'DS-2CD 5326', null])
    expect(query).toHaveBeenCalledTimes(1)
    expect(query.mock.calls[0]?.[1]).toEqual([['CB02BBEL03', 'FDSD012P9', 'SINMODELO'], '2026-11-30', 41, ['BELDEN', 'UNVUNIVIEW']])
  })

  it('an article with no brand shows only its key: model null and it is NOT asked for', async () => {
    const query = vi.fn(async () => ({ rows: [{ item_key: 'CON', model: 'M-CON' }, { item_key: 'SIN', model: 'NO-DEBE-SALIR' }] }))
    const rows = await attachItemModels(
      { query },
      [{ itemKey: 'CON', itemCode: 'CON', brandKey: 'BELDEN' }, { itemKey: 'SIN', itemCode: 'SIN', brandKey: null }],
      '2026-11-30',
      41,
    )

    expect(rows.map((row) => [row.itemKey, row.model])).toEqual([['CON', 'M-CON'], ['SIN', null]])
    // One query, with the branded article only.
    expect(query).toHaveBeenCalledTimes(1)
    expect(query.mock.calls[0]?.[1]).toEqual([['CON'], '2026-11-30', 41, ['BELDEN']])
  })

  it('a page with only unbranded articles runs no query at all', async () => {
    const query = vi.fn()
    const rows = await attachItemModels({ query }, [{ itemKey: 'SIN', itemCode: 'SIN', brandKey: null }, { itemKey: 'VACIA', itemCode: 'VACIA', brandKey: '' }], '2026-11-30', 41)

    expect(rows.map((row) => row.model)).toEqual([null, null])
    expect(query).not.toHaveBeenCalled()
  })

  it('attaches the model to each row; an item without model keeps null (the key alone)', async () => {
    const query = vi.fn(async () => ({ rows: [{ item_key: 'CB02BBEL03', model: '5302UE 008U1000' }] }))
    const rows = await attachItemModels({ query }, [{ itemKey: 'CB02BBEL03', itemCode: 'CB02BBEL03', brandKey: 'BELDEN' }, { itemKey: 'SINMODELO', itemCode: 'SINMODELO', brandKey: 'BELDEN' }], '2026-11-30', 41)

    expect(rows).toEqual([
      { itemKey: 'CB02BBEL03', itemCode: 'CB02BBEL03', brandKey: 'BELDEN', model: '5302UE 008U1000' },
      { itemKey: 'SINMODELO', itemCode: 'SINMODELO', brandKey: 'BELDEN', model: null },
    ])
  })

  it('no rows, no cutoff or no brands: no query at all', async () => {
    const query = vi.fn()

    expect(await loadItemModels({ query }, [], '2026-11-30', 41, ['BELDEN'])).toEqual(new Map())
    expect(await loadItemModels({ query }, ['A'], null, 41, ['BELDEN'])).toEqual(new Map())
    expect(await loadItemModels({ query }, ['A'], '2026-11-30', 41, [])).toEqual(new Map())
    expect(await attachItemModels({ query }, [], '2026-11-30', 41)).toEqual([])
    expect(query).not.toHaveBeenCalled()
  })
})
