// MB-003: rules of the brand "Inteligencia" (pure): health traffic lights, the
// compliance of the month, the signals with a number, the plan and the summary.

import { describe, expect, it } from 'vitest'

import {
  BRAND_INTELLIGENCE_RULES,
  buildHealth,
  buildMonthStatus,
  buildPlan,
  buildSignals,
  buildSummary,
  healthBand,
  healthWindows,
  lastClosedPeriod,
  moneyText,
  monthLabel,
  outlookOf,
  percentText,
  productLabel,
  recoveryRate,
  rowAmount,
  rowName,
  recoveryWindows,
} from '../../server/services/brandIntelligenceRules.js'

const SCENARIOS = {
  conservative: { revenue: 900, attainment: 0.9 },
  expected: { revenue: 1000, attainment: 1 },
  accelerated: { revenue: 1100, attainment: 1.1 },
}

describe('MB-003 constants (each one has its base)', () => {
  it('uses the approved bands, the minimum and the rates of the decisions', () => {
    const rules = BRAND_INTELLIGENCE_RULES

    expect(rules.version).toBe('inteligencia-v1')
    expect(rules.minimumListedAmount).toBe(1000)
    expect(rules.health.windowMonths).toBe(3)
    expect(rules.health.greenFrom).toBe(-0.05)
    expect(rules.health.amberFrom).toBe(-0.15)
    expect(rules.health.attentionFromAmbers).toBe(2)
    expect(rules.recovery).toEqual({ historyMonths: 12, minimumObservations: 20 })
    expect(rules.plan.maxActions).toBe(5)
    expect(Object.isFrozen(rules)).toBe(true)
    expect(Object.isFrozen(rules.health)).toBe(true)
  })

  it('the old English words and the old scores are not part of the rules', () => {
    const text = JSON.stringify(BRAND_INTELLIGENCE_RULES)

    expect(text).not.toMatch(/Executive Score|Health Score|Brief|Why|Commercial Priority|Recommended/i)
  })
})

describe('MB-003 text helpers', () => {
  it('amounts without cents, percentages with one decimal, missing as "—"', () => {
    expect(moneyText(1234567.89)).toBe('$1,234,568')
    expect(moneyText(null)).toBe('—')
    expect(moneyText(-50)).toBe('-$50')
    expect(percentText(0.89)).toBe('89.0 %')
    expect(percentText(null)).toBe('—')
    expect(monthLabel('2026-09')).toBe('sep 2026')
    expect(monthLabel(undefined)).toBe('—')
  })
})

describe('MB-003 periods', () => {
  it('the last closed month: the selected one, or the last completed month of the data', () => {
    expect(lastClosedPeriod('2026-11', '2026-11-30')).toBe('2026-11')
    expect(lastClosedPeriod('2026-11', '2026-11-26')).toBe('2026-10')
    expect(lastClosedPeriod('2026-08', '2026-11-26')).toBe('2026-08')
  })

  it('health windows: current 3, previous 3 and the same 3 of the year before', () => {
    expect(healthWindows('2026-10')).toEqual({
      current: { from: '2026-08', to: '2026-10' },
      previous: { from: '2026-05', to: '2026-07' },
      yearAgo: { from: '2025-08', to: '2025-10' },
    })
  })

  it('the recovery windows: the 12 whose outcome is known (the month after is observed)', () => {
    const windows = recoveryWindows('2026-10')

    expect(windows.inactiveLast).toHaveLength(12)
    expect(windows.inactiveLast[0]).toBe('2025-10')
    expect(windows.inactiveLast[11]).toBe('2026-09')
    expect(windows.base[0]).toBe('2025-08')
    expect(windows.inactiveFirst[0]).toBe('2025-09')
    expect(windows.next[11]).toBe('2026-10')
  })
})

describe('MB-003 block 1: health (no 0-100 number)', () => {
  it('bands: >= -5 % green, -5 % to -15 % amber, below -15 % red', () => {
    expect(healthBand(0.2)).toBe('green')
    expect(healthBand(-0.05)).toBe('green')
    expect(healthBand(-0.0501)).toBe('amber')
    expect(healthBand(-0.15)).toBe('amber')
    expect(healthBand(-0.1501)).toBe('red')
    expect(healthBand(null)).toBeNull()
  })

  const months = (revenues: number[], gross: number[], start: string) =>
    revenues.map((revenue, index) => ({
      periodId: `${start.slice(0, 4)}-${String(Number(start.slice(5)) + index).padStart(2, '0')}`,
      revenue,
      grossProfit: gross[index] ?? 0,
    }))

  const series = [
    ...months([100, 100, 100], [20, 20, 20], '2025-08'),
    ...months([95, 95, 95], [18, 18, 18], '2026-08'),
  ]
  const distinct = { current: { customers: 90, products: 50 }, previous: { customers: 100, products: 50 } }

  it('four components with their figure; stable when no red and fewer than two amber', () => {
    const health = buildHealth({ series, distinct, costVisible: true, last: '2026-10' })
    const byKey = Object.fromEntries(health.components.map((item) => [item.key, item]))

    expect(byKey.revenue).toMatchObject({ current: 285, comparison: 300, variation: -0.05, band: 'green' })
    expect(byKey.customers).toMatchObject({ current: 90, comparison: 100, variation: -0.1, band: 'amber' })
    expect(byKey.products).toMatchObject({ variation: 0, band: 'green' })
    expect(byKey.margin?.band).toBe('amber')
    expect(health.state).toBe('attention')
    expect(health.stateLabel).toBe('Atención')
  })

  it('Riesgo = sales in red or two reds; Atención = one red that is not sales or two amber; otherwise Estable', () => {
    const flat = [...months([100, 100, 100], [20, 20, 20], '2025-08'), ...months([100, 100, 100], [20, 20, 20], '2026-08')]
    const stableDistinct = { current: { customers: 100, products: 50 }, previous: { customers: 100, products: 50 } }
    const state = (input: { series?: typeof series, distinct?: typeof distinct, costVisible?: boolean }) =>
      buildHealth({ series: input.series ?? flat, distinct: input.distinct ?? stableDistinct, costVisible: input.costVisible ?? true, last: '2026-10' }).state

    // Sales in red (-30 %) with everything else green: Riesgo.
    expect(state({ series: [...months([100, 100, 100], [20, 20, 20], '2025-08'), ...months([70, 70, 70], [14, 14, 14], '2026-08')] })).toBe('risk')
    // Two reds that are not sales (customers and products): Riesgo.
    expect(state({ distinct: { current: { customers: 50, products: 40 }, previous: { customers: 100, products: 100 } } })).toBe('risk')
    // One red that is not sales (customers): Atención.
    const oneRed = buildHealth({ series: flat, distinct: { current: { customers: 50, products: 50 }, previous: { customers: 100, products: 50 } }, costVisible: true, last: '2026-10' })

    expect(oneRed.components.find((item) => item.key === 'customers')?.band).toBe('red')
    expect(oneRed.state).toBe('attention')
    expect(oneRed.stateLabel).toBe('Atención')
    // Two amber: Atención. One amber: Estable.
    expect(state({ distinct: { current: { customers: 90, products: 90 }, previous: { customers: 100, products: 100 } } })).toBe('attention')
    expect(state({ distinct: { current: { customers: 90, products: 50 }, previous: { customers: 100, products: 50 } } })).toBe('stable')

    const stable = buildHealth({ series: flat, distinct: stableDistinct, costVisible: true, last: '2026-10' })

    expect(stable.state).toBe('stable')
    expect(stable.stateLabel).toBe('Estable')
  })

  it('a margin in red alone is Atención (it is not sales); sales in red alone is Riesgo', () => {
    // Revenue equal, gross profit 20 % lower: margin -20 % (red), sales green.
    const marginRed = buildHealth({
      series: [...months([100, 100, 100], [20, 20, 20], '2025-08'), ...months([100, 100, 100], [16, 16, 16], '2026-08')],
      distinct: { current: { customers: 100, products: 50 }, previous: { customers: 100, products: 50 } },
      costVisible: true,
      last: '2026-10',
    })

    expect(marginRed.components.find((item) => item.key === 'margin')?.band).toBe('red')
    expect(marginRed.state).toBe('attention')
  })

  it('without cost access the margin is hidden (no value, no band) and does not count', () => {
    const health = buildHealth({ series, distinct, costVisible: false, last: '2026-10' })
    const margin = health.components.find((item) => item.key === 'margin')

    expect(margin).toMatchObject({ costHidden: true, current: null, variation: null, band: null })
    expect(JSON.stringify(health)).not.toContain('"grossProfit"')
    expect(health.evaluated).toBe(3)
  })

  it('a comparison without data is missing ("—"), never a band; with nothing evaluable there is no state', () => {
    const health = buildHealth({
      series: [],
      distinct: { current: { customers: 0, products: 0 }, previous: { customers: 0, products: 0 } },
      costVisible: true,
      last: '2026-10',
    })

    for (const item of health.components) {
      expect(item.band).toBeNull()
      expect(item.variation).toBeNull()
    }

    expect(health.state).toBeNull()
    expect(health.stateLabel).toBeNull()
  })

  it('does not use the compliance of the month: the same history gives the same health', () => {
    const first = buildHealth({ series, distinct, costVisible: true, last: '2026-10' })
    const second = buildHealth({ series, distinct, costVisible: true, last: '2026-10' })

    expect(second).toEqual(first)
    expect(JSON.stringify(first)).not.toMatch(/attainment|cuota/i)
  })
})

describe('MB-003 block 1: compliance of the month', () => {
  it('outlook by scenarios: alta / posible / improbable (in Spanish), no percentage', () => {
    expect(outlookOf(800, SCENARIOS)).toBe('alta')
    expect(outlookOf(900, SCENARIOS)).toBe('alta')
    expect(outlookOf(1000, SCENARIOS)).toBe('posible')
    expect(outlookOf(1100, SCENARIOS)).toBe('posible')
    expect(outlookOf(1101, SCENARIOS)).toBe('improbable')
    expect(outlookOf(null, SCENARIOS)).toBeNull()
    expect(outlookOf(1000, { conservative: { revenue: null }, accelerated: { revenue: null } })).toBeNull()
  })

  it('a closed month says "Mes cerrado al X %" and has no probability nor daily sales', () => {
    const month = buildMonthStatus({
      periodStatus: 'closed',
      forecast: { revenue: 890, target: 1000, close: 890, attainment: 0.89, gap: 110, neededDaily: null, scenarios: SCENARIOS },
    })

    expect(month.state).toBe('closed')
    expect(month.text).toBe('Mes cerrado al 89.0 % de la cuota.')
    expect(month.gap).toBe(110)
    expect(month).not.toHaveProperty('outlook')
    expect(month).not.toHaveProperty('neededDaily')
  })

  it('an open month shows the close of MB-002, the gap, the daily sales and the outlook', () => {
    const month = buildMonthStatus({
      periodStatus: 'open',
      forecast: { revenue: 600, target: 1000, close: 950, attainment: 0.95, gap: 50, neededDaily: 25, scenarios: SCENARIOS },
    })

    expect(month).toMatchObject({ state: 'open', close: 950, gap: 50, neededDaily: 25, outlook: 'posible', outlookLabel: 'Posible' })
    expect(month.text).toBe('Cierre del mes $950 (95.0 % de la cuota de $1,000).')
  })

  it('no quota, no close and a month after the data are said as they are', () => {
    expect(buildMonthStatus({ periodStatus: 'closed', forecast: { revenue: 500, target: null } }).text).toBe('Mes cerrado. Sin cuota registrada.')
    expect(buildMonthStatus({ periodStatus: 'open', forecast: { revenue: 500, target: null } }).text).toBe('Mes abierto. Sin cuota registrada.')
    expect(buildMonthStatus({ periodStatus: 'open', forecast: { revenue: 0, target: 1000, close: null } }).text)
      .toBe('Mes abierto. Aún no hay días hábiles transcurridos para proyectar el cierre.')
    expect(buildMonthStatus({ periodStatus: 'after-cutoff', forecast: null }).state).toBe('after-cutoff')
  })
})

describe('MB-003 recovery rate (probability of an action)', () => {
  it('is the observed rate, and "—" (null) with fewer than 20 observations', () => {
    expect(recoveryRate({ observations: 20, recovered: 5 })).toEqual({ rate: 0.25, observations: 20, recovered: 5 })
    expect(recoveryRate({ observations: 19, recovered: 19 })).toBeNull()
    expect(recoveryRate({ observations: 0, recovered: 0 })).toBeNull()
    expect(recoveryRate({ observations: '40', recovered: '10' })?.rate).toBe(0.25)
  })
})

const ROWS = [{ customerId: 'C1', customerName: 'Cliente Uno', baseRevenue: 40000 }]

const baseInput = () => ({
  periodStatus: 'open',
  costVisible: true,
  month: { gap: 50000, neededDaily: 2500, outlook: 'posible' },
  lossWindow: { baseFrom: '2026-08', baseTo: '2026-08', inactiveFrom: '2026-09', inactiveTo: '2026-10' },
  lostCustomers: { count: 12, revenue: 90000, belowMinimum: 3, rows: ROWS },
  lostProducts: { count: 4, revenue: 20000, belowMinimum: 0, rows: [{ itemCode: 'P-1', model: 'M-1', baseRevenue: 12000 }] },
  outOfStock: { count: 2, monthlyRevenue: 15000, belowMinimum: 1, rows: [{ itemKey: 'A', itemCode: 'A', monthlyRevenue: 14000 }] },
  revenueChange: { current: 700000, previous: 1000000 },
  fallingCustomers: { count: 30, amount: 120000, belowMinimum: 10, rows: [{ customerId: 'C9', customerName: 'Cliente Nueve', decline: 30000 }] },
  opportunity: { count: 2, amount: 800000, belowMinimum: 0, rows: [{ projectId: 'P-1', name: 'Proyecto', amount: 500000 }] },
  margin: { actual: 0.2, target: 0.25, revenue: 700000 },
})

describe('MB-003 block 3: risks and opportunities (only with a number)', () => {
  it('lists the signals with an amount, the largest impact first, with the tab of the detail', () => {
    const signals = buildSignals(baseInput())

    expect(signals.map((item) => item.code)).toEqual([
      'proyectos-03-04',
      'caida-de-venta',
      'clientes-por-recuperar',
      'productos-por-recuperar',
      'agotados-con-demanda',
      'brecha-del-mes',
      'margen-bajo-objetivo',
    ].sort((left, right) => signals.findIndex((item) => item.code === left) - signals.findIndex((item) => item.code === right)))

    const amounts = signals.map((item) => item.amount)

    expect(amounts).toEqual([...amounts].sort((left, right) => right - left))

    const byCode = Object.fromEntries(signals.map((item) => [item.code, item]))

    expect(byCode['proyectos-03-04']).toMatchObject({ type: 'opportunity', amount: 800000, link: { tab: 'pronostico', filter: null } })
    expect(byCode['clientes-por-recuperar']).toMatchObject({ type: 'risk', amount: 90000, count: 12, link: { tab: 'clientes', filter: 'por-recuperar' } })
    expect(byCode['productos-por-recuperar'].link).toEqual({ tab: 'productos', filter: 'por-recuperar' })
    expect(byCode['agotados-con-demanda'].link).toEqual({ tab: 'productos', filter: 'agotados' })
    expect(byCode['caida-de-venta']).toMatchObject({ amount: 300000, link: { tab: 'ventas', filter: null } })
    expect(byCode['margen-bajo-objetivo'].amount).toBe(35000)
    expect(byCode['brecha-del-mes']).toMatchObject({ amount: 50000, link: { tab: 'pronostico', filter: null } })
  })

  it('totals are complete and the lists carry "y N más menores a $1,000"', () => {
    const lost = buildSignals(baseInput()).find((item) => item.code === 'clientes-por-recuperar')

    expect(lost?.amount).toBe(90000)
    // Every row says its name and its amount, ready to show.
    expect(lost?.rows).toEqual([{ ...ROWS[0], label: 'Cliente Uno', value: 40000 }])
    expect(lost?.moreNote).toBe('y 3 más menores a $1,000')
    expect(buildSignals(baseInput()).find((item) => item.code === 'productos-por-recuperar')?.moreNote).toBeNull()
  })

  it('a signal without a number is not shown', () => {
    const input = baseInput()
    const signals = buildSignals({
      ...input,
      lostCustomers: { count: 0, revenue: 0, belowMinimum: 0, rows: [] },
      lostProducts: null,
      outOfStock: null,
      revenueChange: { current: 990000, previous: 1000000 },
      fallingCustomers: { count: 0, amount: 0, belowMinimum: 0, rows: [] },
      opportunity: null,
      margin: { actual: 0.3, target: 0.25, revenue: 700000 },
      month: { gap: 0, neededDaily: 0 },
    })

    expect(signals).toEqual([])
  })

  it('there is no "Clientes que bajan" signal: only the sales fall, with its customers (the filter lives in the Clientes tab)', () => {
    const input = { ...baseInput(), revenueChange: { current: 1000, previous: 1000 } }
    const signals = buildSignals(input)

    expect(signals.map((item) => item.code)).not.toContain('clientes-que-bajan')
    expect(signals.map((item) => item.code)).not.toContain('caida-de-venta')
    expect(JSON.stringify(signals)).not.toMatch(/bajan/)
    expect(JSON.stringify(BRAND_INTELLIGENCE_RULES.horizons)).not.toMatch(/bajan/)
  })

  it('a sales fall against the comparable period is ONE signal with the customers that explain it (and one action)', () => {
    const signals = buildSignals(baseInput())
    const codes = signals.map((item) => item.code)

    expect(codes).toContain('caida-de-venta')

    const fall = signals.find((item) => item.code === 'caida-de-venta')

    expect(fall).toMatchObject({ amount: 300000, count: 30, link: { tab: 'ventas', filter: null } })
    expect(fall?.rows).toEqual([{ customerId: 'C9', customerName: 'Cliente Nueve', decline: 30000, label: 'Cliente Nueve', value: 30000 }])
    expect(fall?.data).toContain('cae 30.0 %')
    expect(fall?.data).toContain('(ver los que más la explican)')

    // The plan: one action "Revisar la caída de venta" with the 10 customers.
    const plan = buildPlan({ signals, rates: null, month: {}, brandKey: 'BELDEN', brandLabel: 'BELDEN', period: '2026-11' })

    expect(plan.filter((item) => item.code === 'caida-de-venta')).toHaveLength(1)
    expect(plan.map((item) => item.code)).not.toContain('clientes-que-bajan')
    expect(plan.find((item) => item.code === 'caida-de-venta')?.title).toBe('Revisar la caída de venta')
    const action = plan.find((item) => item.code === 'caida-de-venta')

    expect(action?.detail).not.toContain('Cliente Nueve')
    expect(action?.featured).toEqual([{ name: 'Cliente Nueve', amount: 30000 }])
    expect(action?.create.description).toContain('Los que más la explican: Cliente Nueve ($30,000)')
  })

  it('the sale decline needs more than -15 % (the threshold of Mi día)', () => {
    const at = (current: number) => buildSignals({ ...baseInput(), revenueChange: { current, previous: 1000 } })
      .some((item) => item.code === 'caida-de-venta')

    expect(at(850)).toBe(false)
    expect(at(849)).toBe(true)
  })

  it('a closed month has no gap of the month and no 03-04 projects; the rest stays', () => {
    const codes = buildSignals({ ...baseInput(), periodStatus: 'closed' }).map((item) => item.code)

    expect(codes).not.toContain('brecha-del-mes')
    expect(codes).not.toContain('proyectos-03-04')
    expect(codes).toContain('clientes-por-recuperar')
  })

  it('without cost access there is no margin signal', () => {
    const codes = buildSignals({ ...baseInput(), costVisible: false }).map((item) => item.code)

    expect(codes).not.toContain('margen-bajo-objetivo')
  })

  it('texts in Spanish, without the old English words', () => {
    const text = JSON.stringify(buildSignals(baseInput()))

    expect(text).not.toMatch(/Executive|Brief|Why|Recommended|AI Commercial|MB-003/)
  })
})

describe('MB-003 block 4: plan of action', () => {
  const plan = (rates: unknown = null, input = baseInput()) =>
    buildPlan({
      signals: buildSignals(input),
      rates,
      month: { outlook: 'posible' },
      brandKey: 'BELDEN',
      brandLabel: 'BELDEN',
      period: '2026-11',
    })

  it('at most 5 actions, the largest impact first, one per signal', () => {
    const items = plan()

    expect(items).toHaveLength(5)
    expect(items.map((item) => item.rank)).toEqual([1, 2, 3, 4, 5])
    expect(new Set(items.map((item) => item.code)).size).toBe(5)

    const amounts = items.map((item) => item.amount)

    expect(amounts).toEqual([...amounts].sort((left, right) => right - left))
  })

  it('the probability is the observed rate (customers, products), the outlook (gap) or "—"', () => {
    const items = plan({
      customers: { rate: 0.4, observations: 50, recovered: 20 },
      products: null,
    }, { ...baseInput(), revenueChange: { current: 1000, previous: 1000 } })
    const byCode = Object.fromEntries(items.map((item) => [item.code, item]))

    expect(byCode['clientes-por-recuperar'].probability).toEqual({ kind: 'historical', rate: 0.4, observations: 50 })
    expect(byCode['clientes-por-recuperar'].expectedAmount).toBe(36000)
    expect(byCode['productos-por-recuperar']?.probability ?? null).toBeNull()
    expect(items.find((item) => item.code === 'caida-de-venta')?.probability ?? null).toBeNull()
  })

  it('"Crear acción": the payload of the existing Actions API (rule origin, brand entity, no duplicate code per signal)', () => {
    const [first] = plan()

    expect(first?.create).toMatchObject({
      brandId: 'BELDEN',
      periodId: '2026-11',
      origin: 'rule',
      originEntityType: 'brand',
      originEntityId: 'BELDEN',
      metricKind: 'revenue',
    })
    expect(first?.create.originRuleCode).toBe(`inteligencia.${first?.code}`)
    expect(['immediate', 'short', 'medium']).toContain(first?.create.horizon)
    expect(first?.create.title).toContain('BELDEN')
    expect(first?.create.evidence).toMatchObject({ rule: 'inteligencia-v1', signal: first?.code, amount: first?.amount, period: '2026-11' })
    expect(first?.create).not.toHaveProperty('ownerUserId')
  })

  it('the detail is ONE short line (the main sentence); the main rows go apart, with their amount', () => {
    const lost = plan().find((item) => item.code === 'clientes-por-recuperar')

    expect(lost?.detail).toBe('12 clientes compraron en ago 2026 y no han vuelto en los 2 meses siguientes.')
    expect(lost?.detail).not.toContain('Principales')
    expect(lost?.detail).not.toContain('Cliente Uno')
    expect(lost?.detail.length).toBeLessThan(140)
    expect(lost?.featured).toEqual([{ name: 'Cliente Uno', amount: 40000 }])
    expect(lost?.featuredLabel).toBe('Ver principales')
    expect(lost?.featuredNote).toBe('y 3 más menores a $1,000')
  })

  it('what goes to Acciones keeps the whole story: the sentence, the main rows and the note', () => {
    const lost = plan().find((item) => item.code === 'clientes-por-recuperar')

    expect(lost?.create.description).toContain('12 clientes compraron en ago 2026')
    expect(lost?.create.description).toContain('Principales: Cliente Uno ($40,000).')
    expect(lost?.create.description).toContain('Y 3 más menores a $1,000.')
  })

  it('the sales fall lists up to 10 customers under "Ver los clientes que más la explican"', () => {
    const rows = Array.from({ length: 12 }, (_, index) => ({ customerId: `C${index}`, customerName: `Cliente ${index}`, decline: 50000 - index }))
    const signals = buildSignals({ ...baseInput(), fallingCustomers: { count: 40, amount: 600000, belowMinimum: 0, rows } })
    const fall = buildPlan({ signals, rates: null, month: {}, brandKey: 'BELDEN', brandLabel: 'BELDEN', period: '2026-11' }).find((item) => item.code === 'caida-de-venta')

    expect(fall?.featured).toHaveLength(10)
    expect(fall?.featuredLabel).toBe('Ver los clientes que más la explican')
    expect(fall?.detail).not.toContain('Cliente 0')
  })

  it('a closed month has no "cerrar la brecha" action', () => {
    const items = buildPlan({
      signals: buildSignals({ ...baseInput(), periodStatus: 'closed' }),
      rates: null,
      month: {},
      brandKey: 'BELDEN',
      brandLabel: 'BELDEN',
      period: '2026-10',
    })

    expect(items.some((item) => item.code === 'brecha-del-mes')).toBe(false)
  })
})

describe('MB-003-HOTFIX1 products show KEY and MODEL', () => {
  it('"CLAVE · MODELO"; only the key without a model (or when the model is the key); only the model without a key', () => {
    expect(productLabel('CB02BBEL03', '5302UE 008U1000')).toBe('CB02BBEL03 · 5302UE 008U1000')
    expect(productLabel(' CB02BBEL03 ', '  5302UE 008U1000 ')).toBe('CB02BBEL03 · 5302UE 008U1000')
    expect(productLabel('CB02BBEL03', null)).toBe('CB02BBEL03')
    expect(productLabel('CB02BBEL03', '')).toBe('CB02BBEL03')
    expect(productLabel('fdsd012p9', 'FDSD012P9')).toBe('fdsd012p9')
    expect(productLabel(null, 'FDSD012P9')).toBe('FDSD012P9')
    expect(productLabel(null, null)).toBeNull()
  })

  it('every product row of a signal (por recuperar, agotados) says key and model, with its amount', () => {
    const signals = buildSignals({
      ...baseInput(),
      lostProducts: { count: 2, revenue: 20000, belowMinimum: 0, rows: [
        { itemKey: 'FDSD012P9', itemCode: 'FDSD012P9', model: 'DS-2CD 5326', baseRevenue: 12000 },
        { itemKey: 'SOLOCLAVE', itemCode: 'SOLOCLAVE', model: null, baseRevenue: 8000 },
      ] },
      outOfStock: { count: 2, monthlyRevenue: 15000, belowMinimum: 0, rows: [
        { itemKey: 'CB02BBEL03', itemCode: 'CB02BBEL03', model: '5302UE 008U1000', monthlyRevenue: 14000 },
        { itemKey: 'SINMODELO', itemCode: 'SINMODELO', model: null, monthlyRevenue: 1000 },
      ] },
    })
    const byCode = Object.fromEntries(signals.map((item) => [item.code, item]))

    expect(byCode['productos-por-recuperar'].rows.map((row: { label: string, value: number }) => [row.label, row.value])).toEqual([
      ['FDSD012P9 · DS-2CD 5326', 12000],
      ['SOLOCLAVE', 8000],
    ])
    expect(byCode['agotados-con-demanda'].rows.map((row: { label: string, value: number }) => [row.label, row.value])).toEqual([
      ['CB02BBEL03 · 5302UE 008U1000', 14000],
      ['SINMODELO', 1000],
    ])
  })

  it('the plan lists the products with key and model and the text that goes to Acciones too', () => {
    const signals = buildSignals({
      periodStatus: 'closed',
      costVisible: true,
      outOfStock: { count: 1, monthlyRevenue: 14000, belowMinimum: 0, rows: [{ itemKey: 'CB02BBEL03', itemCode: 'CB02BBEL03', model: '5302UE 008U1000', monthlyRevenue: 14000 }] },
    })
    const stock = buildPlan({ signals, rates: null, month: {}, brandKey: 'BELDEN', brandLabel: 'BELDEN', period: '2026-11' }).find((item) => item.code === 'agotados-con-demanda')

    expect(stock?.featured).toEqual([{ name: 'CB02BBEL03 · 5302UE 008U1000', amount: 14000 }])
    expect(stock?.create.description).toContain('CB02BBEL03 · 5302UE 008U1000 ($14,000)')
  })

  it('the helpers of a row', () => {
    expect(rowName({ customerName: 'Cliente Uno' })).toBe('Cliente Uno')
    expect(rowName({ itemCode: 'A', model: 'B' })).toBe('A · B')
    expect(rowName({ projectId: 'P-1', name: 'Proyecto' })).toBe('Proyecto')
    expect(rowName({})).toBe('—')
    expect(rowAmount({ monthlyRevenue: 900 })).toBe(900)
    expect(rowAmount({})).toBeNull()
  })
})

describe('MB-003 block 2: summary in 3 lines', () => {
  const health = { state: 'attention', stateLabel: 'Atención' }

  it('what happens, why it matters and what to do today, each with its figure', () => {
    const signals = buildSignals(baseInput())
    const plan = buildPlan({ signals, rates: null, month: { outlook: 'posible' }, brandKey: 'BELDEN', brandLabel: 'BELDEN', period: '2026-11' })
    const summary = buildSummary({
      health,
      month: { state: 'open', text: 'Cierre del mes $950 (95.0 % de la cuota de $1,000).' },
      signals,
      plan,
    })

    expect(summary.happens?.text).toBe('Cierre del mes $950 (95.0 % de la cuota de $1,000). Salud de la marca: Atención.')
    expect(summary.matters?.text).toContain('Impacto $800,000.')
    expect(summary.matters?.signal).toBe('proyectos-03-04')
    expect(summary.today?.text).toContain('Dar seguimiento a los proyectos 03–04')
    expect(summary.today?.amount).toBe(800000)
  })

  it('"Por qué importa" is the signal of the largest impact that exists (the next one when another is missing)', () => {
    const input = baseInput()
    const without = buildSignals({ ...input, opportunity: null, revenueChange: { current: 1000, previous: 1000 } })
    const plan = buildPlan({ signals: without, rates: null, month: {}, brandKey: 'BELDEN', brandLabel: 'BELDEN', period: '2026-11' })
    const summary = buildSummary({ health, month: { state: 'open', text: 'x' }, signals: without, plan })

    expect(without[0]?.code).toBe('clientes-por-recuperar')
    expect(summary.matters?.signal).toBe('clientes-por-recuperar')
    expect(summary.matters?.text).toContain('Impacto $90,000.')
  })

  it('a line without data is null: no generic phrase', () => {
    expect(buildSummary({ health: null, month: { state: 'after-cutoff' }, signals: [], plan: [] })).toEqual({
      happens: null,
      matters: null,
      today: null,
    })
  })
})
