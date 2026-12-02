// EX-001: the client side of the Marcas directory sorts, the single attention filter
// and the trend of the portfolio: sort options, request paths and their defaults.

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  loadBrandDirectory,
  loadBrandPortfolioSeries,
} from './api/brandsApi'

import {
  DIRECTORY_SORT_OPTIONS,
  directorySortParams,
} from './format/brandsFormat'

import { declineNote } from '../../shared/calendar/calendarText'

// EX-001-HOTFIX2: the short note of the directory while the drop cannot be judged yet.
describe('EX-001-HOTFIX2 note of the "en caída" attention', () => {
  it('says from which business day the drop is judged and which day it is today', () => {
    expect(declineNote({ minWorkingDays: 10, elapsed: 4, total: 21, evaluable: false }))
      .toBe('La caída se evalúa a partir del día hábil 10 (hoy: día 4 de 21)')
    expect(declineNote({ minWorkingDays: 10, elapsed: 1, total: 20, evaluable: false }))
      .toBe('La caída se evalúa a partir del día hábil 10 (hoy: día 1 de 20)')
  })

  it('shows nothing once the drop can be judged, or when the server did not send it', () => {
    expect(declineNote({ minWorkingDays: 10, elapsed: 10, total: 21, evaluable: true })).toBeNull()
    expect(declineNote({ minWorkingDays: 10, elapsed: 21, total: 21, evaluable: true })).toBeNull()
    expect(declineNote(undefined)).toBeNull()
  })
})

function stubFetch() {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }))

  vi.stubGlobal('fetch', fetchMock)

  return fetchMock
}

const urlsOf = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls.map((call) => String((call as unknown[])[0]))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('EX-001 directory sorts', () => {
  it('offers the four variation sorts (growth / drop, in % and in $) and maps them to the server', () => {
    expect(DIRECTORY_SORT_OPTIONS.map((option) => option.label)).toEqual([
      'Venta',
      'Mayor crecimiento (%)',
      'Mayor caída (%)',
      'Mayor crecimiento ($)',
      'Mayor caída ($)',
      'Nombre',
    ])
    expect(directorySortParams('growth-percent')).toEqual({ sort: 'variation', dir: 'desc' })
    expect(directorySortParams('drop-percent')).toEqual({ sort: 'variation', dir: 'asc' })
    expect(directorySortParams('growth-amount')).toEqual({ sort: 'variationAmount', dir: 'desc' })
    expect(directorySortParams('drop-amount')).toEqual({ sort: 'variationAmount', dir: 'asc' })
    expect(directorySortParams('revenue')).toEqual({ sort: 'revenue', dir: 'desc' })
    // Unknown id: the default sort.
    expect(directorySortParams('otro')).toEqual({ sort: 'revenue', dir: 'desc' })
  })

  it('sends attention=true and dir=asc only when they are not the default', async () => {
    const fetchMock = stubFetch()

    await loadBrandDirectory({ view: 'mine', attention: true, sort: 'variationAmount', dir: 'asc', limit: 50, offset: 0 })
    await loadBrandDirectory({ view: 'mine', attention: false, sort: 'variation', dir: 'desc', limit: 50, offset: 0 })

    expect(urlsOf(fetchMock)).toEqual([
      '/api/brands?attention=true&sort=variationAmount&dir=asc&limit=50',
      '/api/brands?sort=variation&limit=50',
    ])
    // There is no separate "En caída" filter.
    expect(urlsOf(fetchMock).join('')).not.toMatch(/decline|falling/)
  })
})

describe('EX-001 trend of the portfolio', () => {
  it('is read from /api/brand-portfolio/series, never from /api/data', async () => {
    const fetchMock = stubFetch()

    await loadBrandPortfolioSeries({ view: 'mine' })
    await loadBrandPortfolioSeries({ view: 'all', period: '2026-10' })

    expect(urlsOf(fetchMock)).toEqual([
      '/api/brand-portfolio/series',
      '/api/brand-portfolio/series?view=all&period=2026-10',
    ])
  })
})
