// MB-002: texts and composition of the month close.

import { describe, expect, it } from 'vitest'

import {
  CLOSE_LABEL,
  CLOSE_RULE_NOTE,
  CONTRIBUTION_LABELS,
  PACE_CLOSED,
  PACE_NO_ELAPSED_DAYS,
  PACE_NO_REMAINING_DAYS,
  closeCalendar,
  compositionLines,
  compositionText,
  confidenceLabel,
  contributionLabel,
  exportFileName,
  forecastReasonMessage,
  paceDetailText,
  probabilityText,
  spreadText,
  stageRuleNote,
} from './forecastFormat'

const OPEN = closeCalendar('open', { elapsed: 15, remaining: 6 })

const PARTS = {
  transactional: 600000,
  project: 300000,
  dailyPace: 40000,
  paceRemaining: 240000,
  pipelineWeighted: 120000,
  close: 1260000,
}

describe('MB-002 forecast texts', () => {
  it('names the close "Cierre del mes" and states the new rule', () => {
    expect(CLOSE_LABEL).toBe('Cierre del mes')
    expect(CLOSE_RULE_NOTE).toContain('venta real')
    expect(CLOSE_RULE_NOTE).toContain('ritmo sin proyectos × días hábiles restantes')
    expect(CLOSE_RULE_NOTE).toContain('proyectos 05–06 ponderados')
  })

  it('the composition adds up to the close', () => {
    const lines = compositionLines(PARTS, OPEN)

    expect(lines.map((line) => line.key)).toEqual(['real', 'pace', 'projects'])
    expect(lines.reduce((total, line) => total + line.value, 0)).toBe(PARTS.close)
    expect(lines[0]?.detail).toBe('$600,000 de ventas sin proyectos + $300,000 de proyectos facturados')
    expect(lines[1]?.detail).toBe('$40,000 por día × 6 días hábiles restantes')
  })

  it('"Ritmo restante" says why there is no pace: closed month, no days left, none elapsed', () => {
    const none = { ...PARTS, dailyPace: null, paceRemaining: 0 }

    expect(paceDetailText(none, closeCalendar('closed', { elapsed: 21, remaining: 0 }))).toBe('Mes cerrado')
    expect(paceDetailText(PARTS, closeCalendar('closed', { elapsed: 21, remaining: 0 }))).toBe(PACE_CLOSED)
    expect(paceDetailText(none, closeCalendar('open', { elapsed: 21, remaining: 0 }))).toBe('Sin días hábiles restantes')
    expect(PACE_NO_REMAINING_DAYS).toBe('Sin días hábiles restantes')
    expect(paceDetailText(none, closeCalendar('open', { elapsed: 0, remaining: 21 }))).toBe('Aún no hay días hábiles transcurridos')
    expect(PACE_NO_ELAPSED_DAYS).toBe('Aún no hay días hábiles transcurridos')
    // Without calendar and without pace it is not 0: no days elapsed.
    expect(paceDetailText(none)).toBe('Aún no hay días hábiles transcurridos')
    expect(paceDetailText(none, closeCalendar('after-cutoff', { elapsed: 0, remaining: 0 }))).toBe('Mes posterior al corte de datos')
  })

  it('with pace it keeps the current text', () => {
    expect(paceDetailText(PARTS, OPEN)).toBe('$40,000 por día × 6 días hábiles restantes')
    expect(paceDetailText(PARTS, closeCalendar('open', { elapsed: 20, remaining: 1 }))).toBe('$40,000 por día × 1 día hábil restante')
    expect(paceDetailText(PARTS)).toBe('$40,000 por día hábil')
  })

  it('the pace line of the composition uses it', () => {
    const closed = compositionLines({ ...PARTS, dailyPace: null, paceRemaining: 0 }, closeCalendar('closed', { elapsed: 21, remaining: 0 }))

    expect(closed[1]?.detail).toBe('Mes cerrado')
    expect(closed[1]?.value).toBe(0)
    expect(compositionLines({ ...PARTS, dailyPace: null, paceRemaining: 0, close: null }, closeCalendar('open', { elapsed: 0, remaining: 21 }))[1]?.detail)
      .toBe('Aún no hay días hábiles transcurridos')
  })

  it('the tooltip is one line with the parts; no close, no invented number', () => {
    expect(compositionText(PARTS)).toBe(
      'Venta real $900,000 + ritmo restante $240,000 + proyectos 05–06 ponderados $120,000 = $1,260,000',
    )
    expect(compositionText({ ...PARTS, close: null })).toBe('Sin cierre: no hay ritmo para proyectar.')
    expect(compositionText(null)).toBe('Sin cierre: no hay ritmo para proyectar.')
    expect(compositionText(undefined)).toContain('Sin cierre')
  })

  it('missing values are "—", never 0', () => {
    expect(probabilityText(null)).toBe('—')
    expect(probabilityText(0.8)).toBe('80 %')
    expect(spreadText(null)).toBe('—')
    expect(spreadText(0.1)).toBe('±10 %')
    expect(confidenceLabel(null)).toBe('—')
    expect(confidenceLabel('medium')).toBe('Media')
    expect(contributionLabel(null)).toBe('—')
  })

  it('the stage probabilities come from the rule of the server', () => {
    expect(stageRuleNote({ '05': 0.6, '06': 0.8 })).toBe('Ponderación por etapa: 06 = 80 %, 05 = 60 %.')
    expect(stageRuleNote(undefined)).toContain('etapa')
  })

  it('the server reasons are in Spanish', () => {
    expect(forecastReasonMessage('no-brand-assignments')).toBe('No tienes marcas asignadas.')
    expect(forecastReasonMessage('no-sales-data')).toBe('No hay ventas cargadas.')
    expect(forecastReasonMessage('otra')).toBe('Sin datos para mostrar.')
    expect(forecastReasonMessage(undefined)).toBeNull()
  })

  it('no text uses the old English words', () => {
    const everything = [
      CLOSE_RULE_NOTE,
      ...Object.values(CONTRIBUTION_LABELS),
      ...compositionLines(PARTS, OPEN).flatMap((line) => [line.label, line.detail]),
    ].join(' ')

    expect(everything).not.toMatch(/Project-Aware|Upside|Baseline|Pipeline|Superseded|MB-002/i)
  })

  it('the export file is named by view and period', () => {
    expect(exportFileName('mine', '2026-11')).toBe('pronostico-mis-marcas-2026-11.xlsx')
    expect(exportFileName('all', null)).toBe('pronostico-todas-sin-periodo.xlsx')
  })
})
