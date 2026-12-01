// MB-002: texts and composition of the month close.

import { describe, expect, it } from 'vitest'

import {
  CLOSE_LABEL,
  CLOSE_RULE_NOTE,
  CONTRIBUTION_LABELS,
  compositionLines,
  compositionText,
  confidenceLabel,
  contributionLabel,
  exportFileName,
  forecastReasonMessage,
  probabilityText,
  spreadText,
  stageRuleNote,
} from './forecastFormat'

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
    const lines = compositionLines(PARTS, 6)

    expect(lines.map((line) => line.key)).toEqual(['real', 'pace', 'projects'])
    expect(lines.reduce((total, line) => total + line.value, 0)).toBe(PARTS.close)
    expect(lines[0]?.detail).toBe('$600,000 de ventas sin proyectos + $300,000 de proyectos facturados')
    expect(lines[1]?.detail).toBe('$40,000 por día × 6 días hábiles restantes')
  })

  it('without pace the composition says so (the pace is missing, not 0)', () => {
    const [, pace] = compositionLines({ ...PARTS, dailyPace: null, paceRemaining: 0, close: null }, 0)

    expect(pace?.detail).toContain('Sin ritmo')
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
      ...compositionLines(PARTS, 6).flatMap((line) => [line.label, line.detail]),
    ].join(' ')

    expect(everything).not.toMatch(/Project-Aware|Upside|Baseline|Pipeline|Superseded|MB-002/i)
  })

  it('the export file is named by view and period', () => {
    expect(exportFileName('mine', '2026-11')).toBe('pronostico-mis-marcas-2026-11.xlsx')
    expect(exportFileName('all', null)).toBe('pronostico-todas-sin-periodo.xlsx')
  })
})
