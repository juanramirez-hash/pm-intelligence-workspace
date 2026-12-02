// EX-001: the Panorama ejecutivo (/executive and /executive/attention/:domain) was
// retired. Its addresses go to Mi día, it is not in the menu, nothing alive
// imports its code (which stays until EX-001B), and what was rescued from it
// lives in Mi día and the Marcas directory, served by the server.

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(path, 'utf8')

function sources(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)

    if (statSync(path).isDirectory()) {
      return sources(path)
    }

    return /\.(ts|tsx)$/.test(name) ? [path] : []
  })
}

describe('EX-001 retired Panorama ejecutivo', () => {
  it('the router redirects the three addresses to Mi día and never loads the old page', () => {
    const router = read('src/app/router.tsx')

    expect(router).not.toContain('executive-workspace')
    expect(router).not.toContain('loadExecutive')
    for (const path of ["path: 'executive'", "path: 'executive/attention/:domain'", "path: 'attention/:domain'"]) {
      expect(router, path).toContain(path)
    }
    expect(router.match(/<RetiredExecutiveRedirect \/>/g)).toHaveLength(3)
  })

  it('the redirect goes to / for everybody, outside the gate and outside the workspace guard', () => {
    const redirects = read('src/app/legacyRedirects.tsx')
    const targets = read('src/app/legacyRedirectTargets.ts')
    const router = read('src/app/router.tsx')
    const legacyBlock = router.slice(router.indexOf('const legacyRedirects'), router.indexOf('export function withDataHydrationGate'))

    expect(targets).toContain("export const MY_DAY_PATH = '/'")
    expect(redirects).toContain('export function RetiredExecutiveRedirect()')
    expect(legacyBlock).toContain("path: 'executive'")
    expect(legacyBlock).toContain("path: 'executive/attention/:domain'")
    expect(legacyBlock).not.toContain('WorkspaceRouteGuard')
  })

  it('is not in the menu nor in the screen titles', () => {
    // The code without the comment lines (a comment explains the retirement).
    const navigation = read('src/layouts/navigation/navigationConfig.ts').replace(/^\s*\/\/.*$/gm, '')

    expect(navigation).not.toContain("path: '/executive'")
    expect(navigation).not.toContain('Panorama ejecutivo')
    expect(navigation).not.toContain("'/executive")
  })

  it("keeps the id 'executive' only as the marker of the reserved Proyectos entry", () => {
    const navigation = read('src/layouts/navigation/navigationConfig.ts')

    expect(navigation).toContain("const RESERVED_WORKSPACE: WorkspaceAccessId = 'executive'")
    expect(navigation).toContain('workspaceId: RESERVED_WORKSPACE')
    expect(navigation.match(/workspaceId: 'executive'/g)).toBeNull()
  })

  it('no file outside executive-workspace imports it (EX-001B can delete it)', () => {
    const importers = sources('src')
      .filter((file) => !file.replace(/\\/g, '/').includes('src/features/executive-workspace/'))
      .filter((file) => /executive-workspace/.test(read(file).replace(/^\s*(\/\/|\*|\/\*).*$/gm, '')))

    expect(importers).toEqual([])
  })
})

describe('EX-001 what was rescued is served by the server', () => {
  it('the trend of the portfolio is its own block, loaded in Mis marcas and in Todas without a click', () => {
    const panel = read('src/features/brands/components/BrandPortfolioPanel.tsx')

    expect(panel).toContain('loadBrandPortfolioSeries')
    expect(panel).toContain('portfolio-series|')
    expect(panel).toContain('<PortfolioSeries key={`series-${view}`} view={view} period={period} />')
    // Its request key does not depend on the expansion of the year over year panel.
    expect(panel.slice(panel.indexOf('function PortfolioSeries'), panel.indexOf('function PortfolioPanel'))).not.toContain('expanded')
  })

  it('the series endpoint lives in the portfolio router and reads only the aggregates', () => {
    const route = read('server/routes/brandPortfolio.js')
    const service = read('server/services/brandsService.js')
    const query = service.slice(service.indexOf('export function portfolioMonthlySeriesQuery'), service.indexOf('/** Rows in the shape of loadMonthlySeriesRows'))

    expect(route).toContain("router.get('/series'")
    expect(query).toContain('FROM brand_period_metrics')
    expect(query).not.toContain('sales_facts')
  })

  it('Mi día opens on Todas for scope all and keeps the manual choice (sessionStorage, with try/catch)', () => {
    const page = read('src/features/my-day/pages/MyDayPage.tsx')
    const view = read('src/features/my-day/format/myDayView.ts')

    expect(page).toContain('useState<MyDayView>(() => initialMyDayView(canViewAll))')
    expect(page).toContain('storeMyDayView(next)')
    expect(view).toContain('sessionStorage')
    expect(view.match(/try \{/g)?.length).toBeGreaterThanOrEqual(3)
  })

  it('the directory exposes one attention filter, the four variation sorts and the reason', () => {
    const page = read('src/features/brands/pages/BrandsDirectoryPage.tsx')

    expect(page).toContain('Requieren atención')
    expect(page).toContain('DIRECTORY_SORT_OPTIONS')
    expect(page).toContain('Motivo de atención')
    expect(page).not.toMatch(/En caída/)
  })
})
