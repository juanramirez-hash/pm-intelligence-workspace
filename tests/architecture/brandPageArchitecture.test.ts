// MB-001: the brand page never reads the /api/data/* datasets (3C: the old
// Inteligencia page that needed them was deleted).

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

describe('MB-001 architecture', () => {
  function sources(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = join(directory, entry.name)

      if (entry.isDirectory()) {
        return sources(path)
      }

      return /\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : []
    })
  }

  it('the brand page code never reads the datasets nor the business model', () => {
    for (const file of sources('src/features/brands')) {
      const code = readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, '')

      expect(code, file).not.toContain('/api/data')
      expect(code, file).not.toMatch(/useWorkspaceContext|dataCenterStore|apiDataRepository/)
    }
  })

  // MB-003 3C: the old Inteligencia page (browser calculation over the datasets) was
  // deleted; the tab is the server-backed page of features/brand-insights.
  it('no brand page imports the old Inteligencia code (deleted); the tab is the brand-insights page', () => {
    for (const file of sources('src/features/brands')) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/features\/brand-intelligence|BrandIntelligenceRoute/)
    }

    const router = readFileSync('src/app/router.tsx', 'utf8')

    expect(router).not.toContain('BrandIntelligenceRoute')
    expect(router).not.toContain('features/brand-intelligence')
    expect(router).toContain('module.BrandIntelligencePage')
  })
})

describe('MB-001C portfolio panel', () => {
  const page = readFileSync('src/features/brands/pages/BrandsDirectoryPage.tsx', 'utf8')

  it('the directory page shows the panel before the table, sharing the Mis marcas / Todas selector and the period', () => {
    expect(page).toContain('<BrandPortfolioPanel view={view} period={period} />')
    expect(page.indexOf('<BrandPortfolioPanel')).toBeLessThan(page.indexOf('title="Directorio de marcas"'))
  })

  it('the panel is keyed by the view and asks for its request key (Todas collapsed until the click)', () => {
    const panel = readFileSync('src/features/brands/components/BrandPortfolioPanel.tsx', 'utf8')

    expect(panel).toContain('<PortfolioPanel key={view} view={view} period={period} />')
    expect(panel).toContain('portfolioRequestKey(view, expanded, period)')
    expect(panel).toContain('collapsed={!active}')
    expect(panel).toContain('onExpand={() => setExpanded(true)}')
  })

  it('the Ventas tab and the directory use the same year comparison component (no copy)', () => {
    const sales = readFileSync('src/features/brands/components/BrandSalesTab.tsx', 'utf8')
    const panel = readFileSync('src/features/brands/components/BrandPortfolioPanel.tsx', 'utf8')

    expect(sales).toContain("from './BrandYearComparison'")
    expect(panel).toContain("from './BrandYearComparison'")
    expect(sales).not.toMatch(/function (YearComparison|SlotsTable|AnnualClose)/)
    expect(panel).not.toMatch(/function (YearComparison|SlotsTable|AnnualClose)/)
  })
})
