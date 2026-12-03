// PRJ-001A: the read-only measure of the project analysis module (server/scripts/measureProjects.js): it asks the same
// read as GET /api/projects and prints the indicators, the concentration and the projects that left the report.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  LEFT_THE_REPORT_QUERY,
  formatMeasurement,
  measurementOf,
  monthToMeasure,
  toCsv,
  viewsToMeasure,
} from '../../server/scripts/measureProjects.js'
import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import { loadProjectsModule } from '../../server/services/projectsService.js'

const SOURCE = readFileSync(join(process.cwd(), 'server', 'scripts', 'measureProjects.js'), 'utf8')

describe('PRJ-001A the measure: month and views', () => {
  it('the month of the cutoff by default; YYYY-MM or all; anything else fails', () => {
    expect(monthToMeasure(null, '2026-12-03')).toBe('2026-12')
    expect(monthToMeasure('2027-01', '2026-12-03')).toBe('2027-01')
    expect(monthToMeasure('all', '2026-12-03')).toBe('all')
    expect(() => monthToMeasure('2026-13', '2026-12-03')).toThrow('--month debe ser YYYY-MM')
  })

  it('"Todas" always and the brands of a PM when they are given', () => {
    expect(viewsToMeasure(null)).toEqual([{ label: 'Todas', brandKeys: null }])
    expect(viewsToMeasure('UNVUNIVIEW, ZKTECO')[1]).toEqual({ label: 'Un PM (UNVUNIVIEW, ZKTECO)', brandKeys: ['UNVUNIVIEW', 'ZKTECO'] })
  })
})

describe('PRJ-001A the measure reads the same module as the screen', () => {
  const project = (id: string, amount: string, extra: Record<string, unknown> = {}) => ({
    internal_id: id, project_id: `PROY${id}`, name: `Proyecto ${id}`, customer_name: null, primary_brand: 'UNV (UNIVIEW)', brand_key: 'UNVUNIVIEW',
    status_code: '06', status_label: '06', forecast_stage: 'mature', closing_probability: '1', estimated_billing_date: '2026-12-15',
    estimated_close_date: null, currency: 'USD', amount_to_close: amount, invoiced_amount: '0', approximate_amount: null,
    sales_executive: null, assigned_business_developer: null, assigned_product_manager: null, location: null, import_id: '20', ...extra,
  })
  const pool = {
    async query(sql: string) {
      if (/DISTINCT ON \(dataset_type\)/.test(sql)) return { rows: [{ dataset_type: 'projects', id: '20', uploaded_at: '2026-12-01T18:00:00Z' }] }
      if (/FROM projects p/.test(sql)) return { rows: [project('4019', '1221896'), project('1', '10000'), project('2', '10000')] }
      if (/COUNT\(DISTINCT internal_id\) AS projects/.test(sql)) return { rows: [{ since: null, snapshots: '0', projects: '0' }] }
      if (/FROM exchange_rates/.test(sql)) return { rows: [{ source_currency: 'USD', rate: '18' }] }
      if (/FROM brand_period_metrics/.test(sql)) return { rows: [{ brand_key: 'UNVUNIVIEW', brand_label: 'UNV (UNIVIEW)' }] }

      return { rows: [] }
    },
  }

  it('the weighted amount, the concentration alert of the big project and the missing history', async () => {
    const module = await loadProjectsModule(pool, { brandKeys: null, month: '2026-12', dataCutoff: '2026-12-03', calendar: EMPTY_CALENDAR, today: '2026-12-03', paged: false })
    const row = measurementOf({ view: { label: 'Todas' }, month: '2026-12', module })
    const text = formatMeasurement([row], [{ status_code: '06', projects: '4', usd: '25000' }])

    expect(row).toMatchObject({ alive: 3, view: 'Todas' })
    expect(row.concentration.alert).toBe(true)
    expect(row.concentration.top[0]).toMatchObject({ projectId: 'PROY4019' })
    expect(text).toContain('proyectos vivos: 3')
    expect(text).toContain('ALERTA')
    expect(text).toContain('PROY4019')
    expect(text).toContain('(sin historial todavía)')
    expect(text).toContain('etapa 06: 4 proyectos')
    expect(toCsv(module.rows).split('\n')).toHaveLength(4)
  })

  it('the projects that left the report are the ones NOT in the latest load (the rule of the close)', () => {
    expect(LEFT_THE_REPORT_QUERY).toContain('p.import_id IS DISTINCT FROM')
    expect(LEFT_THE_REPORT_QUERY).toContain("i.dataset_type = 'projects' AND i.status = 'completed'")
  })
})

describe('PRJ-001A the measure is read only and has no copy of the rules', () => {
  it('opens the database with the shared read-only opener and never imports the pool itself', () => {
    expect(SOURCE).toContain('openReadOnlyPool')
    expect(SOURCE).not.toMatch(/from '\.\.\/db\/pool\.js'/)
  })

  it('writes nothing, and the numbers come from the module (no second SQL for them)', () => {
    expect(SOURCE).not.toMatch(/\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+(TABLE|INDEX|VIEW)|DROP\s+|ALTER\s+TABLE|TRUNCATE)\b/i)
    expect(SOURCE).toContain('loadProjectsModule')
  })
})
