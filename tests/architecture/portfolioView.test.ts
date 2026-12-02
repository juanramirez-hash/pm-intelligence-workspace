// EX-001-HOTFIX2: Mi día, Marcas and Pronóstico share ONE rule and ONE stored choice for the
// "Mis marcas / Todas" view (src/shared/portfolioView). The behaviour is tested rendering the
// three pages in src/shared/portfolioView/portfolioViewScreens.test.tsx; this guards the wiring.

import { existsSync, readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

const SCREENS = [
  'src/features/my-day/pages/MyDayPage.tsx',
  'src/features/brands/pages/BrandsDirectoryPage.tsx',
  'src/features/forecast/pages/ForecastPage.tsx',
]

const read = (path: string) => readFileSync(path, 'utf8')

describe('EX-001-HOTFIX2 one view for the three screens', () => {
  it('the three pages use the same hook and none keeps a view of its own', () => {
    for (const file of SCREENS) {
      const source = read(file)

      expect(source, file).toContain("shared/portfolioView/usePortfolioView'")
      expect(source, file).toContain('usePortfolioView(canViewAll)')
      expect(source, file).not.toMatch(/useState<(MyDayView|ForecastView|PortfolioView)>/)
      expect(source, file).not.toMatch(/sessionStorage/)
    }
  })

  it('the rule and the key live in ONE place, with try/catch around the storage', () => {
    const rule = read('src/shared/portfolioView/portfolioView.ts')

    expect(existsSync('src/features/my-day/format/myDayView.ts')).toBe(false)
    expect(rule).toContain("export const PORTFOLIO_VIEW_STORAGE_KEY = 'pm.portfolio.view'")
    expect(rule.match(/sessionStorage/g)?.length).toBeGreaterThanOrEqual(1)
    expect(rule.match(/try \{/g)?.length).toBeGreaterThanOrEqual(3)
    // The scope guard: a user without "Todas" always gets "mine".
    expect(rule).toMatch(/if \(!canViewAll\) \{\s*return 'mine'/)
    // No other file repeats the key or the storage.
    for (const file of SCREENS) {
      expect(read(file), file).not.toContain('pm.portfolio.view')
    }
  })

  it('no screen reads the view from the URL: the URL only carries the period and the list filters', () => {
    for (const file of SCREENS) {
      expect(read(file), file).not.toMatch(/useSearchParams|get\('view'\)/)
    }
  })
})
