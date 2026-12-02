// EX-001 / EX-001-HOTFIX2: the first view of the screens with the "Mis marcas / Todas" selector.
// One rule: "Todas" for scope 'all', "Mis marcas" for the rest; the manual choice kept in
// sessionStorage under ONE key; a stored "all" never widens the scope; a page that works the
// same without storage; and the URL (when a screen has one) over the stored choice.

import { describe, expect, it, vi } from 'vitest'

import {
  PORTFOLIO_VIEW_STORAGE_KEY,
  initialPortfolioView,
  readStoredPortfolioView,
  storePortfolioView,
} from './portfolioView'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))

  return {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { data.set(key, value) }),
  }
}

const brokenStorage = {
  getItem: () => { throw new Error('blocked') },
  setItem: () => { throw new Error('blocked') },
}

describe('EX-001 initial view by scope', () => {
  it('scope all opens on Todas; the rest on Mis marcas', () => {
    expect(initialPortfolioView(true, null)).toBe('all')
    expect(initialPortfolioView(false, null)).toBe('mine')
  })

  it('the manual choice of a user with scope all is respected', () => {
    expect(initialPortfolioView(true, 'mine')).toBe('mine')
    expect(initialPortfolioView(true, 'all')).toBe('all')
  })

  it('a stored "all" never widens the scope of a user who cannot see Todas', () => {
    expect(initialPortfolioView(false, 'all')).toBe('mine')
    expect(initialPortfolioView(false, 'mine')).toBe('mine')
    // Not even a URL can widen it.
    expect(initialPortfolioView(false, 'all', 'all')).toBe('mine')
  })

  it('the URL, when a screen has one, wins over the stored choice (and an invalid one is ignored)', () => {
    expect(initialPortfolioView(true, 'mine', 'all')).toBe('all')
    expect(initialPortfolioView(true, 'all', 'mine')).toBe('mine')
    expect(initialPortfolioView(true, 'mine', 'todas')).toBe('mine')
    expect(initialPortfolioView(true, null, 'raro')).toBe('all')
  })
})

describe('EX-001 the choice in sessionStorage', () => {
  it('uses ONE key for every screen', () => {
    expect(PORTFOLIO_VIEW_STORAGE_KEY).toBe('pm.portfolio.view')
  })

  it('stores and reads the choice', () => {
    const storage = memoryStorage()

    expect(readStoredPortfolioView(storage)).toBeNull()

    storePortfolioView('mine', storage)

    expect(storage.setItem).toHaveBeenCalledWith(PORTFOLIO_VIEW_STORAGE_KEY, 'mine')
    expect(readStoredPortfolioView(storage)).toBe('mine')

    storePortfolioView('all', storage)

    expect(readStoredPortfolioView(storage)).toBe('all')
  })

  it('ignores a value that is not a view', () => {
    expect(readStoredPortfolioView(memoryStorage({ [PORTFOLIO_VIEW_STORAGE_KEY]: 'todas' }))).toBeNull()
    expect(readStoredPortfolioView(memoryStorage({ [PORTFOLIO_VIEW_STORAGE_KEY]: '' }))).toBeNull()
  })

  it('works the same without storage: none, blocked or throwing', () => {
    expect(readStoredPortfolioView(null)).toBeNull()
    expect(() => storePortfolioView('mine', null)).not.toThrow()
    expect(readStoredPortfolioView(brokenStorage)).toBeNull()
    expect(() => storePortfolioView('all', brokenStorage)).not.toThrow()
    // Without storage every screen opens on the default of the user.
    expect(initialPortfolioView(true, readStoredPortfolioView(brokenStorage))).toBe('all')
    expect(initialPortfolioView(false, readStoredPortfolioView(brokenStorage))).toBe('mine')
  })

  it('without a window (server render) it does not fail', () => {
    expect(readStoredPortfolioView()).toBeNull()
    expect(() => storePortfolioView('mine')).not.toThrow()
    expect(initialPortfolioView(true)).toBe('all')
  })
})
