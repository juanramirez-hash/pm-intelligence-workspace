// MB-002-HOTFIX1: the read-only diagnostic of the project pipeline (server/scripts/pipelineProjectsReport.js).
// It must use the rules of the close (not its own), classify the date of each project, say why one does not
// enter, show the import it comes from and the invoices it has, and write nothing.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  BILLINGS_QUERY,
  IMPORTS_QUERY,
  PROJECTS_QUERY,
  buildPipelineRows,
  classOfDate,
  formatCsv,
  formatTotals,
  ruleImpact,
  totalsBy,
} from '../../server/scripts/pipelineProjectsReport.js'

const MONTH_START = '2026-12-01'
const MONTH_END = '2026-12-31'

const project = (overrides: Record<string, unknown> = {}) => ({
  projectId: 'PROY1',
  name: 'Proyecto uno',
  customerName: 'Cliente',
  brandLabel: 'UNV (UNIVIEW)',
  brandKey: 'UNVUNIVIEW',
  statusCode: '06',
  stage: 'mature',
  estimatedBillingDate: '2026-12-15',
  currency: 'USD',
  amountToClose: 1000,
  importId: 20,
  ...overrides,
})

const IMPORTS = [
  { id: 20, file_name: 'proyectos-dic.xlsx', uploaded_at: '2026-12-01T18:00:00Z', completed_at: '2026-12-01T18:01:00Z' },
  { id: 12, file_name: 'proyectos-oct.xlsx', uploaded_at: '2026-10-05T18:00:00Z', completed_at: '2026-10-05T18:01:00Z' },
]

function rowsFor(projects: unknown[], overrides: Record<string, unknown> = {}) {
  return buildPipelineRows({
    projects,
    rates: new Map([['MXN', 1], ['USD', 20]]),
    billed: new Map<string, number>(),
    billings: new Map(),
    imports: IMPORTS,
    latestImportId: 20,
    brandScope: new Set(['UNVUNIVIEW']),
    monthStart: MONTH_START,
    periodEnd: MONTH_END,
    closing: true,
    projectsImport: { importId: 20 },
    ...overrides,
  })
}

describe('MB-002-HOTFIX1 pipeline report: classes of billing date', () => {
  it('vencida (before the month), del mes, futura and without date', () => {
    expect(classOfDate('2026-11-30', MONTH_START, MONTH_END)).toBe('vencida')
    expect(classOfDate('2026-12-01', MONTH_START, MONTH_END)).toBe('del mes')
    expect(classOfDate('2026-12-31', MONTH_START, MONTH_END)).toBe('del mes')
    expect(classOfDate('2027-01-01', MONTH_START, MONTH_END)).toBe('futura')
    expect(classOfDate(null, MONTH_START, MONTH_END)).toBe('sin fecha')
  })
})

describe('MB-002-HOTFIX1 pipeline report: what each project adds, with the rule of the close', () => {
  it('a project of the month enters: MXN with the rate, 80 % for stage 06 and 60 % for 05', () => {
    const [row06, row05] = rowsFor([project(), project({ projectId: 'PROY2', statusCode: '05' })])

    expect(row06).toMatchObject({ class: 'del mes', enters: true, reason: null, amountMxn: 20_000, netMxn: 20_000, weightedMxn: 16_000 })
    expect(row05).toMatchObject({ enters: true, weightedMxn: 12_000 })
  })

  it('what the project already billed after the last import is subtracted (it is in the real sales)', () => {
    const [row] = rowsFor([project()], { billed: new Map([['PROY1', 5_000]]) })

    expect(row).toMatchObject({ billedAfterImportMxn: 5_000, netMxn: 15_000, weightedMxn: 12_000 })
  })

  it('a date before the month (vencida) or after it does not enter, and says why', () => {
    const rows = rowsFor([project({ projectId: 'OLD', estimatedBillingDate: '2026-10-31' }), project({ projectId: 'LATER', estimatedBillingDate: '2027-02-01' })])

    expect(rows.map((row: { class: string, enters: boolean, reason: string }) => [row.class, row.enters, row.reason])).toEqual([
      ['vencida', false, 'la fecha por facturar es vencida'],
      ['futura', false, 'la fecha por facturar es futura'],
    ])
  })

  it('the reasons it does not enter: stage, brand outside "Todas", currency without rate, closed month, no projects import', () => {
    const reason = (project_: Record<string, unknown>, extra: Record<string, unknown> = {}) => rowsFor([project(project_)], extra)[0].reason

    expect(reason({ stage: 'early' })).toBe('etapa early')
    expect(reason({ brandKey: 'OTRA' })).toContain('fuera de "Todas"')
    expect(reason({ currency: 'EUR' })).toBe('missing-rate')
    expect(reason({ amountToClose: 0 })).toBe('invalid-amount')
    expect(reason({}, { closing: false })).toBe('mes cerrado o sin días hábiles restantes')
    expect(reason({}, { projectsImport: null })).toBe('sin carga de proyectos')
  })

  it('a project without a brand counts in "Todas"', () => {
    expect(rowsFor([project({ brandKey: null, brandLabel: null })])[0].enters).toBe(true)
  })

  it('the import it comes from: the latest one, or an earlier one whose row stayed in the table', () => {
    const [latest, earlier] = rowsFor([project(), project({ projectId: 'STALE', importId: 12 })])

    expect(latest).toMatchObject({ importId: 20, importFile: 'proyectos-dic.xlsx', fromLatestImport: true })
    expect(earlier).toMatchObject({ importId: 12, importFile: 'proyectos-oct.xlsx', importDate: '2026-10-05', fromLatestImport: false })
  })

  it('the invoices of the project in project_billings travel with it', () => {
    const invoices = { lines: 3, documents: 2, lastBillingDate: '2026-11-20', linesAfterImport: 1, linesInMonth: 0 }
    const [row] = rowsFor([project()], { billings: new Map([['PROY1', invoices]]) })

    expect(row.invoices).toEqual(invoices)
    expect(rowsFor([project()])[0].invoices).toMatchObject({ lines: 0, documents: 0, lastBillingDate: null })
  })
})

describe('MB-002-HOTFIX1 pipeline report: totals and output', () => {
  const rows = rowsFor([
    project({ projectId: 'A', amountToClose: 1000 }),
    project({ projectId: 'B', statusCode: '05', amountToClose: 500, importId: 12 }),
    project({ projectId: 'C', estimatedBillingDate: '2026-10-01', amountToClose: 200 }),
  ], { billings: new Map([['A', { lines: 2, documents: 1, lastBillingDate: '2026-11-01', linesAfterImport: 0, linesInMonth: 0 }]]) })

  it('totals by stage and class of date', () => {
    const totals = totalsBy(rows, (row: { statusCode: string, class: string }) => `${row.statusCode} · ${row.class}`)

    expect(totals.map((group: { key: string, count: number }) => [group.key, group.count])).toEqual([['05 · del mes', 1], ['06 · del mes', 1], ['06 · vencida', 1]])
    expect(totals.find((group: { key: string }) => group.key === '06 · del mes')).toMatchObject({ amountMxn: 20_000, weightedMxn: 16_000, withInvoices: 1, earlierImport: 0 })
    expect(totals.find((group: { key: string }) => group.key === '05 · del mes')).toMatchObject({ earlierImport: 1 })
  })

  it('totals of what enters, by origin import: PRJ-001A, only the latest load enters', () => {
    const entering = rows.filter((row: { enters: boolean }) => row.enters)
    const byImport = totalsBy(entering, (row: { importId: number, fromLatestImport: boolean }) => `#${row.importId} ${row.fromLatestImport ? '(última)' : '(anterior)'}`)

    expect(byImport.map((group: { key: string, count: number }) => [group.key, group.count])).toEqual([['#20 (última)', 1]])
    expect(formatTotals('Titulo', byImport)[0]).toBe('Titulo')
  })

  it('the CSV has every project (also the ones that do not enter) with its reason and origin', () => {
    const csv = formatCsv(rows).split('\n')

    expect(csv[0]).toContain('proyecto,nombre')
    expect(csv).toHaveLength(4)
    expect(csv[3]).toContain('"la fecha por facturar es vencida"')
    expect(csv[2]).toContain('"proyectos-oct.xlsx"')
    expect(csv[2]).toContain('"no"')
  })
})

describe('PRJ-001A pipeline report: the close counts ONLY the projects of the latest load', () => {
  const rows = rowsFor([
    project({ projectId: 'LIVE', amountToClose: 1000 }),
    project({ projectId: 'GONE', amountToClose: 5000, importId: 12 }),
    project({ projectId: 'GONE-OCT', amountToClose: 700, importId: 12, estimatedBillingDate: '2026-10-01' }),
  ])
  const byId = (id: string) => rows.find((row: { projectId: string }) => row.projectId === id)

  it('a project of an older load does not enter, and the reason says why', () => {
    expect(byId('LIVE')).toMatchObject({ enters: true, fromLatestImport: true, reason: null })
    expect(byId('GONE')).toMatchObject({ enters: false, fromLatestImport: false, reason: 'no viene en la última carga de proyectos', weightedMxn: 80_000 })
  })

  it('the other reasons keep their priority (a project of an older load with a past date is "vencida" first)', () => {
    expect(byId('GONE-OCT')).toMatchObject({ enters: false, reason: 'la fecha por facturar es vencida', enteredBeforeRule: false })
  })

  it('the impact of the rule: what would have entered and no longer does, by brand, with its weighted amount', () => {
    const impact = ruleImpact(rows)

    expect(impact.projects).toBe(1)
    expect(impact.weightedMxn).toBe(80_000)
    expect(impact.amountMxn).toBe(100_000)
    expect(impact.byBrand.map((group: { key: string, count: number }) => [group.key, group.count])).toEqual([['UNV (UNIVIEW)', 1]])
    expect(impact.top[0]).toMatchObject({ projectId: 'GONE' })
  })

  it('without a projects load nothing is "from the latest load" and nothing enters', () => {
    const none = rowsFor([project()], { latestImportId: null, projectsImport: null })

    expect(none[0]).toMatchObject({ enters: false, fromLatestImport: false })
  })

  it('the CSV says which ones would have entered without the rule', () => {
    expect(formatCsv(rows).split('\n')[0]).toContain('habria_entrado_sin_la_regla')
  })
})

describe('MB-002-HOTFIX1 pipeline report: read only and with the rules of the close', () => {
  const source = readFileSync(join(process.cwd(), 'server', 'scripts', 'pipelineProjectsReport.js'), 'utf8')

  it('only SELECTs: no INSERT, UPDATE, DELETE nor DDL', () => {
    for (const query of [PROJECTS_QUERY, IMPORTS_QUERY, BILLINGS_QUERY]) {
      expect(query.trim().toUpperCase().startsWith('SELECT')).toBe(true)
    }

    expect(source).not.toMatch(/\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+(TABLE|INDEX|VIEW)|DROP\s+|ALTER\s+TABLE|TRUNCATE)\b/i)
  })

  it('it opens the database with the shared read-only opener (env first, PGOPTIONS, SHOW) and never imports the pool itself', () => {
    expect(source).toContain('openReadOnlyPool')
    expect(source).not.toMatch(/from '\.\.\/db\/pool\.js'/)
  })

  it('the amounts come from the functions of the close, not from a copy of the rule', () => {
    for (const name of ['pipelineContribution', 'loadBilledAfterImport', 'loadExchangeRates', 'computeForecast', 'loadActiveBrandKeys']) {
      expect(source, name).toContain(name)
    }
  })

  it('lists the stages 05 and 06 of the close, without duplicates', () => {
    expect(PROJECTS_QUERY).toContain('p.status_code = ANY($1::TEXT[]) AND NOT p.is_duplicate')
    expect(BILLINGS_QUERY).toContain('NOT b.is_voided')
  })
})
