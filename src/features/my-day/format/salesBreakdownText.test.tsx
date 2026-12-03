// MB-002-HOTFIX2: how the screens read the sales breakdown ("incl. $X de proyectos", "día a día $A · proyectos $B",
// "de la venta real, $B son facturas de proyecto") and the variation at the start of an open month ("—" and
// "Se compara a partir del día hábil 10"). Static markup, no network. The numbers come from the server.

import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { MonthCard } from '../../brand-insights/components/HealthStateBlock'
import type { MonthStatus } from '../../brand-insights/api/insightsTypes'
import type { BrandDirectoryRow, BrandHeaderResponse, BrandMonthOverMonth } from '../../brands/api/brandsTypes'
import { BrandIndicators, MonthComparison } from '../../brands/components/BrandSalesTab'
import { BrandsDirectoryTable } from '../../brands/pages/BrandsDirectoryPage'
import { variationNote, type DeclineEvaluation } from '../../../shared/calendar/calendarText'
import { MyDayBrandTable } from '../components/MyDayBrandTable'
import { MyDayKpis } from '../components/MyDayKpis'
import type { MyDayBrand, MyDayPortfolio } from '../api/myDayTypes'
import {
  dailyAndProjectsLine,
  includedProjectsLine,
  projectInvoicesLine,
  trendText,
  variationHidden,
  type SalesBreakdown,
} from './salesBreakdownText'

const render = (element: ReactElement) => renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>)
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

const WITH_PROJECTS: SalesBreakdown = { revenue: 4_263_902, daily: 3_000_000, projects: 1_263_902, hasProjects: true }
const WITHOUT_PROJECTS: SalesBreakdown = { revenue: 500_000, daily: 500_000, projects: 0, hasProjects: false }

// Business day 1, 9, 10 of November 2026 (21 business days) and a closed month.
const DAY_1: DeclineEvaluation = { minWorkingDays: 10, elapsed: 1, total: 21, evaluable: false }
const DAY_9: DeclineEvaluation = { minWorkingDays: 10, elapsed: 9, total: 21, evaluable: false }
const DAY_10: DeclineEvaluation = { minWorkingDays: 10, elapsed: 10, total: 21, evaluable: true }
const CLOSED: DeclineEvaluation = { minWorkingDays: 10, elapsed: 21, total: 21, evaluable: true }

const NOTE = 'Se compara a partir del día hábil 10'

describe('MB-002-HOTFIX2 the text of the breakdown (one set of functions)', () => {
  it('"incl. $X de proyectos", only when X > 0', () => {
    expect(includedProjectsLine(WITH_PROJECTS)).toBe('incl. $1,263,902 de proyectos')
    expect(includedProjectsLine(WITHOUT_PROJECTS)).toBeNull()
    expect(includedProjectsLine(null)).toBeNull()
    expect(includedProjectsLine(undefined)).toBeNull()
    expect(includedProjectsLine({ ...WITH_PROJECTS, projects: 0 })).toBeNull()
  })

  it('"día a día $A · proyectos $B" and "de la venta real, $B son facturas de proyecto"', () => {
    expect(dailyAndProjectsLine(WITH_PROJECTS)).toBe('día a día $3,000,000 · proyectos $1,263,902')
    expect(projectInvoicesLine(WITH_PROJECTS)).toBe('de la venta real, $1,263,902 son facturas de proyecto')
    expect(dailyAndProjectsLine(WITHOUT_PROJECTS)).toBeNull()
    expect(projectInvoicesLine(WITHOUT_PROJECTS)).toBeNull()
  })

  it('the two numbers of the line add up to the sale shown', () => {
    expect(WITH_PROJECTS.daily + WITH_PROJECTS.projects).toBe(WITH_PROJECTS.revenue)
  })
})

describe('MB-002-HOTFIX2 the note and the label of the variation', () => {
  it('"Se compara a partir del día hábil 10" on days 1 and 9; nothing from day 10 or in a closed month', () => {
    expect(variationNote(DAY_1)).toBe(NOTE)
    expect(variationNote(DAY_9)).toBe(NOTE)
    expect(variationNote(DAY_10)).toBeNull()
    expect(variationNote(CLOSED)).toBeNull()
    expect(variationNote(undefined)).toBeNull()
  })

  it('the label Crece/Cae is "—" before day 10 and as always after it', () => {
    expect(variationHidden(DAY_1)).toBe(true)
    expect(variationHidden(DAY_9)).toBe(true)
    expect(variationHidden(DAY_10)).toBe(false)
    expect(variationHidden(CLOSED)).toBe(false)
    expect(variationHidden(undefined)).toBe(false)
    expect(trendText('Cae', DAY_9)).toBe('—')
    expect(trendText('Cae', DAY_10)).toBe('Cae')
    expect(trendText('Cae', CLOSED)).toBe('Cae')
    expect(trendText('Cae', undefined)).toBe('Cae')
  })
})

const BASE = {
  brandKey: 'UNVUNIVIEW',
  brandLabel: 'UNV (UNIVIEW)',
  revenue: 4_263_902,
  target: { revenue: 5_000_000, grossProfit: null, grossMargin: null, workingDays: 21 },
  previousRevenue: 6_000_000,
  revenueVariation: -1_736_098,
  revenueVariationPercentage: -0.2893,
  grossProfit: 60000,
  grossMargin: 0.2,
  customers: 12,
  products: 30,
  lifecycleStatus: 'active',
  trendStatus: 'declining',
  requiresAttention: false,
  attentionReason: null,
  lostCustomers: 0,
  attainment: 0.85,
  gap: 100000,
  projectedRevenue: 5_100_000,
  projectedAttainment: 1.02,
  forecast: null,
  salesBreakdown: WITH_PROJECTS,
  hasSalesInPeriod: true,
  firstSaleDate: null,
  lastSaleDate: null,
}

const brand = (overrides: Record<string, unknown> = {}) => ({ ...BASE, participation: 0.5, ...overrides }) as unknown as MyDayBrand
const row = (overrides: Record<string, unknown> = {}) => ({ ...BASE, ...overrides }) as unknown as BrandDirectoryRow

// What the server sends before business day 10: variation null and trend "sin comparativo".
const EARLY = { revenueVariation: null, revenueVariationPercentage: null, trendStatus: 'without_comparison' }

describe('MB-002-HOTFIX2 Mi día brand table', () => {
  it('shows the small line under the sale only with project invoices', () => {
    const html = render(<MyDayBrandTable brands={[brand(), brand({ brandKey: 'B', brandLabel: 'B', salesBreakdown: WITHOUT_PROJECTS })]} declineEvaluation={DAY_10} />)
    const withProjects = html.split('data-my-day-brand="UNVUNIVIEW"')[1]?.split('</tr>')[0] ?? ''
    const without = html.split('data-my-day-brand="B"')[1]?.split('</tr>')[0] ?? ''

    expect(text(withProjects)).toContain('$4,263,902 incl. $1,263,902 de proyectos')
    expect(withProjects).toContain('data-sales-breakdown="projects"')
    expect(without).not.toContain('data-sales-breakdown')
    expect(text(without)).not.toContain('proyectos')
  })

  it.each([
    ['day 1', DAY_1],
    ['day 9', DAY_9],
  ])('%s: the Variación column and the Crece/Cae label are "—" (note as tooltip)', (_name, evaluation) => {
    const html = render(<MyDayBrandTable brands={[brand(EARLY)]} declineEvaluation={evaluation} />)
    const cells = html.split('data-my-day-brand="UNVUNIVIEW"')[1]?.split('</tr>')[0] ?? ''

    expect(cells).toContain(`title="${NOTE}"`)
    expect(text(cells)).not.toContain('Cae')
    expect(text(cells)).not.toContain('Sin comparativo')
    expect(text(cells)).not.toMatch(/-\d+\.\d%/)
  })

  it('day 10 and a closed month: the variation and Cae are visible as always', () => {
    for (const evaluation of [DAY_10, CLOSED]) {
      const html = render(<MyDayBrandTable brands={[brand()]} declineEvaluation={evaluation} />)

      expect(text(html)).toContain('Cae')
      expect(text(html)).toContain('-28.9%')
      expect(html).not.toContain(NOTE)
    }
  })
})

describe('MB-002-HOTFIX2 Mi día portfolio total', () => {
  const portfolio = (salesBreakdown: SalesBreakdown | null) => ({
    brands: 2, brandsWithTarget: 2, revenue: 4_263_902, revenueWithTarget: 4_263_902, target: 5_000_000,
    attainment: 0.85, gap: 0, projectedRevenue: 5_100_000, projectedRevenueWithTarget: 5_100_000, projectedAttainment: 1.02,
    dailyGap: 100_000, dailyGapStatus: 'needed', previousRevenue: 0, revenueVariation: null, revenueVariationPercentage: null,
    grossProfit: null, grossMargin: null, brandsRequiringAttention: 0, lostCustomers: 0, salesBreakdown,
  }) as unknown as MyDayPortfolio
  const days = { elapsed: 4, total: 21, remaining: 17, holidaysExcluded: true }

  it('"Venta del mes" carries the same line; without projects it does not', () => {
    const withProjects = text(renderToStaticMarkup(<MyDayKpis portfolio={portfolio(WITH_PROJECTS)} workingDays={days} periodStatus="open" />))
    const without = text(renderToStaticMarkup(<MyDayKpis portfolio={portfolio(WITHOUT_PROJECTS)} workingDays={days} periodStatus="open" />))

    expect(withProjects).toContain('Venta del mes $4,263,902')
    expect(withProjects).toContain('incl. $1,263,902 de proyectos')
    expect(without).not.toContain('de proyectos')
  })
})

describe('MB-002-HOTFIX2 Marcas directory', () => {
  it('the line under the sale (only with projects, only with sales) and "—" for the variation before day 10', () => {
    const html = render(<BrandsDirectoryTable rows={[row(EARLY), row({ brandKey: 'B', brandLabel: 'B', salesBreakdown: WITHOUT_PROJECTS, ...EARLY })]} declineEvaluation={DAY_9} />)
    const first = html.split('data-brand-row="UNVUNIVIEW"')[1]?.split('</tr>')[0] ?? ''
    const second = html.split('data-brand-row="B"')[1]?.split('</tr>')[0] ?? ''

    expect(text(first)).toContain('$4,263,902 incl. $1,263,902 de proyectos')
    expect(second).not.toContain('data-sales-breakdown')
    expect(first).toContain(`title="${NOTE}"`)
    expect(text(first)).not.toContain('Cae')
    expect(text(first)).not.toMatch(/-\d+\.\d%/)
  })

  it('day 10 and a closed month: the variation is shown', () => {
    for (const evaluation of [DAY_10, CLOSED]) {
      const html = render(<BrandsDirectoryTable rows={[row()]} declineEvaluation={evaluation} />)

      expect(text(html)).toContain('-28.9%')
      expect(text(html)).toContain('Cae')
    }
  })
})

describe('MB-002-HOTFIX2 brand page, Ventas tab', () => {
  const header = (overrides: Record<string, unknown> = {}) => ({
    ok: true, brandKey: 'UNVUNIVIEW', brandLabel: 'UNV (UNIVIEW)', period: '2026-11', periods: ['2026-11'],
    dataCutoff: '2026-11-24', costHidden: false, hasSalesInPeriod: true, brand: BASE, ...overrides,
  }) as unknown as BrandHeaderResponse

  it('the sales indicator says "día a día $A · proyectos $B"; without projects it has no line', () => {
    const withProjects = text(render(<BrandIndicators header={header()} />))
    const without = text(render(<BrandIndicators header={header({ brand: { ...BASE, salesBreakdown: WITHOUT_PROJECTS } })} />))

    expect(withProjects).toContain('día a día $3,000,000 · proyectos $1,263,902')
    expect(without).not.toContain('día a día')
  })

  it('the Crece/Cae label of the header is "—" before day 10 and visible from day 10', () => {
    const early = render(<BrandIndicators header={header({ brand: { ...BASE, ...EARLY }, declineEvaluation: DAY_1 })} />)
    const later = render(<BrandIndicators header={header({ declineEvaluation: DAY_10 })} />)

    expect(text(early.split('data-brand-indicator="revenue"')[0])).not.toContain('Cae')
    expect(text(early.split('data-brand-indicator="revenue"')[0])).toContain('—')
    expect(text(later.split('data-brand-indicator="revenue"')[0])).toContain('Cae')
  })

  const side = (revenue: number) => ({ dateFrom: '2026-11-01', dateTo: '2026-11-02', workingDays: 1, revenue, grossProfit: 0, grossMargin: 0, quantity: 1, documents: 1, customers: 1, products: 1 })
  const none = { amount: null, percentage: null }
  const month = (variations: BrandMonthOverMonth['variations'], declineEvaluation: DeclineEvaluation) => ({
    available: true, costHidden: false, declineEvaluation, current: side(100), previous: side(200), variations,
  }) as unknown as BrandMonthOverMonth

  it('month against month: every variation "—" with the note before day 10; visible after it', () => {
    const early = text(render(<MonthComparison data={month({ revenue: none, grossProfit: none, grossMarginPoints: null, customers: none, products: none, documents: none }, DAY_1)} />))
    const later = text(render(<MonthComparison data={month({ revenue: { amount: -100, percentage: -0.5 }, grossProfit: none, grossMarginPoints: null, customers: none, products: none, documents: none }, DAY_10)} />))

    expect(early).toContain(NOTE)
    expect(early).not.toContain('-50.0%')
    expect(later).toContain('-50.0%')
    expect(later).not.toContain(NOTE)
  })
})

describe('MB-002-HOTFIX2 Inteligencia: compliance of the month', () => {
  const month = (salesBreakdown: SalesBreakdown | null) => ({
    state: 'open', text: 'Cierre del mes $5,100,000', revenue: 4_263_902, salesBreakdown, attainment: 0.85, close: 5_100_000, gap: 0,
  }) as unknown as MonthStatus

  it('one line "de la venta real, $B son facturas de proyecto"; none without project invoices', () => {
    const withProjects = text(render(<MonthCard month={month(WITH_PROJECTS)} />))
    const without = text(render(<MonthCard month={month(WITHOUT_PROJECTS)} />))

    expect(withProjects).toContain('de la venta real, $1,263,902 son facturas de proyecto')
    expect(without).not.toContain('facturas de proyecto')
    expect(text(render(<MonthCard month={month(null)} />))).not.toContain('facturas de proyecto')
  })
})
