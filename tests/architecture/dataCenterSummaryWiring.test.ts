// C-001A: the Data Center downloads no dataset to show its catalog; the exchange-rate editor
// downloads its rows only when its section is opened.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { describe, expect, it } from 'vitest'

import { ExchangeRateEditor } from '../../src/features/data-center/components/ExchangeRateEditor'

const read = (path: string) => readFileSync(join(process.cwd(), 'src', 'features', 'data-center', path), 'utf8')

describe('C-001A Data Center catalog', () => {
  it('reads GET /api/data/summary through the store, not the rows of the datasets', () => {
    const catalog = read('components/DataCatalog.tsx')
    const netsuite = read('components/NetsuiteSourcesPanel.tsx')
    const page = read('DataCenterPage.tsx')
    const api = read('api/dataSummaryApi.ts')

    expect(api).toContain("'/api/data/summary'")

    for (const [name, source] of [['DataCatalog', catalog], ['NetsuiteSourcesPanel', netsuite]] as const) {
      expect(source, name).toContain('dataSummary')
      expect(source, name).not.toMatch(/state\.(salesSummary|normalizedSales|inventorySummary|targetSummary)/)
      expect(source, name).not.toMatch(/store\.(salesSummary|inventorySummary|lastImportedAt)/)
    }

    expect(catalog).toContain('buildDatasetRegistryFromServerSummary')
    // The page reads the summary when it opens and again when an import finishes.
    expect(page).toContain('refreshDataSummary')
    expect(page).toMatch(/importStatus === 'completed'/)
    expect(page).not.toContain('ensureDatasets')
  })
})

describe('C-001A exchange-rate editor', () => {
  it('is closed at first: it shows no rows and no form, and asks for nothing', () => {
    const html = renderToStaticMarkup(createElement(ExchangeRateEditor))

    expect(html).toContain('Tipo de cambio mensual')
    expect(html).toContain('data-exchange-rate-toggle="true"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('Abrir editor')
    expect(html).not.toContain('MXN por USD')
    expect(html).not.toContain('Guardar')
  })

  it('downloads the exchange rates only when the section is opened', () => {
    const source = read('components/ExchangeRateEditor.tsx')
    const effect = /useEffect\(\(\) => \{([\s\S]*?)\}, \[open\]\)/.exec(source)?.[1] ?? ''

    expect(effect).toContain("ensureDatasets(['exchange-rates'])")
    expect(effect).toMatch(/if \(open\)/)
    // Nowhere else.
    expect(source.match(/ensureDatasets/g)).toHaveLength(1)
  })
})

describe('C-001A imports that need another dataset load it first', () => {
  const store = read('store/dataCenterStore.ts')
  const branch = (name: string) => {
    const start = store.indexOf(`case '${name}': {`)
    const end = store.indexOf("case '", start + 10)

    return store.slice(start, end)
  }

  it('a pricing import loads the product master it is reconciled against', () => {
    expect(branch('pricing')).toContain("await ensureDatasets(set, get, ['products'])")
  })

  it('a product master import loads the pricing rows it has to reconcile again', () => {
    expect(branch('products')).toContain("await ensureDatasets(set, get, ['pricing'])")
  })

  it('no other import reads a dataset of the store that the Data Center does not load', () => {
    // The only reads of the store inside executeImport are the pricing and product master ones.
    const reads = [...store.matchAll(/get\(\)\.(normalized[A-Za-z]+|[a-z]+Summary)/g)].map((match) => match[1])

    expect([...new Set(reads)].sort()).toEqual(['normalizedPricing', 'normalizedProductMaster', 'pricingSummary'])
  })
})
