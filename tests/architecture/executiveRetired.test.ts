// EX-001 / EX-001B: the Panorama ejecutivo (/executive and /executive/attention/:domain) was
// retired. Its addresses go to Mi día, it is not in the menu, its code (and the two engines
// only it used) was deleted in EX-001B, and what was rescued from it lives in Mi día and the
// Marcas directory, served by the server.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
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

  it('EX-001B: the Panorama folder and the two engines that only it used no longer exist, and nothing refers to them', () => {
    for (const path of [
      'src/features/executive-workspace',
      'src/core/business/executiveBrief',
      'src/core/business/opportunityRadar',
      'src/features/workspaces/shared/brand',
    ]) {
      expect(existsSync(path), path).toBe(false)
    }

    // The code of src (comments aside) never mentions them again, and the workspace context
    // no longer builds the brief nor the radar.
    const mentions = sources('src')
      .filter((file) => /executive-workspace|executiveBrief|opportunityRadar|ExecutiveBriefEngine|OpportunityEngine/
        .test(read(file).replace(/^\s*(\/\/|\*|\/\*).*$/gm, '')))

    expect(mentions).toEqual([])
  })

  it('what stays alive is still there: the brand model of Configuración, the widgets of Clientes, Productos and Pricing Lab, and the date rules', () => {
    for (const path of [
      'src/core/analytics/brands/brandIntelligence.ts',
      'src/core/analytics/shared/dateAnalytics.ts',
      'src/atlas/widgets/executive',
      'src/features/workspaces/shared/engine/buildWorkspaceContext.ts',
    ]) {
      expect(existsSync(path), path).toBe(true)
    }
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

  it('Mi día opens on Todas for scope all and keeps the manual choice (sessionStorage, with try/catch), shared with Marcas and Pronóstico (HOTFIX2)', () => {
    const page = read('src/features/my-day/pages/MyDayPage.tsx')
    const view = read('src/shared/portfolioView/portfolioView.ts')

    expect(page).toContain('usePortfolioView(canViewAll)')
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
