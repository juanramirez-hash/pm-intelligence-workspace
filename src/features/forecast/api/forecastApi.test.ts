// MB-002: the Pronóstico client reads only /api/forecast and
// /api/brands/:brand/forecast, through authenticatedFetch. Never /api/data/*.

import { beforeEach, describe, expect, it, vi } from 'vitest'

const authenticatedFetch = vi.hoisted(() => vi.fn())

vi.mock('../../../shared/http/authenticatedFetch', () => ({
  authenticatedFetch,
}))

import {
  ForecastApiError,
  forecastPath,
  loadBrandForecast,
  loadForecast,
} from './forecastApi'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const calledUrls = () => authenticatedFetch.mock.calls.map(([url]) => String(url))

beforeEach(() => {
  authenticatedFetch.mockReset()
  authenticatedFetch.mockImplementation(async () => json({ ok: true }))
})

describe('MB-002 forecast API client', () => {
  it('builds the query string without empty values', () => {
    expect(forecastPath('/api/forecast', { view: undefined, period: null })).toBe('/api/forecast')
    expect(forecastPath('/api/forecast', { view: 'all', period: '2026-10' })).toBe('/api/forecast?view=all&period=2026-10')
  })

  it('Mis marcas is one call to /api/forecast, with no view (the server default)', async () => {
    await loadForecast({ view: 'mine', period: null })

    expect(calledUrls()).toEqual(['/api/forecast'])
  })

  it('Todas and the period go in the query', async () => {
    await loadForecast({ view: 'all', period: '2026-10' })
    await loadForecast({ view: 'mine', period: '2026-09' })

    expect(calledUrls()).toEqual([
      '/api/forecast?view=all&period=2026-10',
      '/api/forecast?period=2026-09',
    ])
  })

  it('the brand tab is one call to /api/brands/:brand/forecast', async () => {
    await loadBrandForecast('UNV (UNIVIEW)', '2026-11')
    await loadBrandForecast('BELDEN', null)

    expect(calledUrls()).toEqual([
      '/api/brands/UNV%20(UNIVIEW)/forecast?period=2026-11',
      '/api/brands/BELDEN/forecast',
    ])
  })

  it('never reads the /api/data/* datasets', async () => {
    await loadForecast({ view: 'all', period: '2026-10' })
    await loadBrandForecast('BELDEN', '2026-10')

    expect(calledUrls().some((url) => url.startsWith('/api/data'))).toBe(false)
  })

  it('sends the signal and the JSON header', async () => {
    const signal = new AbortController().signal

    await loadForecast({ view: 'mine', period: null }, signal)

    expect(authenticatedFetch).toHaveBeenCalledWith('/api/forecast', {
      headers: { Accept: 'application/json' },
      signal,
    })
  })

  it('explains the errors: the server message, 403 and 404', async () => {
    authenticatedFetch.mockImplementationOnce(async () => json({ error: 'Vista no disponible' }, 403))
    await expect(loadForecast({ view: 'all', period: null })).rejects.toMatchObject({ status: 403, message: 'Vista no disponible' })

    authenticatedFetch.mockImplementationOnce(async () => json(null, 403))
    await expect(loadForecast({ view: 'all', period: null })).rejects.toMatchObject({ message: 'No tienes acceso a este pronóstico.' })

    authenticatedFetch.mockImplementationOnce(async () => json(null, 404))
    await expect(loadBrandForecast('X', null)).rejects.toMatchObject({ status: 404, message: 'Marca no encontrada' })

    authenticatedFetch.mockImplementationOnce(async () => json(null, 500))
    const error = await loadForecast({ view: 'mine', period: null }).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ForecastApiError)
    expect((error as ForecastApiError).message).toBe('La consulta respondió 500')
  })
})
