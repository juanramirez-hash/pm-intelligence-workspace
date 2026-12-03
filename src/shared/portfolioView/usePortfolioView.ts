// EX-001-HOTFIX2: the view of a screen with the "Mis marcas / Todas" selector. Mi día, Marcas and
// Pronóstico all use this hook, so the rule (portfolioView.ts) and the stored choice are shared.

import {
  useCallback,
  useState,
} from 'react'

import {
  initialPortfolioView,
  storePortfolioView,
  type PortfolioView,
} from './portfolioView'

/**
 * [view, changeView]: opens on the scope default or the shared choice; a change is stored for the other screens.
 * PRJ-001B: a screen that is opened from a link can pass the view of the URL (`fromUrl`): it wins over the stored
 * choice, but never widens the scope (a user without "Todas" always gets "mine").
 */
export function usePortfolioView(
  canViewAll: boolean,
  fromUrl: string | null = null,
): [PortfolioView, (next: PortfolioView) => void] {
  const [view, setView] = useState<PortfolioView>(() => initialPortfolioView(canViewAll, undefined, fromUrl))
  const changeView = useCallback((next: PortfolioView) => {
    setView(next)

    // Only a user who can choose stores a choice: a user without "Todas" never writes one.
    if (canViewAll) {
      storePortfolioView(next)
    }
  }, [canViewAll])

  return [view, changeView]
}
