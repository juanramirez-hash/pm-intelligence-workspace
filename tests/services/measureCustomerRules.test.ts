// CU-001B-HOTFIX1: the read-only measure of the rules of Clientes (server/scripts/measureCustomerRules.js): it asks the
// same read as GET /api/customers and prints the universe, the recovered and the ones that require attention.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  formatMeasurement,
  measurementRow,
  periodsToMeasure,
  toCsv,
  viewsToMeasure,
} from '../../server/scripts/measureCustomerRules.js'
import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import { loadCustomerDirectory } from '../../server/services/customersService.js'

const SOURCE = readFileSync(join(process.cwd(), 'server', 'scripts', 'measureCustomerRules.js'), 'utf8')

describe('CU-001B-HOTFIX1 the measure: months and views', () => {
  it('without --periods: the month of the cutoff and the one before (December and November)', () => {
    expect(periodsToMeasure(null, '2026-12-03')).toEqual(['2026-12', '2026-11'])
    expect(periodsToMeasure(null, '2026-01-20')).toEqual(['2026-01', '2025-12'])
  })

  it('--periods is validated', () => {
    expect(periodsToMeasure('2026-12, 2026-11', '2026-12-03')).toEqual(['2026-12', '2026-11'])
    expect(() => periodsToMeasure('2026-13', '2026-12-03')).toThrow('--periods debe ser YYYY-MM')
  })

  it('"Todos" always, and the brands of a PM when they are given', () => {
    expect(viewsToMeasure(null)).toEqual([{ label: 'Todos', brandKeys: null }])
    expect(viewsToMeasure('UNVUNIVIEW, ZKTECO')).toEqual([
      { label: 'Todos', brandKeys: null },
      { label: 'Un PM (UNVUNIVIEW, ZKTECO)', brandKeys: ['UNVUNIVIEW', 'ZKTECO'] },
    ])
  })
})

describe('CU-001B-HOTFIX1 the measure reads the same directory as the screen', () => {
  const fact = (id: string, overrides: Record<string, unknown> = {}) => ({
    customer_id: id, sales_name: id, master_name: null, first_period: '2025-01', last_sale: '2026-12-02',
    previous_purchase: '2026-11-20', first_purchase: '2026-12-02', revenue: '1000', current_rows: '1',
    previous_revenue: '0', previous_rows: '0', excluded: false, to_recover: false, ...overrides,
  })
  const pool = {
    async query(arg: string | { text: string }) {
      const text = typeof arg === 'string' ? arg : arg.text

      if (/WITH hist AS/.test(text)) {
        return {
          rows: [
            fact('BACK', { previous_purchase: '2026-08-01' }),
            fact('NEW', { first_period: '2026-12', previous_purchase: null }),
            fact('STEADY'),
            fact('IDLE', { last_sale: '2026-08-20', previous_purchase: '2026-08-20', first_purchase: null, current_rows: '0', revenue: '0' }),
            fact('GONE', { last_sale: '2026-03-01', previous_purchase: '2026-03-01', first_purchase: null, current_rows: '0', revenue: '0' }),
          ],
        }
      }

      return { rows: [] }
    },
  }

  it('on day 3 of December the recovered ones are the ones that came back after 90 days or more, not the ones outside the comparable window', async () => {
    const directory = await loadCustomerDirectory(pool, {
      brandKeys: null, period: '2026-12', cutoff: '2026-12-03', calendar: EMPTY_CALENDAR, sections: ['summary'], limit: 1, offset: 0,
    })
    const row = measurementRow({ period: '2026-12', view: { label: 'Todos', brandKeys: null }, directory })

    expect(row).toMatchObject({ universe: 5, new: 1, recovered: 1, active: 1, inactive: 1, lost: 1, idle: 2, attention: 0, evaluable: false })
    // CU-001B-HOTFIX2: inactive and lost are the status; they are not attention.
    expect(row.attentionByReason).toEqual({ to_recover: 0, decline: 0 })
  })

  it('the text and the CSV have the numbers of every period and view', async () => {
    const directory = await loadCustomerDirectory(pool, {
      brandKeys: null, period: '2026-12', cutoff: '2026-12-03', calendar: EMPTY_CALENDAR, sections: ['summary'], limit: 1, offset: 0,
    })
    const rows = [measurementRow({ period: '2026-12', view: { label: 'Todos', brandKeys: null }, directory })]
    const text = formatMeasurement(rows)

    expect(text).toContain('2026-12 · Todos')
    expect(text).toContain('RECUPERADOS 1')
    expect(text).toContain('REQUIEREN ATENCIÓN: 0 (por recuperar 0 · caída 0)')
    expect(text).toContain('INACTIVOS Y PERDIDOS (estado): 2')
    expect(text).toContain('día hábil 3 de')
    expect(toCsv(rows).split('\n')).toHaveLength(2)
    expect(toCsv(rows).split('\n')[1]).toContain('2026-12,"Todos"')
  })
})

describe('CU-001B-HOTFIX1 the measure is read only and has no copy of the rules', () => {
  it('opens the database with the shared read-only opener and never imports the pool itself', () => {
    expect(SOURCE).toContain('openReadOnlyPool')
    expect(SOURCE).not.toMatch(/from '\.\.\/db\/pool\.js'/)
  })

  it('writes nothing', () => {
    expect(SOURCE).not.toMatch(/\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+(TABLE|INDEX|VIEW)|DROP\s+|ALTER\s+TABLE|TRUNCATE)\b/i)
  })

  it('the numbers come from the read of the screen (loadCustomerDirectory), not from a second SQL', () => {
    expect(SOURCE).toContain('loadCustomerDirectory')
    expect(SOURCE).not.toMatch(/\bSELECT\b/)
  })
})
