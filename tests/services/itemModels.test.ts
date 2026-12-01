// MB-003-HOTFIX1: the model of the items of a page of rows (Mi día "agotados" and
// "por agotarse", and the "agotados" of the Productos tab). The source is
// sales_facts.model (the column the sales queries use), with the model of the
// inventory positions for an item without sales.

import { describe, expect, it, vi } from 'vitest'

import {
  attachItemModels,
  itemModelsQuery,
  loadItemModels,
} from '../../server/services/myDayAvailabilityService.js'

const flat = (sql: string) => sql.replace(/\s+/g, ' ').trim()

describe('MB-003-HOTFIX1 model of the items', () => {
  it('reads sales_facts.model of the last 24 months and the model of the inventory import', () => {
    const { sql, params } = itemModelsQuery(['CB02BBEL03'], '2026-11-30', 41)
    const text = flat(sql)

    expect(text).toContain("NULLIF(BTRIM(model), '') AS model FROM sales_facts")
    expect(text).toContain("sale_date >= ($2::DATE - INTERVAL '24 months')::DATE")
    expect(text).toContain("NULLIF(BTRIM(model), '') AS model FROM inventory_snapshots WHERE import_id = $3::BIGINT")
    expect(text).toContain('WHERE model IS NOT NULL GROUP BY 1')
    expect(params).toEqual([['CB02BBEL03'], '2026-11-30', 41])
    expect(sql.replace(/'[^']*'/g, '')).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE)\b/)
  })

  it('without an inventory import the positions are not read (null)', () => {
    expect(itemModelsQuery(['A'], '2026-11-30', undefined).params[2]).toBeNull()
  })

  it('attaches the model to each row; an item without model keeps null (the key alone)', async () => {
    const query = vi.fn(async () => ({ rows: [{ item_key: 'CB02BBEL03', model: '5302UE 008U1000' }] }))
    const rows = await attachItemModels({ query }, [{ itemKey: 'CB02BBEL03', itemCode: 'CB02BBEL03' }, { itemKey: 'SINMODELO', itemCode: 'SINMODELO' }], '2026-11-30', 41)

    expect(rows).toEqual([
      { itemKey: 'CB02BBEL03', itemCode: 'CB02BBEL03', model: '5302UE 008U1000' },
      { itemKey: 'SINMODELO', itemCode: 'SINMODELO', model: null },
    ])
    expect(query).toHaveBeenCalledTimes(1)
  })

  it('no rows or no cutoff: no query at all', async () => {
    const query = vi.fn()

    expect(await loadItemModels({ query }, [], '2026-11-30', 41)).toEqual(new Map())
    expect(await loadItemModels({ query }, ['A'], null, 41)).toEqual(new Map())
    expect(await attachItemModels({ query }, [], '2026-11-30', 41)).toEqual([])
    expect(query).not.toHaveBeenCalled()
  })
})
