// MB-003: the read-only simulation (the OLD numbers reproduced next to the NEW
// blocks) and that it writes nothing.

import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  OLD_GRADES,
  formatNew,
  formatOld,
  oldElapsedDays,
  oldExecutiveScore,
  oldHealthScore,
  oldLossWindow,
  oldLostCustomersQuery,
  oldLostProductsQuery,
  oldProbability,
  oldRecovery,
} from '../../server/scripts/simulateBrandIntelligence.js'

describe('MB-003 simulation: the old engine reproduced', () => {
  it('the weekdays through the data end with the quota template, no holidays (the old rule)', () => {
    expect(oldElapsedDays('2026-11', '2026-11-30', 20)).toBe(20)
    expect(oldElapsedDays('2026-11', '2026-11-26', 21)).toBe(19)
    expect(oldElapsedDays('2026-11', '2026-12-05', 20)).toBe(20)
    expect(oldElapsedDays('2026-11', '2026-10-31', 20)).toBe(0)
    expect(oldElapsedDays('2026-11', '2026-11-26', null)).toBeNull()
    expect(oldElapsedDays('2026-11', null, 20)).toBeNull()
  })

  it('the "probabilidad de cumplir" of BELDEN: a month closed at 89 % with 20 days shows 52.3 %', () => {
    // 50 + (0.89 - 1) x 90 + (0.89 - 1) x 35 + 20 x 0.8 = 52.25
    expect(oldProbability({ revenue: 890, target: 1000, templateDays: 20, elapsed: 20 })).toBe(52.3)
  })

  it('no probability without quota or elapsed days', () => {
    expect(oldProbability({ revenue: 890, target: null, templateDays: 20, elapsed: 20 })).toBeNull()
    expect(oldProbability({ revenue: 890, target: 1000, templateDays: 20, elapsed: 0 })).toBeNull()
  })

  it('the old loss window: the 3rd-to-last completed month is the base, the last two the inactivity', () => {
    const periods = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']

    expect(oldLossWindow(periods, '2026-11-30')).toEqual({ base: '2026-09', inactive: ['2026-10', '2026-11'] })
    expect(oldLossWindow(periods, '2026-11-26')).toEqual({ base: '2026-08', inactive: ['2026-09', '2026-10'] })
    expect(oldLossWindow(['2026-10', '2026-11'], '2026-11-30')).toBeNull()
  })

  it('the old recovery: 65 % of the base revenue; it covers a share of the gap', () => {
    expect(oldRecovery({ lostBaseRevenue: 1000, gap: 500 })).toEqual({ expected: 650, coverage: 1 })
    expect(oldRecovery({ lostBaseRevenue: 1000, gap: 1300 }).coverage).toBe(0.5)
    expect(oldRecovery({ lostBaseRevenue: 1000, gap: 0 }).coverage).toBe(1)
    expect(oldRecovery({ lostBaseRevenue: 1000, gap: null }).coverage).toBeNull()
  })

  it('the old health score renormalizes the evaluable components (customers, products and trend are never evaluated)', () => {
    const health = oldHealthScore({
      revenue: 890,
      grossProfit: 200,
      target: 1000,
      targetGrossProfit: 250,
      targetMargin: 0.25,
      templateDays: 20,
      elapsed: 20,
    })

    // 89, 80, margin 22.47/25 = 89.9, forecast 89, pace 89 with weights 25/20/15/15/10
    expect(health.score).toBeCloseTo(87.3, 0)
    expect(Object.keys(health.scores)).toEqual(['revenue', 'grossProfit', 'margin', 'forecast', 'pace'])
  })

  it('the old Executive Score: 40 / 30 / 20 / 10, per-component rounding, bands 85 / 70 / 55 / 40', () => {
    const result = oldExecutiveScore({
      health: 90,
      attainments: [1.2, 0.8, null],
      previousCustomers: 200,
      lostCustomers: 50,
      previousProducts: 100,
      lostProducts: 0,
    })

    // health 36 + target (100 + 80)/2 = 90 x 30 % = 27 + retention 75 x 20 % = 15 + continuity 100 x 10 % = 10
    expect(result.score).toBe(88)
    expect(result.label).toBe('Excelente')
    expect(result.components.map((item: { weight: number }) => item.weight)).toEqual([40, 30, 20, 10])
    expect(OLD_GRADES.map((grade) => grade.label)).toEqual(['Excelente', 'Saludable', 'Atención', 'Riesgo', 'Crítico'])
    expect(oldExecutiveScore({ health: null, attainments: [], previousCustomers: 0, lostCustomers: 0, previousProducts: 0, lostProducts: 0 }).score).toBe(65)
  })
})

describe('MB-003 simulation: read only', () => {
  it('the old numbers are read with SELECTs only', () => {
    for (const query of [oldLostCustomersQuery('BELDEN', { base: '2026-09', inactive: ['2026-10', '2026-11'] }), oldLostProductsQuery('BELDEN', { base: '2026-09', inactive: ['2026-10', '2026-11'] })]) {
      expect(query.sql.replace(/'[^']*'/g, '')).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE)\b/)
    }

    expect(oldLostCustomersQuery('BELDEN', { base: '2026-09', inactive: ['2026-10', '2026-11'] }).params).toEqual(['BELDEN', '2026-09', ['2026-10', '2026-11']])
  })

  it('the script runs inside a read-only transaction that is rolled back, and never writes', () => {
    const source = readFileSync('server/scripts/simulateBrandIntelligence.js', 'utf8')

    expect(source).toContain("'BEGIN READ ONLY'")
    expect(source).toContain("'ROLLBACK'")
    expect(source.replace(/\/\/.*$/gm, '')).not.toMatch(/\b(INSERT INTO|UPDATE [a-z_]+ SET|DELETE FROM|TRUNCATE|DROP TABLE)\b/)
  })
})

const NEW_RESULT = {
  month: { state: 'closed', text: 'Mes cerrado al 89.0 % de la cuota.', gap: 110000 },
  health: {
    stateLabel: 'Atención',
    last: '2026-11',
    components: [
      { key: 'revenue', label: 'Venta', current: 285, comparison: 300, variation: -0.05, band: 'green' },
      { key: 'margin', label: 'Margen', costHidden: true, band: null },
    ],
  },
  summary: { happens: { text: 'Mes cerrado al 89.0 % de la cuota.' }, matters: { text: 'Clientes por recuperar: ...' }, today: null },
  signals: [
    { type: 'risk', code: 'clientes-por-recuperar', title: 'Clientes por recuperar', amount: 90000, count: 12, data: '12 clientes ...', link: { tab: 'clientes', filter: 'por-recuperar' }, moreNote: 'y 3 más menores a $1,000', rows: [] },
    { type: 'risk', code: 'clientes-que-bajan', title: 'Clientes que bajan', amount: 400000, count: 6, data: '6 clientes caen más de 15 %.', link: { tab: 'clientes', filter: 'bajan' }, moreNote: null, netVariation: 0.013, stoppedAmount: 150000, rows: [{ customerName: 'Cliente Siete', decline: 90000 }] },
  ],
  plan: [
    { rank: 1, title: 'Recuperar clientes sin compra', amount: 90000, expectedAmount: 22500, probability: { kind: 'historical', rate: 0.25, observations: 40 }, existingAction: { id: '17' } },
  ],
  recovery: { customers: { rate: 0.25, observations: 40 }, products: null, observed: { customers: { observations: 40 }, products: { observations: 7 } } },
  manufacturersExcluded: 1,
}

describe('MB-003 simulation: printing', () => {
  it('the NEW blocks: health with the figure of each light, the compliance, summary, table and plan', () => {
    const text = formatNew(NEW_RESULT).join('\n')

    expect(text).toContain('Salud: Atención (meses cerrados hasta nov 2026)')
    expect(text).toContain('Venta: 285 contra 300 → -5.0 % · verde')
    expect(text).toContain('Margen: sin acceso a costos')
    expect(text).toContain('Cumplimiento del mes: Mes cerrado al 89.0 % de la cuota.')
    expect(text).toContain('Qué hacer hoy: —')
    expect(text).toContain('Clientes por recuperar · impacto $90,000')
    expect(text).toContain('pestaña clientes (por-recuperar)')
    expect(text).toContain('y 3 más menores a $1,000')
    expect(text).toContain('venta neta de la marca en el mismo periodo +1.3 %')
    expect(text).toContain('$150,000 de la caída son clientes sin ninguna compra en esos 3 meses')
    expect(text).toContain('· Cliente Siete $90,000')
    expect(text).toContain('1. Recuperar clientes sin compra · impacto $90,000 · recuperable esperado $22,500 · probabilidad 25.0 % (tasa de 40 observaciones) · ya existe la acción #17')
    expect(text).toContain('productos — (7 observaciones, mínimo 20)')
    expect(text).toContain('Fabricantes excluidos configurados: 1')
  })

  it('prints the probability of an open month in Spanish and the six brands by default', () => {
    const open = formatNew({
      ...NEW_RESULT,
      month: { state: 'open', text: 'Cierre del mes $950 (95.0 % de la cuota de $1,000).', attainment: 0.6, gap: 50, neededDaily: 25, outlook: 'posible' },
    }).join('\n')
    const source = readFileSync('server/scripts/simulateBrandIntelligence.js', 'utf8')

    expect(open).toContain('probabilidad posible')
    expect(source).toContain('BELDEN,UNV (UNIVIEW),STREAMAX - MERIVA,ZKTECO,AJAX,KIDDE')
  })

  it('a month after the data prints only the message', () => {
    expect(formatNew({ month: { state: 'after-cutoff', text: 'Mes posterior al corte de datos: aún no hay venta para evaluar.' } }).join('\n'))
      .toContain('Mes posterior al corte de datos')
  })

  it('the OLD numbers next to the new count of customers to recover', () => {
    const old = {
      executive: { label: 'Excelente', score: 86.7, components: [{ key: 'health', score: 90 }] },
      health: { score: 90 },
      probability: 52.3,
      elapsed: 20,
      templateDays: 20,
      revenueGap: 110000,
      attainment: 0.89,
      recovery: { expected: 585000, coverage: 1 },
      lostCustomers: 114,
      window: { base: '2026-09', inactive: ['2026-10', '2026-11'] },
      lostProducts: 8,
    }
    const text = formatOld(old, NEW_RESULT).join('\n')

    expect(text).toContain('Executive Score: Excelente · 86.7')
    expect(text).toContain('Probabilidad de cumplir la cuota: 52.3 %')
    expect(text).toContain('sin rama de mes cerrado')
    expect(text).toContain('Recuperación esperada: $585,000 (65 % de la venta base)')
    expect(text).toContain('Clientes que dejaron de comprar: 114')
    expect(text).toContain('sin filtro de venta > 0')
    expect(text).toContain('ahora: 12 clientes por recuperar, $90,000')
  })
})
