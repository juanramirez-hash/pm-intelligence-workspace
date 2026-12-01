// MB-001B / MB-003 3C: the old Sales and Brand workspaces and the old client
// Inteligencia (page, hook, plans, Action Center) are gone; the Inteligencia tab is
// now src/features/brand-insights/ (see brandInsightsWiring.test.ts). /sales keeps
// redirecting to /brands.

import { existsSync, readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

const redirects = readFileSync('src/app/legacyRedirects.tsx', 'utf8')
const router = readFileSync('src/app/router.tsx', 'utf8')

describe('MB-001B removed code', () => {
  it('the old Sales and Brand workspaces and their orphans are gone', () => {
    for (const path of [
      'src/features/sales-workspace',
      'src/features/brand-workspace',
      'src/atlas/widgets/brandDirectory',
      'src/features/auth/brandIntelligenceAccess.ts',
      'src/features/auth/brandIntelligenceAccess.test.ts',
      'src/features/brand-intelligence/components/BrandCommercialComparisonPanel.tsx',
    ]) {
      expect(existsSync(path), path).toBe(false)
    }
  })

  it('/sales still redirects to /brands (bookmarks), outside the gate', () => {
    expect(redirects).toContain('export function SalesRedirect()')
    expect(router).toContain("path: 'sales'")
    expect(router).toContain('<SalesRedirect />')
    expect(router).not.toContain('sales-workspace')
  })
})
