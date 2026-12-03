// PRJ-001: the reads and the assembly of the project analysis module (server/services/projectsService.js), with a pool
// that answers each query by its text: the alive projects (latest load only), the scope by primary or billed brand,
// the amounts with the rates and the stage probabilities of the month close, the % facturado, the moved dates (with a
// simulated history), the concentration and the Excel rows.

import { describe, expect, it } from 'vitest'

import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import { pipelineContribution } from '../../server/services/forecastRules.js'
import {
  aliveProjectsQuery,
  billedMonthQuery,
  billedMonthTotal,
  buildProjectRows,
  invoicedBrandsQuery,
  loadProjectsModule,
  projectHistoryQuery,
} from '../../server/services/projectsService.js'
import { PROJECT_EXPORT_COLUMNS, projectExportRow } from '../../server/services/projectExport.js'
import { LATEST_PROJECTS_IMPORT_SQL } from '../../server/services/projectsLatestImport.js'

type Row = Record<string, unknown>

const flat = (sql: string) => sql.replace(/\s+/g, ' ').trim()

describe('PRJ-001 the alive projects: stages 01-06 of the LATEST load, not repeated', () => {
  const { sql, params } = aliveProjectsQuery()

  it('reads only the stages 01-06, without repeated ones, from the latest completed projects import', () => {
    expect(params).toEqual([['01', '02', '03', '04', '05', '06']])
    expect(flat(sql)).toContain('p.status_code = ANY($1::TEXT[])')
    expect(flat(sql)).toContain('NOT p.is_duplicate')
    expect(flat(sql)).toContain(`p.import_id = ${flat(LATEST_PROJECTS_IMPORT_SQL)}`)
  })

  it('every read is a SELECT: nothing is written', () => {
    for (const query of [aliveProjectsQuery(), invoicedBrandsQuery(['P']), billedMonthQuery('2026-12-01', '2026-12-31'), projectHistoryQuery(['1'])]) {
      expect(flat(query.sql).replace(/^WITH .*? SELECT/s, 'SELECT').startsWith('SELECT')).toBe(true)
      expect(query.sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b/i)
    }
  })

  it('the invoiced of the month are the sales of the project documents of the close, by the brand of the ITEM', () => {
    const query = flat(billedMonthQuery('2026-12-01', '2026-12-31').sql)

    expect(query).toContain('project_documents d')
    expect(query).toContain('brand_key(f.brand) AS brand_key')
    expect(query).toContain('GROUP BY d.project_id, s.brand_key')
  })

  it('the history counts the changes against the previous snapshot; the first row (the baseline) is not a change', () => {
    const query = flat(projectHistoryQuery(['1']).sql)

    expect(query).toContain('LAG(estimated_billing_date)')
    expect(query).toContain('position > 1 AND billing_date IS DISTINCT FROM previous_date')
    expect(query).toContain('position > 1 AND amount IS DISTINCT FROM previous_amount')
  })
})

const project = (overrides: Row = {}) => ({
  internalId: '100',
  projectId: 'PROY1',
  name: 'Proyecto uno',
  customerName: 'Cliente Norte',
  brandLabel: 'UNV (UNIVIEW)',
  brandKey: 'UNVUNIVIEW',
  statusCode: '06',
  statusLabel: '06 Surtido parcialmente',
  stage: 'mature',
  closingProbability: 1,
  estimatedBillingDate: '2026-12-15',
  estimatedCloseDate: '2026-11-30',
  currency: 'USD',
  amountToClose: 1000,
  invoicedAmount: 1000,
  approximateAmount: 5000,
  executive: 'RH300 CARLA EJEC',
  bd: 'RH200 BETO BD',
  pm: 'RH100 ANA PM',
  branch: 'CDMX',
  importId: 20,
  ...overrides,
})

const RATES = new Map([['2026-12', new Map([['MXN', 1], ['USD', 20]])]])
const LABELS = new Map([['UNVUNIVIEW', 'UNV (UNIVIEW)'], ['ZKTECO', 'ZKTECO']])

const build = (projects: Row[], overrides: Row = {}) => buildProjectRows({
  projects,
  invoicedBrands: new Map(),
  history: new Map(),
  billedByProject: new Map(),
  rates: RATES,
  billedAfterImport: new Map(),
  labels: LABELS,
  selection: null,
  includeUnattributed: true,
  today: '2026-12-03',
  closingMonth: '2026-12',
  ...overrides,
} as never)

describe('PRJ-001 the amounts: USD of the report and MXN with the rate of the billing month', () => {
  it('MXN = amount x the rate of the month of the billing date; the weighted is the one of the month close', () => {
    const [row] = build([project()])
    const expected = pipelineContribution({ amountToClose: 1000, rate: 20, billedAfterImport: 0, statusCode: '06' })

    expect(row).toMatchObject({ amountToClose: 1000, currency: 'USD', exchangeRate: 20, amountToCloseMxn: 20_000 })
    expect(row.weightedMxn).toBe(expected.weightedMxn)
    expect(row.weightedMxn).toBe(16_000)
    expect(row.stageProbability).toBe(0.8)
    expect(row.entersClose).toBe(true)
  })

  it('stage 05 weighs 60 %; the other stages weigh nothing in the close (but keep their amount)', () => {
    const [e5, e3] = build([project({ statusCode: '05' }), project({ projectId: 'P3', statusCode: '03', stage: 'potential' })])

    expect(e5.weightedMxn).toBe(12_000)
    expect(e3).toMatchObject({ weightedMxn: 0, netMxn: 0, amountToCloseMxn: 20_000, stageProbability: null })
  })

  it('what the project already billed after the load is taken out of the pipeline, as in the close', () => {
    const [row] = build([project()], { billedAfterImport: new Map([['PROY1', 5_000]]) })

    expect(row.netMxn).toBe(15_000)
    expect(row.weightedMxn).toBe(12_000)
  })

  it('without the rate of the month the MXN is empty (never invented) and the weighted is 0', () => {
    const [row] = build([project()], { rates: new Map([['2026-12', new Map([['MXN', 1]])]]) })

    expect(row).toMatchObject({ exchangeRate: null, amountToCloseMxn: null, weightedMxn: 0, contribution: 'missing-rate' })
  })

  it('a project outside the month that is open does not weigh in its close', () => {
    const [row] = build([project({ estimatedBillingDate: '2027-01-20' })], { rates: new Map([['2027-01', new Map([['USD', 21]])]]) })

    expect(row.weightedMxn).toBe(16_800)
    expect(row.entersClose).toBe(false)
  })
})

describe('PRJ-001 scope: primary brand or billed brand, and the pipeline is never counted twice', () => {
  const projects = [
    project({ projectId: 'UNV-P', internalId: '1', brandKey: 'UNVUNIVIEW' }),
    project({ projectId: 'ZK-P', internalId: '2', brandKey: 'ZKTECO', brandLabel: 'ZKTECO', amountToClose: 2000 }),
    project({ projectId: 'FREE', internalId: '3', brandKey: null, brandLabel: null, amountToClose: 500 }),
  ]
  // The ZKTECO project billed items of UNV; the unbranded one billed items of ZKTECO.
  const invoicedBrands = new Map([['ZK-P', ['UNVUNIVIEW', 'ZKTECO']], ['FREE', ['ZKTECO']]])

  const rowsOf = (selection: Set<string> | null, includeUnattributed: boolean) =>
    build(projects, { invoicedBrands, selection, includeUnattributed })
  const counted = (rows: Array<{ contributes: boolean, weightedMxn: number }>) =>
    rows.filter((row) => row.contributes).reduce((sum, row) => sum + row.weightedMxn, 0)

  it('"Mis marcas" = UNV: its own project, plus the ZKTECO one through its billed brand (it does not count)', () => {
    const rows = rowsOf(new Set(['UNVUNIVIEW']), false)

    expect(rows.map((row: { projectId: string, entry: string }) => [row.projectId, row.entry])).toEqual([['UNV-P', 'primary'], ['ZK-P', 'billed']])
    expect(rows.find((row: { projectId: string }) => row.projectId === 'ZK-P')).toMatchObject({ contributes: false })
    expect(counted(rows)).toBe(16_000)
  })

  it('the unbranded project only counts in "Todas"; with a brand filter it enters through its billed brand', () => {
    expect(rowsOf(null, true).find((row: { projectId: string }) => row.projectId === 'FREE')).toMatchObject({ entry: 'primary', contributes: true })
    expect(rowsOf(new Set(['ZKTECO']), false).find((row: { projectId: string }) => row.projectId === 'FREE')).toMatchObject({ entry: 'billed', contributes: false })
    expect(rowsOf(new Set(['UNVUNIVIEW']), false).map((row: { projectId: string }) => row.projectId)).not.toContain('FREE')
  })

  it('what counts in UNV plus what counts in ZKTECO equals "Todas" minus the unbranded (nothing is counted twice)', () => {
    // "Todas" also counts the unbranded project (its own pipeline); the two brands add up to the rest.
    const all = counted(rowsOf(null, true).filter((row: { primaryBrand: unknown }) => row.primaryBrand !== null))
    const unv = counted(rowsOf(new Set(['UNVUNIVIEW']), false))
    const zk = counted(rowsOf(new Set(['ZKTECO']), false))

    expect(unv + zk).toBe(all)
  })

  it('"Marcas facturadas": the brands of the items, with their labels', () => {
    const zk = rowsOf(null, true).find((row: { projectId: string }) => row.projectId === 'ZK-P')

    expect(zk.billedBrands).toEqual([{ key: 'UNVUNIVIEW', label: 'UNV (UNIVIEW)' }, { key: 'ZKTECO', label: 'ZKTECO' }])
    expect(zk.primaryBrand).toEqual({ key: 'ZKTECO', label: 'ZKTECO' })
  })
})

describe('PRJ-001 facturado del mes: by the brand of each ITEM, in the selection', () => {
  const billed = new Map<string, Map<string | null, number>>([
    ['ZK-P', new Map([['UNVUNIVIEW', 3_000], ['ZKTECO', 7_000]])],
    ['OLD', new Map([['UNVUNIVIEW', 1_000], [null, 500]])],
  ])

  it('the row shows what its items of the brands of the selection billed; without a selection, everything', () => {
    const rows = (selection: Set<string> | null) => build([project({ projectId: 'ZK-P', brandKey: 'ZKTECO' })], {
      billedByProject: billed, invoicedBrands: new Map([['ZK-P', ['UNVUNIVIEW', 'ZKTECO']]]), selection, includeUnattributed: selection === null,
    })

    expect(rows(null)[0].billedMonthMxn).toBe(10_000)
    expect(rows(new Set(['UNVUNIVIEW']))[0].billedMonthMxn).toBe(3_000)
    expect(rows(new Set(['ZKTECO']))[0].billedMonthMxn).toBe(7_000)
  })

  it('a project without invoices in the month has no figure (empty, not 0)', () => {
    expect(build([project()])[0].billedMonthMxn).toBeNull()
  })

  it('the indicator adds every project billed in the month (alive or not) in the selection', () => {
    expect(billedMonthTotal(billed, null, true)).toEqual({ mxn: 11_500, projects: 2 })
    expect(billedMonthTotal(billed, null, false)).toEqual({ mxn: 11_500, projects: 2 })
    expect(billedMonthTotal(billed, new Set(['UNVUNIVIEW']), false)).toEqual({ mxn: 4_000, projects: 2 })
    expect(billedMonthTotal(billed, new Set(['ZKTECO']), false)).toEqual({ mxn: 7_000, projects: 1 })
  })
})

describe('PRJ-001 % facturado, muy poco facturado and fecha recorrida on the rows', () => {
  it('% = invoiced / (invoiced + to close); under 10 % is "muy poco facturado"', () => {
    const [ok, low, none] = build([
      project({ projectId: 'OK', invoicedAmount: 500, amountToClose: 500 }),
      project({ projectId: 'LOW', invoicedAmount: 50, amountToClose: 950 }),
      project({ projectId: 'NONE', invoicedAmount: null }),
    ])

    expect(ok).toMatchObject({ billedPercentage: 0.5, lowBilled: false })
    expect(low).toMatchObject({ billedPercentage: 0.05, lowBilled: true })
    expect(none).toMatchObject({ billedPercentage: null, lowBilled: false })
  })

  it('with a simulated history: a date 60 days later than the first one on record is recorrida; 59 is not', () => {
    const history = new Map([
      ['1', { snapshots: 3, firstCapturedAt: '2026-10-01', dateChanges: 2, amountChanges: 1, firstBillingDate: '2026-10-16' }],
      ['2', { snapshots: 2, firstCapturedAt: '2026-10-01', dateChanges: 1, amountChanges: 0, firstBillingDate: '2026-10-17' }],
    ])
    const [moved, notYet, noHistory] = build([
      project({ internalId: '1', projectId: 'MOVED', estimatedBillingDate: '2026-12-15' }),
      project({ internalId: '2', projectId: 'CLOSE', estimatedBillingDate: '2026-12-15' }),
      project({ internalId: '3', projectId: 'NEW' }),
    ], { history })

    expect(moved.history).toMatchObject({ firstBillingDate: '2026-10-16', movedDays: 60, movedDate: true, dateChanges: 2, amountChanges: 1, snapshots: 3 })
    expect(notYet.history).toMatchObject({ movedDays: 59, movedDate: false })
    expect(noHistory.history).toMatchObject({ snapshots: 0, movedDays: null, movedDate: false, dateChanges: 0 })
  })

  it('overdue: a billing date before today', () => {
    const [past, today] = build([project({ projectId: 'PAST', estimatedBillingDate: '2026-12-02' }), project({ projectId: 'TODAY', estimatedBillingDate: '2026-12-03' })])

    expect(past.overdue).toBe(true)
    expect(today.overdue).toBe(false)
  })
})

// -- The whole module, with a pool that answers by the text of the query -------------------------------------------

function fakePool(answers: Array<[RegExp, Row[]]>) {
  const queries: string[] = []

  return {
    queries,
    async query(sql: string) {
      queries.push(sql)

      const answer = answers.find(([pattern]) => pattern.test(sql))

      if (!answer) {
        throw new Error(`Unexpected query: ${sql.slice(0, 100)}`)
      }

      return { rows: answer[1] }
    },
  }
}

const dbRow = (overrides: Row = {}) => ({
  internal_id: '100', project_id: 'PROY1', name: 'Proyecto uno', customer_name: 'Cliente', primary_brand: 'UNV (UNIVIEW)', brand_key: 'UNVUNIVIEW',
  status_code: '06', status_label: '06 Surtido parcialmente', forecast_stage: 'mature', closing_probability: '1',
  estimated_billing_date: '2026-12-15', estimated_close_date: '2026-11-30', currency: 'USD', amount_to_close: '1000', invoiced_amount: '1000',
  approximate_amount: '5000', sales_executive: 'RH300 CARLA', assigned_business_developer: 'RH200 BETO', assigned_product_manager: null, location: 'CDMX',
  import_id: '20', ...overrides,
})

const answers = (projects: Row[], extra: Array<[RegExp, Row[]]> = []): Array<[RegExp, Row[]]> => [
  [/SELECT DISTINCT ON \(dataset_type\)/, [{ dataset_type: 'projects', id: '20', uploaded_at: '2026-12-01T18:00:00Z' }]],
  [/FROM projects p/, projects],
  [/COUNT\(DISTINCT internal_id\) AS projects/, [{ since: '2026-12-01T18:00:00Z', snapshots: '3', projects: '3' }]],
  [/ARRAY_AGG\(DISTINCT brand_key\(b\.brand\)\)/, [{ project_id: 'ZK-P', brand_keys: ['UNVUNIVIEW', 'ZKTECO'] }]],
  [/FROM exchange_rates/, [{ source_currency: 'USD', rate: '20' }]],
  [/WITH s AS/, [{ internal_id: '100', snapshots: '2', first_captured_at: '2026-12-01', date_changes: '1', amount_changes: '1', first_billing_date: '2026-10-01' }]],
  [/candidate_numbers/, []],
  [/GROUP BY d\.project_id, s\.brand_key/, [{ project_id: 'PROY1', brand_key: 'UNVUNIVIEW', revenue: '4000' }, { project_id: 'GONE', brand_key: 'UNVUNIVIEW', revenue: '1000' }]],
  [/FROM brand_period_metrics/, [{ brand_key: 'UNVUNIVIEW', brand_label: 'UNV (UNIVIEW)' }, { brand_key: 'ZKTECO', brand_label: 'ZKTECO' }]],
  ...extra,
]

const input = (overrides: Row = {}) => ({
  brandKeys: null, month: '2026-12', dataCutoff: '2026-12-03', calendar: EMPTY_CALENDAR, today: '2026-12-03', limit: 50, offset: 0, ...overrides,
})

describe('PRJ-001 the module', () => {
  const projects = [
    dbRow(),
    dbRow({ internal_id: '200', project_id: 'PROY4019', name: 'Gran proyecto', brand_key: 'STREAMAXMERIVA', primary_brand: 'STREAMAX - MERIVA', amount_to_close: '9000', invoiced_amount: '10', assigned_product_manager: 'RH100 ANA PM' }),
    dbRow({ internal_id: '300', project_id: 'ZK-P', brand_key: 'ZKTECO', primary_brand: 'ZKTECO', status_code: '03', status_label: '03 Potencial', forecast_stage: 'potential', estimated_billing_date: '2027-01-10' }),
  ]

  it('indicators of the month, the concentration (the big project alerts), the pipeline and the options', async () => {
    const result = await loadProjectsModule(fakePool(answers(projects)), input())

    expect(result.projectsImport).toMatchObject({ importId: 20, date: '2026-12-01' })
    expect(result.window).toMatchObject({ periodStatus: 'open' })
    // The month: the two projects of December (E6 and E6); the third bills in January.
    expect(result.total).toBe(2)
    expect(result.indicators.toClose.all).toMatchObject({ count: 2, usd: 10_000, mxn: 200_000 })
    expect(result.indicators.toClose.mature.weightedMxn).toBe(16_000 + 144_000)
    expect(result.indicators.billedMonth).toEqual({ mxn: 5_000, projects: 2 })
    expect(result.indicators.lowBilled.count).toBe(1)
    expect(result.concentration.top[0]).toMatchObject({ projectId: 'PROY4019', alert: true })
    expect(result.concentration.top[0].share).toBeCloseTo(144_000 / 160_000, 10)
    expect(result.pipeline.map((month: { month: string }) => month.month)).toEqual(['2026-12', '2027-01'])
    expect(result.options.months).toEqual([{ value: '2026-12', count: 2 }, { value: '2027-01', count: 1 }])
    expect(result.options.pm).toEqual([
      { value: 'RH100 ANA PM', label: 'RH100 ANA PM', count: 1 },
      { value: '__none__', label: 'Sin PM asignado', count: 2 },
    ])
    expect(result.history).toMatchObject({ hasHistory: true, snapshots: 3 })
  })

  it('the table: the heaviest first, with its concentration share and its history', async () => {
    const result = await loadProjectsModule(fakePool(answers(projects)), input())

    expect(result.rows.map((row: { projectId: string }) => row.projectId)).toEqual(['PROY4019', 'PROY1'])
    expect(result.rows[0]).toMatchObject({ concentrationAlert: true, billedPercentage: 10 / 9010, lowBilled: true })
    expect(result.rows.find((row: { projectId: string }) => row.projectId === 'PROY1').history).toMatchObject({ firstBillingDate: '2026-10-01', movedDays: 75, movedDate: true, dateChanges: 1 })
  })

  it('"all the months": the table has the three, and the month indicators do not read the invoicing', async () => {
    const result = await loadProjectsModule(fakePool(answers(projects)), input({ month: 'all' }))

    expect(result.total).toBe(3)
    expect(result.window).toBeNull()
    expect(result.indicators.billedMonth).toBeNull()
  })

  it('filters: PM (text of the file), "sin PM", search and stage', async () => {
    const pool = () => fakePool(answers(projects))
    const ids = async (filters: Row) => (await loadProjectsModule(pool(), input({ month: 'all', filters }))).rows.map((row: { projectId: string }) => row.projectId).sort()

    expect(await ids({ pm: 'RH100 ANA PM' })).toEqual(['PROY4019'])
    expect(await ids({ pm: '__none__' })).toEqual(['PROY1', 'ZK-P'])
    expect(await ids({ q: 'gran' })).toEqual(['PROY4019'])
    expect(await ids({ stage: '03' })).toEqual(['ZK-P'])
  })

  it('"Mis marcas": a PM sees its brand and what other brands billed with it; the amounts count only its own', async () => {
    const result = await loadProjectsModule(fakePool(answers(projects)), input({ month: 'all', brandKeys: ['UNVUNIVIEW'] }))
    const byId = (id: string) => result.rows.find((row: { projectId: string }) => row.projectId === id)

    // ZK-P (ZKTECO) billed UNV items: it enters, without counting.
    expect(byId('ZK-P')).toMatchObject({ entry: 'billed', contributes: false })
    expect(byId('PROY1')).toMatchObject({ entry: 'primary', contributes: true })
    expect(byId('PROY4019')).toBeUndefined()
    expect(result.indicators.toClose.all.count).toBe(1)
    expect(result.options.brands.map((option: { value: string }) => option.value)).toEqual(['UNVUNIVIEW'])
  })

  it('a project of an older load is not even read: the query asks for the latest import only (it left the report)', async () => {
    const pool = fakePool(answers([]))

    await loadProjectsModule(pool, input())

    const read = pool.queries.find((sql) => /FROM projects p/.test(sql))!

    expect(flat(read)).toContain(`p.import_id = ${flat(LATEST_PROJECTS_IMPORT_SQL)}`)
  })

  it('without history the moved dates are marked as not available yet', async () => {
    const empty = answers(projects).map(([pattern, rows]): [RegExp, Row[]] =>
      String(pattern).includes('COUNT') ? [pattern, [{ since: null, snapshots: '0', projects: '0' }]] : [pattern, String(pattern).includes('WITH s AS') ? [] : rows])
    const result = await loadProjectsModule(fakePool(empty), input())

    expect(result.history.hasHistory).toBe(false)
    expect(result.indicators.movedDates).toMatchObject({ count: 0, hasHistory: false })
  })

  it('without a projects load nothing is alive', async () => {
    const none = answers([]).map(([pattern, rows]): [RegExp, Row[]] => (String(pattern).includes('dataset_type') ? [pattern, []] : [pattern, rows]))
    const result = await loadProjectsModule(fakePool(none), input())

    expect(result).toMatchObject({ projectsImport: null, total: 0 })
  })
})

describe('PRJ-001 the Excel rows are the ones of the table', () => {
  it('every column has a value (or an empty cell) in every row, in the order of the columns', async () => {
    const result = await loadProjectsModule(fakePool(answers([dbRow()])), input({ paged: false }))
    const row = projectExportRow(result.rows[0], { month: '2026-12', cutoff: '2026-12-03' })

    expect(Object.keys(row).sort()).toEqual(PROJECT_EXPORT_COLUMNS.map((column) => column.key).sort())
    expect(row).toMatchObject({ projectId: 'PROY1', primaryBrand: 'UNV (UNIVIEW)', estimatedBillingDate: '2026-12-15', amountToClose: 1000, month: '2026-12', cutoff: '2026-12-03', entry: 'Marca principal' })
  })

  it('the ones that enter through a billed brand do not carry a weighted amount (it is the primary brand\'s)', () => {
    const [row] = build([project({ projectId: 'ZK-P', brandKey: 'ZKTECO' })], { selection: new Set(['UNVUNIVIEW']), includeUnattributed: false, invoicedBrands: new Map([['ZK-P', ['UNVUNIVIEW']]]) })

    expect(projectExportRow(row, { month: '2026-12', cutoff: '2026-12-03' })).toMatchObject({ weightedMxn: null, entry: 'Marca facturada' })
  })
})
