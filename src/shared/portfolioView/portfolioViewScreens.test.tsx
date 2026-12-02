// EX-001-HOTFIX2: Mi día, Marcas (/brands) and Pronóstico (/forecast) open on the same first
// view and share ONE choice. The three real pages are rendered (static markup, no network:
// the effects that load the data do not run) with a fake user and a fake sessionStorage.

import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ scope: 'all' as string }))

vi.mock('../../features/auth/useAuth', () => ({
  useAuth: () => ({
    user: { id: 1, role: 'admin', scope: auth.scope, brandIds: ['BELDEN'], costAccess: true },
  }),
}))

import { BrandsDirectoryPage } from '../../features/brands/pages/BrandsDirectoryPage'
import { ForecastPage } from '../../features/forecast/pages/ForecastPage'
import { MyDayPage } from '../../features/my-day/pages/MyDayPage'

import {
  PORTFOLIO_VIEW_STORAGE_KEY,
  readStoredPortfolioView,
  type PortfolioView,
} from './portfolioView'
import { usePortfolioView } from './usePortfolioView'

const render = (element: ReactElement) =>
  renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>)

const SCREENS: Array<[string, () => ReactElement]> = [
  ['Mi día', () => <MyDayPage />],
  ['Marcas', () => <BrandsDirectoryPage />],
  ['Pronóstico', () => <ForecastPage />],
]

/** aria-pressed of the "Todas" button of the Mis marcas / Todas selector; null when there is none. */
function todasPressed(html: string): boolean | null {
  const match = /aria-pressed="(true|false)"[^>]*>\s*Todas\s*</.exec(html)

  return match ? match[1] === 'true' : null
}

function installStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  const storage = {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { data.set(key, value) }),
  }

  vi.stubGlobal('window', { sessionStorage: storage })

  return storage
}

/** A screen that changes the view the way the three pages do (the hook they share). */
function changeViewLikeAScreen(canViewAll: boolean, next: PortfolioView) {
  let current: PortfolioView | null = null
  let change: ((view: PortfolioView) => void) | null = null

  function Probe() {
    const [view, changeView] = usePortfolioView(canViewAll)

    current = view
    change = changeView

    return <span>{view}</span>
  }

  render(<Probe />)
  change!(next)

  return current as PortfolioView | null
}

beforeEach(() => {
  auth.scope = 'all'
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('EX-001-HOTFIX2 first view by scope, in the three screens', () => {
  it.each(SCREENS)('%s: scope all opens on Todas', (_name, screen) => {
    installStorage()
    auth.scope = 'all'

    expect(todasPressed(render(screen()))).toBe(true)
  })

  it.each(SCREENS)('%s: the rest open on Mis marcas (no Todas selector at all)', (_name, screen) => {
    installStorage()
    auth.scope = 'assigned'

    expect(todasPressed(render(screen()))).toBeNull()
  })

  it.each(SCREENS)('%s: without storage (blocked) it opens on the default of the scope', (_name, screen) => {
    vi.stubGlobal('window', {
      get sessionStorage() {
        throw new Error('blocked')
      },
    })
    auth.scope = 'all'

    expect(todasPressed(render(screen()))).toBe(true)
  })
})

describe('EX-001-HOTFIX2 ONE choice shared by the three screens', () => {
  it.each(SCREENS)('%s: a stored "mine" (chosen in another screen) opens on Mis marcas', (_name, screen) => {
    installStorage({ [PORTFOLIO_VIEW_STORAGE_KEY]: 'mine' })
    auth.scope = 'all'

    expect(todasPressed(render(screen()))).toBe(false)
  })

  it.each(SCREENS)('%s: a stored "all" opens on Todas', (_name, screen) => {
    installStorage({ [PORTFOLIO_VIEW_STORAGE_KEY]: 'all' })
    auth.scope = 'all'

    expect(todasPressed(render(screen()))).toBe(true)
  })

  it('a change made in one screen is the first view of the other two (same key)', () => {
    const storage = installStorage()

    // The user picks "Mis marcas" in any screen (they all use the same hook)...
    changeViewLikeAScreen(true, 'mine')

    expect(storage.setItem).toHaveBeenCalledTimes(1)
    expect(storage.setItem).toHaveBeenCalledWith(PORTFOLIO_VIEW_STORAGE_KEY, 'mine')
    // ...and every screen opens on it while the session lasts.
    for (const [, screen] of SCREENS) {
      expect(todasPressed(render(screen()))).toBe(false)
    }

    // And back to Todas.
    changeViewLikeAScreen(true, 'all')

    for (const [, screen] of SCREENS) {
      expect(todasPressed(render(screen()))).toBe(true)
    }
  })
})

describe('EX-001-HOTFIX2 a stored "all" never widens the scope', () => {
  it.each(SCREENS)('%s: a stored "all" of another user of the tab opens on Mis marcas for a user without Todas', (_name, screen) => {
    installStorage({ [PORTFOLIO_VIEW_STORAGE_KEY]: 'all' })
    auth.scope = 'assigned'

    expect(todasPressed(render(screen()))).toBeNull()
  })

  it('the hook gives "mine" to a user without Todas, whatever is stored', () => {
    installStorage({ [PORTFOLIO_VIEW_STORAGE_KEY]: 'all' })

    expect(changeViewLikeAScreen(false, 'all')).toBe('mine')
  })

  it('a user without Todas never writes a choice (and so cannot change what a manager of the tab opens on)', () => {
    const storage = installStorage()

    changeViewLikeAScreen(false, 'all')

    expect(storage.setItem).not.toHaveBeenCalled()
    expect(readStoredPortfolioView(storage)).toBeNull()
  })
})
