// EX-001 / EX-001-HOTFIX2: the view of the screens that show a portfolio of brands: "Mi día",
// "Marcas" (/brands) and "Pronóstico" (/forecast). ONE rule and ONE choice for the three:
//
//   - users with scope 'all' (Gerencia) open on "Todas", everybody else on "Mis marcas";
//   - the user's own choice is kept in sessionStorage under ONE key, so a change made in one
//     screen is the first view of the other two while the session lasts (per tab);
//   - a stored "all" never widens the scope of a user who cannot see "Todas";
//   - without storage (missing, blocked, private mode) every screen works the same, with the
//     default view of the user.
//
// No screen reads the view from the URL today (the URL only carries the period and the list
// filters). If one ever does, the URL wins over the stored choice: pass it as `fromUrl`.

export type PortfolioView = 'mine' | 'all'

export const PORTFOLIO_VIEW_STORAGE_KEY = 'pm.portfolio.view'

type ViewStorage = Pick<Storage, 'getItem' | 'setItem'>

/** sessionStorage, or null when the browser does not give it (blocked, private mode). */
function browserStorage(): ViewStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

function asView(value: unknown): PortfolioView | null {
  return value === 'all' || value === 'mine' ? value : null
}

export function readStoredPortfolioView(storage: ViewStorage | null = browserStorage()): PortfolioView | null {
  try {
    return asView(storage?.getItem(PORTFOLIO_VIEW_STORAGE_KEY))
  } catch {
    return null
  }
}

export function storePortfolioView(view: PortfolioView, storage: ViewStorage | null = browserStorage()): void {
  try {
    storage?.setItem(PORTFOLIO_VIEW_STORAGE_KEY, view)
  } catch {
    // Without storage the choice only lasts while the page is open.
  }
}

/**
 * The view a screen opens on. Only a user who can see "Todas" can get it. Order: the URL
 * (when a screen has one), the stored choice, the default of the scope.
 */
export function initialPortfolioView(
  canViewAll: boolean,
  stored: PortfolioView | null = readStoredPortfolioView(),
  fromUrl: string | null = null,
): PortfolioView {
  if (!canViewAll) {
    return 'mine'
  }

  return asView(fromUrl) ?? stored ?? 'all'
}
