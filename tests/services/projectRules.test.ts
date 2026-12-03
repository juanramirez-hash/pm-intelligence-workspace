// PRJ-001: the rules of the project analysis module (server/services/projectRules.js), pure functions: the decided
// constants, the % facturado, the moved dates, the entry by primary or billed brand, the filters, the order, the
// concentration (the PROY4019 case) and the indicators.

import { describe, expect, it } from 'vitest'

import { FORECAST_RULES } from '../../server/services/forecastRules.js'
import {
  CONCENTRATION_SHARE,
  LOW_BILLED_RATIO,
  MOVED_DATE_DAYS,
  PROJECT_RULES,
  applyProjectFilters,
  billedPercentage,
  buildIndicators,
  concentrationOf,
  daysBetween,
  isLowBilled,
  isMovedDate,
  isOverdue,
  movedDays,
  pipelineByMonth,
  projectEntry,
  sortProjects,
  textOptions,
} from '../../server/services/projectRules.js'

describe('PRJ-001 the decided constants have a name', () => {
  it('muy poco facturado 10 %, fecha recorrida 60 días, concentración 30 %, top 5', () => {
    expect(LOW_BILLED_RATIO).toBe(0.1)
    expect(MOVED_DATE_DAYS).toBe(60)
    expect(CONCENTRATION_SHARE).toBe(0.3)
    expect(PROJECT_RULES).toMatchObject({ lowBilledRatio: 0.1, movedDateDays: 60, concentrationShare: 0.3, concentrationTop: 5 })
  })

  it('the stages 05-06 are the ones of the month close, not a second list', () => {
    expect(PROJECT_RULES.matureStatusCodes).toBe(FORECAST_RULES.matureStatusCodes)
    expect(PROJECT_RULES.aliveStatusCodes).toEqual(['01', '02', '03', '04', '05', '06'])
  })
})

describe('PRJ-001 % facturado = invoiced / (invoiced + to close), both of the report', () => {
  it('the formula', () => {
    expect(billedPercentage(250, 750)).toBeCloseTo(0.25, 10)
    expect(billedPercentage(0, 1000)).toBe(0)
    expect(billedPercentage(1000, 0)).toBe(1)
  })

  it('a missing figure or an empty denominator is "—" (null), never 0 %', () => {
    expect(billedPercentage(null, 1000)).toBeNull()
    expect(billedPercentage(100, null)).toBeNull()
    expect(billedPercentage(undefined, undefined)).toBeNull()
    expect(billedPercentage(0, 0)).toBeNull()
  })

  it('muy poco facturado: strictly below 10 %', () => {
    // 100 / (100 + 900) = 10 %: not "muy poco".
    expect(isLowBilled(billedPercentage(100, 900))).toBe(false)
    expect(isLowBilled(billedPercentage(99, 901))).toBe(true)
    expect(isLowBilled(billedPercentage(0, 5000))).toBe(true)
    expect(isLowBilled(null)).toBe(false)
  })
})

describe('PRJ-001 fecha recorrida = current date - first date on record, 60 days or more', () => {
  it('the days and the threshold', () => {
    expect(daysBetween('2026-12-01', '2026-12-31')).toBe(30)
    expect(movedDays('2027-01-30', '2026-12-01')).toBe(60)
    expect(isMovedDate(60)).toBe(true)
    expect(isMovedDate(59)).toBe(false)
  })

  it('without both dates, or moved earlier, it is not recorrida', () => {
    expect(movedDays(null, '2026-12-01')).toBeNull()
    expect(movedDays('2026-12-01', null)).toBeNull()
    expect(isMovedDate(null)).toBe(false)
    expect(isMovedDate(movedDays('2026-11-01', '2026-12-01'))).toBe(false)
  })

  it('a billing date before today is overdue; a project without date is not', () => {
    expect(isOverdue('2026-12-02', '2026-12-03')).toBe(true)
    expect(isOverdue('2026-12-03', '2026-12-03')).toBe(false)
    expect(isOverdue(null, '2026-12-03')).toBe(false)
  })
})

describe('PRJ-001 a project enters a selection by its primary brand OR a billed brand', () => {
  const mine = new Set(['UNV'])

  it('primary brand in the selection: it enters and counts', () => {
    expect(projectEntry({ brandKey: 'UNV', billedKeys: [] }, mine, false)).toBe('primary')
  })

  it('only a billed brand in the selection: it enters but does not count (its pipeline is the primary brand\'s)', () => {
    expect(projectEntry({ brandKey: 'ZK', billedKeys: ['ZK', 'UNV'] }, mine, false)).toBe('billed')
  })

  it('neither: it does not enter', () => {
    expect(projectEntry({ brandKey: 'ZK', billedKeys: ['ZK'] }, mine, false)).toBeNull()
  })

  it('without a selection ("Todas") everything enters and counts, the unbranded included', () => {
    expect(projectEntry({ brandKey: null, billedKeys: [] }, null, true)).toBe('primary')
  })

  it('the unbranded ones only count when the view includes them; a billed brand can still bring them in', () => {
    expect(projectEntry({ brandKey: null, billedKeys: [] }, mine, false)).toBeNull()
    expect(projectEntry({ brandKey: null, billedKeys: ['UNV'] }, mine, false)).toBe('billed')
    expect(projectEntry({ brandKey: null, billedKeys: [] }, mine, true)).toBe('primary')
  })

  it('the pipeline is never counted twice: splitting the brands between two selections adds up to "Todas"', () => {
    const projects = [
      { brandKey: 'UNV', billedKeys: ['ZK'], amount: 100 },
      { brandKey: 'ZK', billedKeys: ['UNV'], amount: 200 },
      { brandKey: 'ZK', billedKeys: [], amount: 400 },
    ]
    const counted = (selection: Set<string> | null) => projects
      .filter((project) => projectEntry(project, selection, false) === 'primary')
      .reduce((sum, project) => sum + project.amount, 0)

    expect(counted(new Set(['UNV'])) + counted(new Set(['ZK']))).toBe(counted(null))
    // ...even though the first two projects show up in BOTH selections (one through the billed brand).
    const shown = (selection: Set<string>) => projects.filter((project) => projectEntry(project, selection, false) !== null).length

    expect(shown(new Set(['UNV'])) + shown(new Set(['ZK']))).toBeGreaterThan(projects.length)
  })
})

const row = (overrides: Record<string, unknown> = {}) => ({
  projectId: 'P-1',
  name: 'Proyecto uno',
  customerName: 'Cliente Norte',
  statusCode: '06',
  pm: 'RH100 ANA PM',
  bd: 'RH200 BETO BD',
  executive: 'RH300 CARLA EJEC',
  branch: 'CDMX',
  estimatedBillingDate: '2026-12-15',
  currency: 'USD',
  amountToClose: 1000,
  amountToCloseMxn: 20_000,
  netMxn: 20_000,
  weightedMxn: 16_000,
  contributes: true,
  primaryBrand: { key: 'UNV', label: 'UNV' },
  billedPercentage: 0.5,
  overdue: false,
  lowBilled: false,
  history: { movedDate: false, movedDays: null },
  ...overrides,
})

describe('PRJ-001 filters: the text of the file, "sin asignar", stage, month and search', () => {
  const rows = [
    row(),
    row({ projectId: 'P-2', name: 'Torre Sur', pm: null, statusCode: '03', estimatedBillingDate: '2027-01-10' }),
    row({ projectId: 'P-3', customerName: 'Peña Núñez SA', bd: 'RH201 DIEGO BD', statusCode: '07' }),
  ]
  const ids = (filters: Record<string, unknown>) => applyProjectFilters(rows, filters).map((item: { projectId: string }) => item.projectId)

  it('only the alive stages: a closed project is never listed', () => {
    expect(ids({})).toEqual(['P-1', 'P-2'])
  })

  it('PM, BD, executive and branch are the exact text of the file', () => {
    expect(ids({ pm: 'RH100 ANA PM' })).toEqual(['P-1'])
    expect(ids({ pm: 'RH100' })).toEqual([])
    expect(ids({ bd: 'RH200 BETO BD' })).toEqual(['P-1', 'P-2'])
    expect(ids({ executive: 'RH300 CARLA EJEC', branch: 'CDMX' })).toEqual(['P-1', 'P-2'])
  })

  it('"sin asignar" finds the ones the file leaves empty (235 of 308 had no PM)', () => {
    expect(ids({ pm: PROJECT_RULES.noValue })).toEqual(['P-2'])
  })

  it('stage and billing month', () => {
    expect(ids({ stage: '03' })).toEqual(['P-2'])
    expect(ids({ month: '2026-12' })).toEqual(['P-1'])
    expect(ids({ month: '2027-01' })).toEqual(['P-2'])
    expect(ids({ month: 'all' })).toEqual(['P-1', 'P-2'])
  })

  it('search by id, name or customer, without accents or case', () => {
    expect(ids({ q: 'torre' })).toEqual(['P-2'])
    expect(ids({ q: 'norte' })).toEqual(['P-1', 'P-2'])
    expect(ids({ q: 'p-1' })).toEqual(['P-1'])
  })

  it('the options of a text field: the distinct values with counts, "sin asignar" last', () => {
    const options = textOptions(rows.slice(0, 2), (item: { pm: string | null }) => item.pm, 'Sin PM asignado')

    expect(options).toEqual([
      { value: 'RH100 ANA PM', label: 'RH100 ANA PM', count: 1 },
      { value: PROJECT_RULES.noValue, label: 'Sin PM asignado', count: 1 },
    ])
  })
})

describe('PRJ-001 order', () => {
  const rows = [
    row({ projectId: 'A', weightedMxn: 5, amountToCloseMxn: 50, billedPercentage: 0.5, estimatedBillingDate: '2026-12-20' }),
    row({ projectId: 'B', weightedMxn: 9, amountToCloseMxn: 10, billedPercentage: 0.02, estimatedBillingDate: '2026-12-05' }),
    row({ projectId: 'C', weightedMxn: 0, amountToCloseMxn: 90, billedPercentage: null, estimatedBillingDate: null }),
  ]
  const order = (sort: string, direction = 'desc') => sortProjects(rows, sort, direction).map((item: { projectId: string }) => item.projectId)

  it('by weighted (default), amount, the date, and the least billed first; the unknown ones last', () => {
    expect(order('weighted')).toEqual(['B', 'A', 'C'])
    expect(order('amount')).toEqual(['C', 'A', 'B'])
    expect(order('billing-date', 'asc')).toEqual(['B', 'A', 'C'])
    expect(order('billed', 'asc')).toEqual(['B', 'A', 'C'])
    // The unknown ones go last in both directions.
    expect(order('billed')).toEqual(['A', 'B', 'C'])
    expect(order('billing-date')).toEqual(['A', 'B', 'C'])
  })
})

describe('PRJ-001 concentration: the project that weighs the most in the month (the PROY4019 case)', () => {
  // USD 1,221,896 in stage 06 weighed $19.2 M of the $28.4 M weighted of December.
  const rows = [
    row({ projectId: 'PROY4019', weightedMxn: 19_200_000, primaryBrand: { key: 'STREAMAXMERIVA', label: 'STREAMAX - MERIVA' } }),
    row({ projectId: 'P-2', weightedMxn: 4_000_000 }),
    row({ projectId: 'P-3', weightedMxn: 2_000_000 }),
    row({ projectId: 'P-4', weightedMxn: 1_700_000 }),
    row({ projectId: 'P-5', weightedMxn: 900_000 }),
    row({ projectId: 'P-6', weightedMxn: 600_000 }),
    row({ projectId: 'ZERO', weightedMxn: 0 }),
    row({ projectId: 'BILLED', weightedMxn: 9_000_000, contributes: false }),
  ]
  const concentration = concentrationOf(rows)

  it('the top 5 with their share of the weighted amount of the month, the largest first', () => {
    expect(concentration.totalWeightedMxn).toBe(28_400_000)
    expect(concentration.top).toHaveLength(5)
    expect(concentration.top[0]).toMatchObject({ projectId: 'PROY4019', brandLabel: 'STREAMAX - MERIVA' })
    expect(concentration.top[0].share).toBeCloseTo(19_200_000 / 28_400_000, 10)
    expect(concentration.top.map((item: { projectId: string }) => item.projectId)).toEqual(['PROY4019', 'P-2', 'P-3', 'P-4', 'P-5'])
  })

  it('the alert: 30 % or more of the weighted amount (PROY4019 weighs 67.6 %)', () => {
    expect(concentration.top[0]).toMatchObject({ alert: true })
    expect(concentration.top[1]).toMatchObject({ alert: false })
    expect(concentration.alert).toBe(true)
  })

  it('exactly 30 % alerts; a hair under does not', () => {
    const at = concentrationOf([row({ projectId: 'X', weightedMxn: 30 }), row({ projectId: 'Y', weightedMxn: 70 })])
    const under = concentrationOf([row({ projectId: 'X', weightedMxn: 29 }), row({ projectId: 'Y', weightedMxn: 71 })])

    expect(at.top.find((item: { projectId: string }) => item.projectId === 'X')?.alert).toBe(true)
    expect(under.top.find((item: { projectId: string }) => item.projectId === 'X')?.alert).toBe(false)
  })

  it('only the projects that COUNT weigh (a project that enters by a billed brand does not double the total)', () => {
    expect(concentration.top.map((item: { projectId: string }) => item.projectId)).not.toContain('BILLED')
    expect(concentration.projects).toBe(6)
  })

  it('without weighted projects there is no alert and no share', () => {
    expect(concentrationOf([row({ weightedMxn: 0 })])).toMatchObject({ alert: false, totalWeightedMxn: 0, top: [], topShare: null })
  })
})

describe('PRJ-001 indicators of the month', () => {
  const rows = [
    row({ projectId: 'E6', statusCode: '06', amountToClose: 1000, amountToCloseMxn: 20_000, netMxn: 20_000, weightedMxn: 16_000 }),
    row({ projectId: 'E3', statusCode: '03', amountToClose: 500, amountToCloseMxn: 10_000, netMxn: 0, weightedMxn: 0 }),
    row({ projectId: 'LOW', statusCode: '05', amountToClose: 200, amountToCloseMxn: 4_000, netMxn: 4_000, weightedMxn: 2_400, billedPercentage: 0.05, lowBilled: true, overdue: true }),
    row({ projectId: 'NODATA', statusCode: '02', amountToClose: 100, amountToCloseMxn: null, netMxn: 0, weightedMxn: 0, billedPercentage: null }),
    row({ projectId: 'MOVED', statusCode: '04', amountToClose: 300, amountToCloseMxn: 6_000, history: { movedDate: true, movedDays: 75 } }),
    row({ projectId: 'VIABILL', statusCode: '06', amountToClose: 9999, amountToCloseMxn: 199_980, weightedMxn: 159_984, contributes: false }),
  ]
  const indicators = buildIndicators(rows, { hasHistory: true })

  it('amount to close: all the stages and the 05-06 with the net and the weighted amount', () => {
    expect(indicators.toClose.all).toMatchObject({ count: 5, usd: 2100, mxn: 40_000, withoutRate: 1 })
    expect(indicators.toClose.mature).toMatchObject({ count: 2, usd: 1200, mxn: 24_000, netMxn: 24_000, weightedMxn: 18_400 })
  })

  it('what enters by a billed brand does not add to the amount to close nor to the weighted', () => {
    expect(indicators.toClose.all.count).toBe(5)
    expect(indicators.toClose.mature.weightedMxn).toBe(18_400)
  })

  it('overdue, muy poco facturado (and the ones without data apart) and moved dates', () => {
    expect(indicators.overdue.count).toBe(1)
    expect(indicators.lowBilled).toMatchObject({ threshold: 0.1, count: 1, withoutData: 1 })
    expect(indicators.movedDates).toMatchObject({ minimumDays: 60, count: 1, hasHistory: true })
  })

  it('without history the moved dates say so (nothing can be "recorrida" yet)', () => {
    expect(buildIndicators(rows, { hasHistory: false }).movedDates.hasHistory).toBe(false)
  })

  it('only USD of the report is added as USD; another currency is counted apart', () => {
    const mixed = buildIndicators([row({ currency: 'USD', amountToClose: 100 }), row({ currency: 'EUR', amountToClose: 50 })])

    expect(mixed.toClose.all).toMatchObject({ usd: 100, otherCurrency: 1 })
  })
})

describe('PRJ-001 pipeline by month and stage', () => {
  it('adds the projects that count by billing month and stage; the ones without date last', () => {
    const series = pipelineByMonth([
      row({ projectId: 'A', statusCode: '06', estimatedBillingDate: '2026-12-10', amountToClose: 100, amountToCloseMxn: 2_000, weightedMxn: 1_600 }),
      row({ projectId: 'B', statusCode: '05', estimatedBillingDate: '2026-12-20', amountToClose: 50, amountToCloseMxn: 1_000, weightedMxn: 600 }),
      row({ projectId: 'C', statusCode: '03', estimatedBillingDate: '2027-02-01', amountToClose: 10, amountToCloseMxn: 200, weightedMxn: 0 }),
      row({ projectId: 'D', statusCode: '01', estimatedBillingDate: null, amountToClose: 5, amountToCloseMxn: null, weightedMxn: 0 }),
      row({ projectId: 'E', statusCode: '06', estimatedBillingDate: '2026-12-11', contributes: false }),
    ])

    expect(series.map((month: { month: string | null }) => month.month)).toEqual(['2026-12', '2027-02', null])
    expect(series[0]).toMatchObject({ count: 2, usd: 150, mxn: 3_000, weightedMxn: 2_200 })
    expect(series[0].stages['06']).toMatchObject({ count: 1, usd: 100 })
    expect(series[0].stages['05']).toMatchObject({ count: 1, usd: 50 })
  })
})
