// MB-002-HOTFIX1: "Venta diaria necesaria" in every screen: one label, "—" for a closed month or without quota,
// "$0 · Cuota alcanzada" once the quota is reached.

import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { MyDayKpis } from '../../my-day/components/MyDayKpis'
import type { MyDayPortfolio } from '../../my-day/api/myDayTypes'
import {
  NEEDED_DAILY_LABEL,
  NEEDED_DAILY_NOTE,
  neededDailySubtitle,
  neededDailyText,
} from './forecastFormat'

const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

const PORTFOLIO = {
  brands: 3, brandsWithTarget: 3, revenue: 4_263_902, revenueWithTarget: 4_263_902, target: 53_678_862,
  attainment: 0.0794, gap: 0, projectedRevenue: 57_038_970, projectedRevenueWithTarget: 57_038_970, projectedAttainment: 1.063,
  dailyGap: 2_600_787, dailyGapStatus: 'needed', previousRevenue: 0, revenueVariation: 0, revenueVariationPercentage: null,
  grossProfit: null, grossMargin: null, brandsRequiringAttention: 0, lostCustomers: 0,
} as unknown as MyDayPortfolio

const render = (portfolio: Partial<MyDayPortfolio>, workingDays: { elapsed: number, total: number, remaining: number, holidaysExcluded: boolean } | null, periodStatus: 'open' | 'closed') =>
  text(renderToStaticMarkup(<MyDayKpis portfolio={{ ...PORTFOLIO, ...portfolio }} workingDays={workingDays} periodStatus={periodStatus} />))

describe('MB-002-HOTFIX1 text of the daily sales needed', () => {
  it('one label for every screen', () => {
    expect(NEEDED_DAILY_LABEL).toBe('Venta diaria necesaria')
  })

  it('the amount, "—" without a number and "$0 · Cuota alcanzada" in a table', () => {
    expect(neededDailyText(2_600_787)).toBe('$2,600,787')
    expect(neededDailyText(null, 'closed')).toBe('—')
    expect(neededDailyText(null, 'no-target')).toBe('—')
    expect(neededDailyText(0, 'reached')).toBe('$0 · Cuota alcanzada')
  })

  it('the line under the number says why there is none', () => {
    expect(neededDailySubtitle('reached', 6)).toBe('Cuota alcanzada')
    expect(neededDailySubtitle('closed', null)).toBe('Mes cerrado')
    expect(neededDailySubtitle('no-target', 6)).toBe('Sin cuota')
    expect(neededDailySubtitle('needed', 19)).toBe('19 días hábiles restantes')
    expect(neededDailySubtitle('needed', 1)).toBe('1 día hábil restante')
    expect(neededDailySubtitle('needed', null)).toBe('Sin días hábiles restantes')
  })

  it('the rule is written in "Cómo se calcula" words', () => {
    expect(NEEDED_DAILY_NOTE).toContain('(cuota − venta real) ÷ días hábiles restantes')
    expect(NEEDED_DAILY_NOTE).toContain('No resta los proyectos por facturar')
  })
})

describe('MB-002-HOTFIX1 Mi día', () => {
  const open = { elapsed: 4, total: 23, remaining: 19, holidaysExcluded: true }

  it('says "Venta diaria necesaria" (no longer "Brecha diaria") with the number and the days left', () => {
    const html = render({}, open, 'open')

    expect(html).toContain('Venta diaria necesaria $2,600,787')
    expect(html).toContain('19 días hábiles restantes')
    expect(html).not.toContain('Brecha diaria')
  })

  it('quota reached: $0 with "Cuota alcanzada"', () => {
    const html = render({ dailyGap: 0, dailyGapStatus: 'reached' }, open, 'open')

    expect(html).toContain('Venta diaria necesaria $0')
    expect(html).toContain('Cuota alcanzada')
  })

  it('closed month and no quota: "—" and the reason', () => {
    const closed = render({ dailyGap: null, dailyGapStatus: 'closed' }, null, 'closed')

    expect(closed).toContain('Venta diaria necesaria —')
    expect(closed).toContain('Mes cerrado')
    expect(render({ dailyGap: null, dailyGapStatus: 'no-target', target: null }, open, 'open')).toContain('Venta diaria necesaria — Sin cuota')
  })
})
