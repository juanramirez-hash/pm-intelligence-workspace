// MB-002-HOTFIX2: how every screen reads the sales breakdown ("día a día" + "proyectos facturados") and the
// variation at the start of an open month. The numbers come from the server (forecastRules.salesBreakdown and
// brandRules.declineEvaluation); here there is only text, never a calculation.

import type { DeclineEvaluation } from '../../../shared/calendar/calendarText'

import { EMPTY_VALUE, formatMoney } from './myDayFormat'

/** Sent by the server: daily + projects = revenue, to the peso. */
export interface SalesBreakdown {
  revenue: number
  daily: number
  projects: number
  hasProjects: boolean
}

const hasProjects = (breakdown: SalesBreakdown | null | undefined): breakdown is SalesBreakdown =>
  Boolean(breakdown) && breakdown!.hasProjects && breakdown!.projects > 0

/** Small line under a sale: "incl. $X de proyectos". null without project invoices (no line at all). */
export function includedProjectsLine(breakdown: SalesBreakdown | null | undefined): string | null {
  return hasProjects(breakdown) ? `incl. ${formatMoney(breakdown.projects)} de proyectos` : null
}

/** Sales indicator of the brand page: "día a día $A · proyectos $B". null without project invoices. */
export function dailyAndProjectsLine(breakdown: SalesBreakdown | null | undefined): string | null {
  return hasProjects(breakdown)
    ? `día a día ${formatMoney(breakdown.daily)} · proyectos ${formatMoney(breakdown.projects)}`
    : null
}

/** Inteligencia, compliance of the month: "de la venta real, $B son facturas de proyecto". */
export function projectInvoicesLine(breakdown: SalesBreakdown | null | undefined): string | null {
  return hasProjects(breakdown)
    ? `de la venta real, ${formatMoney(breakdown.projects)} son facturas de proyecto`
    : null
}

/** The variation is "—" while an open month has too few business days (the same function as the "caída" rule). */
export const variationHidden = (evaluation: DeclineEvaluation | null | undefined): boolean =>
  evaluation !== null && evaluation !== undefined && !evaluation.evaluable

/** Crece / Estable / Cae, or "—" before the business day of the comparison. */
export function trendText(label: string, evaluation: DeclineEvaluation | null | undefined): string {
  return variationHidden(evaluation) ? EMPTY_VALUE : label
}
