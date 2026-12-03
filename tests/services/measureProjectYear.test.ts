// PRJ-001C: the read-only measure of the year over year of the project invoicing (server/scripts/measureProjectYear.js).

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  COLLAPSE_THRESHOLD_MS,
  COVERAGE_BY_MONTH_QUERY,
  describeSlots,
  formatMeasurement,
  monthToMeasure,
  viewsToMeasure,
} from '../../server/scripts/measureProjectYear.js'

const SOURCE = readFileSync(join(process.cwd(), 'server', 'scripts', 'measureProjectYear.js'), 'utf8')

const window = (revenue: number) => ({ revenue, share: 0.012, grossProfit: revenue / 5, grossMargin: 0.2, projects: 3, clients: 7 })
const slots = { current: window(1000), previousYear: window(800), twoYearsBack: null, incomplete: { previousYear: false, twoYearsBack: true } }

describe('PRJ-001C the measure: month and views', () => {
  it('the month of the cutoff by default; YYYY-MM; anything else fails', () => {
    expect(monthToMeasure(null, '2026-12-03')).toBe('2026-12')
    expect(monthToMeasure('2026-11', '2026-12-03')).toBe('2026-11')
    expect(() => monthToMeasure('all', '2026-12-03')).toThrow('--month debe ser YYYY-MM')
  })

  it('"Todas" always and the brands of a PM when they are given', () => {
    expect(viewsToMeasure(null)).toEqual([{ label: 'Todas', brandKeys: null }])
    expect(viewsToMeasure('UNVUNIVIEW, ZKTECO')[1]).toEqual({ label: 'Un PM (UNVUNIVIEW, ZKTECO)', brandKeys: ['UNVUNIVIEW', 'ZKTECO'] })
  })
})

describe('PRJ-001C the measure prints the coverage, the time and the three tabs', () => {
  const result = {
    period: '2026-12',
    yearOverYear: {
      available: true,
      costHidden: false,
      declineEvaluation: { evaluable: false, minWorkingDays: 10, elapsed: 3 },
      coverage: { from: '2025-01-02', to: '2026-12-02', incomplete: ['monthly:2024', 'ytd:2024', 'fy:2024'] },
      monthly: slots,
      ytd: slots,
      annual: slots,
    },
  }

  it('says since when there are project invoices, which windows have no coverage and how long each view took', () => {
    const text = formatMeasurement([{ view: 'Todas', ms: [1500, 900], result }])

    expect(text).toContain('Todas · 2026-12 · 1500 ms / 900 ms')
    expect(text).toContain('Cobertura de facturas de proyecto: 2025-01-02 a 2026-12-02')
    expect(text).toContain('monthly:2024, ytd:2024, fy:2024')
    expect(text).toContain('SIN COBERTURA: hace 2 años')
    expect(text).toContain('espera el día hábil 10 (hoy 3)')
    expect(text).toContain('Mes equivalente')
    expect(text).toContain('Acumulado YTD')
    expect(text).toContain('Cierre anual')
  })

  it('warns when the last run of a view passes the second (the panel is collapsed, as in Marcas)', () => {
    expect(COLLAPSE_THRESHOLD_MS).toBe(1000)
    expect(formatMeasurement([{ view: 'Todas', ms: [1500, 1200], result }])).toContain('MÁS DE 1 s')
    expect(formatMeasurement([{ view: 'Todas', ms: [1500, 800], result }])).not.toContain('MÁS DE 1 s')
  })

  it('without cost access the profit is "—"; a missing window is "—", never 0', () => {
    const lines = describeSlots('Mes', slots, true).join('\n')

    expect(lines).toMatch(/Utilidad bruta\s+—\s+—\s+—/)
    expect(lines).toMatch(/Facturación de proyectos\s+\$1,000\s+\$800\s+—/)
  })

  it('an unavailable comparison says why', () => {
    expect(formatMeasurement([{ view: 'Todas', ms: [10], result: { period: '2027-03', yearOverYear: { available: false, description: 'El periodo seleccionado todavía no tiene corte de datos.' } } }])).toContain('No disponible: El periodo')
  })

  it('the coverage is read by month of the active invoices', () => {
    expect(COVERAGE_BY_MONTH_QUERY).toContain('FROM project_billings')
    expect(COVERAGE_BY_MONTH_QUERY).toContain('NOT is_voided')
  })
})

describe('PRJ-001C the measure is read only and has no copy of the rules', () => {
  it('opens the database with the shared read-only opener and never imports the pool itself', () => {
    expect(SOURCE).toContain('openReadOnlyPool')
    expect(SOURCE).not.toMatch(/from '\.\.\/db\/pool\.js'/)
  })

  it('writes nothing (EXPLAIN ANALYZE of SELECTs only) and the numbers come from the read of the endpoint', () => {
    expect(SOURCE).not.toMatch(/\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+(TABLE|INDEX|VIEW)|DROP\s+|ALTER\s+TABLE|TRUNCATE)\b/i)
    expect(SOURCE).toContain('loadProjectYearOverYear')
    expect(SOURCE).toContain('projectYearWindowsQuery')
    expect(SOURCE).toContain('windowRevenueQuery')
  })
})
