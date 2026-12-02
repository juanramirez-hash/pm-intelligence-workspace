// EX-001: the first view of "Mi día". Users with scope 'all' (Gerencia) open it on
// "Todas"; everybody else on "Mis marcas". The user's own choice is kept in
// sessionStorage while they navigate (per tab); when the storage is missing or
// blocked the page works the same, with the default view.

import type {
  MyDayView,
} from '../api/myDayTypes'

export const MY_DAY_VIEW_STORAGE_KEY = 'pm.myDay.view'

type ViewStorage = Pick<Storage, 'getItem' | 'setItem'>

/** sessionStorage, or null when the browser does not give it (blocked, private mode). */
function browserStorage(): ViewStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

export function readStoredMyDayView(storage: ViewStorage | null = browserStorage()): MyDayView | null {
  try {
    const value = storage?.getItem(MY_DAY_VIEW_STORAGE_KEY)

    return value === 'all' || value === 'mine' ? value : null
  } catch {
    return null
  }
}

export function storeMyDayView(view: MyDayView, storage: ViewStorage | null = browserStorage()): void {
  try {
    storage?.setItem(MY_DAY_VIEW_STORAGE_KEY, view)
  } catch {
    // Without storage the choice only lasts while the page is open.
  }
}

/**
 * The view the page opens on. Only a user who can see "Todas" can get it: a
 * stored "all" of another user of the same tab never widens the scope.
 */
export function initialMyDayView(
  canViewAll: boolean,
  stored: MyDayView | null = readStoredMyDayView(),
): MyDayView {
  if (!canViewAll) {
    return 'mine'
  }

  return stored ?? 'all'
}
