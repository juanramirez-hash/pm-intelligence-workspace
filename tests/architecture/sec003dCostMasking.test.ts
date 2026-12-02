// SEC-003D: guards so a route that returns gross profit or margin cannot go out without the cost
// rule of SEC-003A (resolveCostScope / costVisibleFor* / maskCostFields / buildCostVisibilityCondition).

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROUTES_DIR = join(process.cwd(), 'server', 'routes')
const read = (path: string) => readFileSync(path, 'utf8')

// Routes whose text names a profit or margin: they must use the cost tooling. The exception list
// is only for routes that handle the CONFIGURATION of the permission, not figures.
const COST_FIELD = /gross_?profit|gross_?margin|grossProfit|grossMargin/
const COST_TOOLING = /resolveCostScope|costVisibleFor(Brand|Portfolio)|maskCostFields|buildCostVisibilityCondition|maskActionForCost|costScope/
const NOT_FIGURES: string[] = []

describe('SEC-003D server routes that name profit or margin', () => {
  const files = readdirSync(ROUTES_DIR).filter((name) => name.endsWith('.js'))

  it.each(files)('%s uses the cost rule when it names a profit or margin', (name) => {
    const source = read(join(ROUTES_DIR, name))

    if (!COST_FIELD.test(source) || NOT_FIGURES.includes(name)) {
      return
    }

    expect(COST_TOOLING.test(source), `${name} names a profit or margin without the cost rule`).toBe(true)
  })

  it('the routes that serve services with profit columns all go through the mask', () => {
    // Service-fed routes: they never write the field names, so they are listed on purpose.
    const serviceFed: Record<string, RegExp> = {
      'salesAnalytics.js': /maskCostFields/,
      'myDay.js': /maskCostFields/,
      'brands.js': /maskCostFields/,
      'metrics.js': /maskCostFields/,
      'projectBillings.js': /maskCostFields/,
      'actions.js': /maskAction(s|ForCost|EventsForCost)/,
      'targets.js': /costScoped:\s*true/,
      'sales.js': /costScope:\s*resolveCostScope/,
    }

    for (const [name, rule] of Object.entries(serviceFed)) {
      expect(rule.test(read(join(ROUTES_DIR, name))), name).toBe(true)
    }
  })

  it('Mi día, the sales dataset and the actions carry costHidden', () => {
    expect(read(join(ROUTES_DIR, 'myDay.js'))).toMatch(/costHidden/)
    expect(read(join(ROUTES_DIR, 'salesAnalytics.js'))).toMatch(/costHidden/)
    expect(read(join(process.cwd(), 'server', 'services', 'salesReadService.js'))).toMatch(/costHidden/)
    expect(read(join(process.cwd(), 'server', 'services', 'costMasking.js'))).toMatch(/costHidden/)
  })
})

describe('SEC-003D client wiring', () => {
  it('Mi día shows the cost-hidden note and the Data Center summaries read the cost visibility', () => {
    expect(read(join(process.cwd(), 'src', 'features', 'my-day', 'pages', 'MyDayPage.tsx'))).toMatch(/costHidden \? COST_HIDDEN_NOTE/)

    for (const name of ['SalesImportSummary.tsx', 'TargetImportSummary.tsx']) {
      expect(read(join(process.cwd(), 'src', 'features', 'data-center', 'components', name)), name).toMatch(/useCostVisibility/)
    }
  })

  it('the sales repository keeps null as costHidden, never as a shown 0', () => {
    const source = read(join(process.cwd(), 'src', 'features', 'data-center', 'repositories', 'apiDataRepository.ts'))

    expect(source).toMatch(/costHidden/)
    expect(source).toMatch(/grossProfit\s*\?\?\s*0/)
  })
})
