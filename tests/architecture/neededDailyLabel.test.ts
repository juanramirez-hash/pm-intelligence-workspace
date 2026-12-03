// MB-002-HOTFIX1: one label for the daily sales needed in every screen.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('MB-002-HOTFIX1 no screen says "Brecha diaria" any more', () => {
  it('Mi día, Pronóstico, Inteligencia and the exports use the one label', () => {
    const root = join(process.cwd(), 'src', 'features')
    const files = [
      ['my-day', 'components', 'MyDayKpis.tsx'],
      ['my-day', 'format', 'myDaySummary.ts'],
      ['forecast', 'components', 'ForecastClosePanel.tsx'],
      ['forecast', 'components', 'ForecastBrandsTable.tsx'],
      ['forecast', 'export', 'exportForecast.ts'],
      ['brand-insights', 'components', 'HealthStateBlock.tsx'],
    ]

    for (const parts of files) {
      expect(readFileSync(join(root, ...parts), 'utf8'), parts.join('/')).not.toMatch(/Brecha diaria|brecha diaria/)
    }
  })
})
