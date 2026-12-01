// MB-003: the tab Inteligencia reads only /api/brands/:brand/intelligence (and
// writes /api/actions with "Crear acción"). It never touches the /api/data/*
// datasets, the data store or the old browser calculation; the old code was
// deleted in MB-003C.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

const ROOT = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

function sources(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)

    if (statSync(path).isDirectory()) {
      return sources(path)
    }

    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [path] : []
  })
}

// The code without the comment lines (the headers explain what is NOT used).
const read = (path: string) =>
  readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('//') && !line.trimStart().startsWith('*') && !line.trimStart().startsWith('/*'))
    .join('\n')

const files = sources(join(ROOT, 'src/features/brand-insights'))

describe('MB-003 Inteligencia wiring', () => {
  it('the feature has its api, format, components, flow and page', () => {
    expect(files.length).toBeGreaterThanOrEqual(9)
  })

  it('never calls /api/data/*; it reads the intelligence and writes only /api/actions', () => {
    for (const file of files) {
      expect(read(file), file).not.toContain('/api/data')
    }

    const api = read(join(ROOT, 'src/features/brand-insights/api/insightsApi.ts'))
    const paths = [...api.matchAll(/['`](\/api\/[^'`?$]*)/g)].map((match) => match[1])

    expect([...new Set(paths)].sort()).toEqual(['/api/actions', '/api/brands/'])
  })

  it('does not use the data store, the business model or the old browser calculation', () => {
    const forbidden = [
      'dataCenterStore',
      'hydratePersistedData',
      'useWorkspaceContext',
      'buildWorkspaceContext',
      'brand-intelligence/',
      'core/decision',
      'BrandDecisionEngine',
      'buildBrandWorkspaceViewModel',
      'apiDataRepository',
    ]

    for (const file of files) {
      const source = read(file)

      for (const word of forbidden) {
        expect(source, `${file} ${word}`).not.toContain(word)
      }
    }
  })

  it('no screen text uses the old English words or the delivery label', () => {
    for (const file of files) {
      const strings = [...read(file).matchAll(/'([^'\n]{4,})'|>([^<>{}\n]{4,})</g)]
        .map((match) => match[1] ?? match[2] ?? '')
        .filter((value) => /\s/.test(value) && !/^[./@\w-]+$/.test(value) && !value.includes('import'))

      for (const value of strings) {
        expect(value, `${file}: ${value}`).not.toMatch(/Executive Score|Health Score|AI Commercial|Executive Brief|Why\b|Recommended|Commercial Priority|MB-003/)
      }
    }
  })

  it('the route is a tab of the brand layout served by the new page; the old route is gone', () => {
    const router = read(join(ROOT, 'src/app/router.tsx'))

    expect(router).toContain('module.BrandIntelligencePage')
    expect(router).toContain("path: 'inteligencia'")
    expect(router).not.toContain("'brands/:brandId/inteligencia'")
    expect(router).not.toContain('BrandIntelligenceRoute')
    expect(read(join(ROOT, 'src/features/brands/pages/BrandPages.tsx'))).toContain('BrandIntelligenceTab')
  })

  it('the tab links open the list tabs with the filter (?filter=)', () => {
    const tabs = read(join(ROOT, 'src/features/brands/components/BrandListTabs.tsx'))

    expect(tabs).toContain("readFilterParam(searchParams.get('filter'), CUSTOMER_FILTER_IDS, 'activos')")
    expect(tabs).toContain("readFilterParam(searchParams.get('filter'), PRODUCT_FILTER_IDS, 'vendidos')")
  })

  it('the old Inteligencia code no longer exists (MB-003C) and nothing alive refers to it', () => {
    for (const path of [
      'src/features/brand-intelligence',
      'src/features/brands/pages/BrandIntelligenceRoute.tsx',
      'src/core/decision/brands',
      'src/core/business/health',
      'src/core/business/narrative',
      'src/core/business/snapshots',
      'src/core/business/attainment',
      'src/core/business/cube',
      'src/core/business/testing/createMinimalBusinessModel.ts',
    ]) {
      expect(existsSync(join(ROOT, path)), path).toBe(false)
    }

    const live = [join(ROOT, 'src/app/router.tsx'), join(ROOT, 'src/features/brands/pages/BrandPages.tsx'), ...files]

    for (const file of live) {
      expect(read(file), file).not.toMatch(/features\/brand-intelligence|BrandIntelligenceRoute|core\/decision\/brands/)
    }
  })

  it('Configuración has the section Cuentas excluidas, which talks only to its endpoint', () => {
    const settings = read(join(ROOT, 'src/features/settings/SettingsPage.tsx'))
    const repository = read(join(ROOT, 'src/features/settings/excludedAccountsRepository.ts'))

    expect(settings).toContain("id: 'excluded'")
    expect(settings).toContain("label: 'Cuentas excluidas'")
    expect(settings).toContain('<ExcludedAccountsSettings />')
    expect(repository).toContain("'/api/settings/excluded-accounts'")
    expect(repository).not.toContain('/api/data')
  })
})
