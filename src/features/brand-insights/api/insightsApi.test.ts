// MB-003: the client of the brand "Inteligencia" reads /api/brands/:brand/intelligence
// and "Crear acción" writes /api/actions, through authenticatedFetch. Never /api/data/*.

import { beforeEach, describe, expect, it, vi } from 'vitest'

const authenticatedFetch = vi.hoisted(() => vi.fn())

vi.mock('../../../shared/http/authenticatedFetch', () => ({
  authenticatedFetch,
}))

import type { CreateActionBody } from './insightsTypes'

import {
  InsightsApiError,
  createRuleAction,
  intelligencePath,
  loadBrandIntelligence,
} from './insightsApi'

import { runCreateAction } from '../actions/createActionFlow'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const calledUrls = () => authenticatedFetch.mock.calls.map(([url]) => String(url))

const BODY: CreateActionBody = {
  brandId: 'BELDEN',
  periodId: '2026-11',
  title: 'Recuperar clientes sin compra · BELDEN',
  description: '114 clientes ...',
  horizon: 'short',
  origin: 'rule',
  originRuleCode: 'inteligencia.clientes-por-recuperar',
  originEntityType: 'brand',
  originEntityId: 'BELDEN',
  metricKind: 'revenue',
  evidence: { rule: 'inteligencia-v1', signal: 'clientes-por-recuperar', amount: 1703412 },
}

beforeEach(() => {
  authenticatedFetch.mockReset()
  authenticatedFetch.mockImplementation(async () => json({ ok: true }))
})

describe('MB-003 intelligence API client', () => {
  it('one call to /api/brands/:brand/intelligence, with the period when there is one', async () => {
    await loadBrandIntelligence('BELDEN', null)
    await loadBrandIntelligence('UNV (UNIVIEW)', '2026-11')

    expect(calledUrls()).toEqual([
      '/api/brands/BELDEN/intelligence',
      '/api/brands/UNV%20(UNIVIEW)/intelligence?period=2026-11',
    ])
    expect(intelligencePath('BELDEN', '2026-10')).toBe('/api/brands/BELDEN/intelligence?period=2026-10')
  })

  it('never reads the /api/data/* datasets', async () => {
    await loadBrandIntelligence('BELDEN', '2026-11')
    await createRuleAction(BODY)

    expect(calledUrls().some((url) => url.startsWith('/api/data'))).toBe(false)
  })

  it('sends the signal and the JSON header', async () => {
    const signal = new AbortController().signal

    await loadBrandIntelligence('BELDEN', null, signal)

    expect(authenticatedFetch).toHaveBeenCalledWith('/api/brands/BELDEN/intelligence', {
      headers: { Accept: 'application/json' },
      signal,
    })
  })

  it('explains the errors: 404, 403 and the server message', async () => {
    authenticatedFetch.mockImplementationOnce(async () => json(null, 404))
    await expect(loadBrandIntelligence('X', null)).rejects.toMatchObject({ status: 404, message: 'Marca no encontrada' })

    authenticatedFetch.mockImplementationOnce(async () => json({ error: 'Marca fuera del alcance del usuario' }, 403))
    await expect(loadBrandIntelligence('X', null)).rejects.toMatchObject({ status: 403, message: 'Marca fuera del alcance del usuario' })

    authenticatedFetch.mockImplementationOnce(async () => json(null, 500))
    const error = await loadBrandIntelligence('X', null).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(InsightsApiError)
    expect((error as InsightsApiError).message).toBe('La consulta respondió 500')
  })
})

describe('MB-003 "Crear acción"', () => {
  it('POST /api/actions with the fields of the plan (origin rule, brand entity, evidence)', async () => {
    authenticatedFetch.mockImplementationOnce(async () => json({ ok: true, created: true, actionId: 17 }, 201))

    const result = await createRuleAction(BODY)

    expect(result).toEqual({ kind: 'created', actionId: '17' })
    expect(authenticatedFetch).toHaveBeenCalledWith('/api/actions', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(BODY),
    })
    // The owner is the PM of the brand (the server decides): it is not sent.
    expect(JSON.parse(String(authenticatedFetch.mock.calls[0]?.[1]?.body))).not.toHaveProperty('ownerUserId')
  })

  it('an open action of the same rule already exists (200, created false): it does not duplicate', async () => {
    authenticatedFetch.mockImplementationOnce(async () => json({ ok: true, created: false, actionId: 9 }, 200))

    expect(await createRuleAction(BODY)).toEqual({ kind: 'exists', actionId: '9' })
  })

  it('409 (the brand has no active PM, or several) and 403 (no write access) are errors with a clear message', async () => {
    authenticatedFetch.mockImplementationOnce(async () => json({ ok: false, error: 'La marca BELDEN no tiene un PM activo asignado' }, 409))
    await expect(createRuleAction(BODY)).rejects.toMatchObject({ status: 409, message: 'La marca BELDEN no tiene un PM activo asignado' })

    authenticatedFetch.mockImplementationOnce(async () => json({ ok: false, error: 'Write access required' }, 403))
    await expect(createRuleAction(BODY)).rejects.toMatchObject({ status: 403, message: 'Write access required' })
  })

  it('the flow turns every answer into what the screen shows', async () => {
    authenticatedFetch.mockImplementationOnce(async () => json({ ok: true, created: true, actionId: 5 }, 201))
    expect(await runCreateAction(BODY)).toEqual({ status: 'created', actionId: '5' })

    authenticatedFetch.mockImplementationOnce(async () => json({ ok: true, created: false, actionId: 5 }))
    expect(await runCreateAction(BODY)).toEqual({ status: 'exists', actionId: '5' })

    authenticatedFetch.mockImplementationOnce(async () => json({ ok: false, error: 'La marca BELDEN tiene múltiples PM activos asignados' }, 409))
    const conflict = await runCreateAction(BODY)

    expect(conflict.status).toBe('error')
    expect(conflict).toMatchObject({ message: expect.stringContaining('múltiples PM activos') })

    authenticatedFetch.mockImplementationOnce(async () => json({ ok: false, error: 'Write access required' }, 403))
    expect(await runCreateAction(BODY)).toEqual({ status: 'error', message: 'No tienes permiso para crear acciones.' })

    authenticatedFetch.mockImplementationOnce(async () => { throw new Error('Failed to fetch') })
    expect(await runCreateAction(BODY)).toEqual({ status: 'error', message: 'Failed to fetch' })
  })

  it('the injected sender is used (tests and previews)', async () => {
    const create = vi.fn(async () => ({ kind: 'created' as const, actionId: '42' }))

    expect(await runCreateAction(BODY, create)).toEqual({ status: 'created', actionId: '42' })
    expect(create).toHaveBeenCalledWith(BODY)
    expect(authenticatedFetch).not.toHaveBeenCalled()
  })
})
