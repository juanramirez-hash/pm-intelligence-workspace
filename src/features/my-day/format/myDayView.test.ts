// EX-001: the first view of "Mi día": "Todas" for scope 'all', "Mis marcas" for the
// rest, the manual choice kept in sessionStorage, and a page that works the same
// without storage.

import { describe, expect, it, vi } from 'vitest'

import {
  MY_DAY_VIEW_STORAGE_KEY,
  initialMyDayView,
  readStoredMyDayView,
  storeMyDayView,
} from './myDayView'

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

describe('EX-001 initial view of Mi día', () => {
  it('scope all opens on Todas; the rest on Mis marcas', () => {
    expect(initialMyDayView(true, null)).toBe('all')
    expect(initialMyDayView(false, null)).toBe('mine')
  })

  it('the manual choice of a user with scope all is respected', () => {
    expect(initialMyDayView(true, 'mine')).toBe('mine')
    expect(initialMyDayView(true, 'all')).toBe('all')
  })

  it('a stored "all" never widens the scope of a user who cannot see Todas', () => {
    expect(initialMyDayView(false, 'all')).toBe('mine')
    expect(initialMyDayView(false, 'mine')).toBe('mine')
  })
})

describe('EX-001 the choice in sessionStorage', () => {
  it('stores and reads the choice', () => {
    const storage = memoryStorage()

    expect(readStoredMyDayView(storage)).toBeNull()

    storeMyDayView('mine', storage)

    expect(storage.setItem).toHaveBeenCalledWith(MY_DAY_VIEW_STORAGE_KEY, 'mine')
    expect(readStoredMyDayView(storage)).toBe('mine')

    storeMyDayView('all', storage)

    expect(readStoredMyDayView(storage)).toBe('all')
  })

  it('ignores a value that is not a view', () => {
    expect(readStoredMyDayView(memoryStorage({ [MY_DAY_VIEW_STORAGE_KEY]: 'todas' }))).toBeNull()
    expect(readStoredMyDayView(memoryStorage({ [MY_DAY_VIEW_STORAGE_KEY]: '' }))).toBeNull()
  })

  it('works the same without storage: none, blocked or throwing', () => {
    expect(readStoredMyDayView(null)).toBeNull()
    expect(() => storeMyDayView('mine', null)).not.toThrow()
    expect(readStoredMyDayView(brokenStorage)).toBeNull()
    expect(() => storeMyDayView('all', brokenStorage)).not.toThrow()
    // Without storage the page opens on the default of the user.
    expect(initialMyDayView(true, readStoredMyDayView(brokenStorage))).toBe('all')
    expect(initialMyDayView(false, readStoredMyDayView(brokenStorage))).toBe('mine')
  })

  it('without a window (server render) it does not fail', () => {
    expect(readStoredMyDayView()).toBeNull()
    expect(() => storeMyDayView('mine')).not.toThrow()
    expect(initialMyDayView(true)).toBe('all')
  })
})
