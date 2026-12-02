// MB-004: "Clientes que impulsan la venta" rendered with sample data (static
// markup, no network): the block of Inteligencia, its place among the blocks,
// the filter "Impulsan" of Clientes and the Excel sheets. The data follow the
// SenseFace case of ZKTECO (november 2026).

import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import type {
  BrandIntelligenceResponse,
  DriverCustomer,
  DriverProduct,
  DriversBlockData,
  InsightSignal,
} from '../api/insightsTypes'

import type {
  BrandCustomerRow,
} from '../../brands/api/brandsTypes'

import { DriversBlock } from './DriversBlock'
import { IntelligenceContent } from '../pages/BrandIntelligenceTab'
import { DriverCustomerRowsTable } from '../../brands/components/BrandListTabs'
import { CUSTOMER_FILTER_IDS, brandReasonMessage, readFilterParam } from '../../brands/format/brandsFormat'
import { customerLink, driverProductsText, lastPreviousText, newOrRecoveredText, projectsText } from '../format/driversFormat'
import {
  DRIVER_CUSTOMER_COLUMNS,
  buildDriverSheets,
  driverExportFileName,
  loadAllDriverCustomers,
} from '../../brands/export/exportDriverCustomers'

const render = (element: ReactElement) =>
  renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>)

const text = (html: string) =>
  html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ')

const linkTo = (link: InsightSignal['link']) =>
  `/brands/ZKTECO/${link.tab}${link.filter ? `?filter=${link.filter}` : ''}`

const customer = (extra: Partial<DriverCustomer>): DriverCustomer => ({
  customerId: 'C1',
  customerName: 'Cliente',
  growth: 1000,
  revenue: 1000,
  previousRevenue: 0,
  documents: 1,
  projects: [],
  activeMonths: 0,
  lastPreviousSale: null,
  firstSale: '2018-01-01',
  profile: 'recurrent',
  profileLabel: 'Recurrente',
  saleType: 'single',
  saleTypeLabel: 'Una sola factura',
  action: 'care',
  actionLabel: 'Cuidar',
  reason: 'Compró en 6 de los 6 meses previos.',
  products: [],
  ...extra,
})

const product = (extra: Partial<DriverProduct>): DriverProduct => ({
  itemKey: 'CC023ZKT40',
  itemCode: 'CC023ZKT40',
  model: 'SENSEFACE 2A',
  revenue: 1_285_641,
  previousRevenue: 0,
  growth: 1_285_641,
  growthPercentage: null,
  customersUp: 34,
  profiles: { new: 6, recovered: 12, recurrent: 11, occasional: 5, unknown: 0 },
  projectCustomers: 0,
  topCustomerShare: 0.27,
  reading: 'trend',
  readingLabel: 'Tendencia',
  topCustomers: [{ customerId: 'CYBER', customerName: 'CYBERPUERTA', growth: 347_390, share: 0.27, profile: 'recurrent', action: 'care' }],
  ...extra,
})

const DRIVERS: DriversBlockData = {
  version: 'impulsores-v1',
  evaluable: true,
  customers: {
    count: 48,
    amount: 1_484_070,
    belowMinimum: 2,
    byAction: {
      follow_up: { count: 30, amount: 834_000 },
      care: { count: 11, amount: 795_000 },
      one_off: { count: 7, amount: 65_000 },
    },
    rows: [
      customer({
        customerId: 'CYBER', customerName: 'CYBERPUERTA', growth: 524_635, documents: 47,
        products: [{ itemKey: 'CC023ZKT40', itemCode: 'CC023ZKT40', model: 'SENSEFACE 2A', revenue: 347_390, previousRevenue: 0, growth: 347_390 }],
      }),
      customer({
        customerId: 'TVC', customerName: 'TVCENLINEA', growth: 275_930, profile: 'recovered', profileLabel: 'Recuperado',
        reason: 'Sin compra de la marca desde 2022-04-01.', action: 'follow_up', actionLabel: 'Dar seguimiento',
      }),
      customer({
        customerId: 'YE', customerName: 'YE TECHNOLOGIES', growth: 141_086, documents: 20, saleType: 'project',
        saleTypeLabel: 'Proyecto', projects: ['PROY3733'],
      }),
    ],
  },
  products: {
    count: 3,
    rows: [
      product({}),
      product({
        itemKey: 'CC023ZKT41', itemCode: 'CC023ZKT41', model: 'SENSEFACE 7A', growth: 50_659, growthPercentage: 0.38,
        customersUp: 5, topCustomerShare: 0.74, reading: 'single_customer', readingLabel: 'Pico de un cliente',
        profiles: { new: 0, recovered: 2, recurrent: 1, occasional: 2, unknown: 0 },
      }),
    ],
  },
}

describe('MB-004 block "Clientes que impulsan la venta"', () => {
  const html = render(<DriversBlock drivers={DRIVERS} brandKey="ZKTECO" linkTo={linkTo} download={async () => ({ fileName: 'x.xlsx', rows: 48 })} />)
  const content = text(html)

  it('the title, the total that grew and the split by action', () => {
    expect(content).toContain('Clientes que impulsan la venta')
    expect(content).toContain('48 clientes suben')
    expect(html.match(/data-driver-summary-action=/g)).toHaveLength(3)
    expect(content).toContain('Dar seguimiento 30 clientes')
    expect(content).toContain('Cuidar 11 clientes')
    expect(content).toContain('Venta puntual 7 clientes')
    expect(content).toContain('Convertirlo en recurrente')
  })

  it('each customer: link to its page, growth, profile with its reason, kind of sale with projects, products and action', () => {
    expect(html.match(/data-driver-customer=/g)).toHaveLength(3)
    expect(html).toContain('href="/customers/TVC?brand=ZKTECO"')
    expect(content).toContain('Recuperado Sin compra de la marca desde 2022-04-01.')
    expect(content).toContain('47 facturas')
    expect(content).toContain('Proyecto 20 facturas · PROY3733')
    expect(content).toContain('CC023ZKT40 · SENSEFACE 2A')
    expect(html).toContain('data-driver-action="follow_up"')
    expect(html).toContain('data-driver-action="care"')
  })

  it('the long columns wrap (no whitespace-nowrap) and the products go one per line', () => {
    const products = html.split('data-driver-products="true"')

    expect(products.length).toBeGreaterThan(1)
    expect(html).toMatch(/class="whitespace-normal [^"]*min-w-\[280px\]/)
    expect(html).not.toMatch(/class="whitespace-nowrap [^"]*min-w-\[280px\]/)
  })

  it('the rest of the list is the filter "Impulsan" of Clientes, and the Excel button is there', () => {
    expect(content).toContain('y 45 más.')
    expect(html).toContain('href="/brands/ZKTECO/clientes?filter=impulsan"')
    expect(html).toContain('data-driver-download="true"')
    expect(content).toContain('Descargar Excel')
  })

  it('each product: growth, customers that raise it, new/recovered, share of the first and its reading', () => {
    expect(html.match(/data-driver-product=/g)).toHaveLength(2)
    expect(content).toContain('Productos que más crecen (2 de 3)')
    expect(html).toContain('data-driver-reading="trend"')
    expect(html).toContain('data-driver-reading="single_customer"')
    expect(content).toContain('Pico de un cliente')
    expect(content).toContain('74.0 %')
    expect(content).toContain('CYBERPUERTA 27.0 %')
  })

  it('without a comparable base the percentage is "—", never infinite or 0', () => {
    const row = html.split('data-driver-product="CC023ZKT40"')[1]!.split('</tr>')[0]!

    expect(text(row)).toContain('—')
    expect(text(row)).not.toContain('Infinity')
  })

  it('an open month before business day 10 shows only the message', () => {
    const waiting = text(render(<DriversBlock drivers={{ version: 'impulsores-v1', evaluable: false, customers: null, products: null }} brandKey="ZKTECO" linkTo={linkTo} />))

    expect(waiting).toContain('se evalúan a partir del día hábil 10')
    expect(waiting).not.toContain('Descargar Excel')
  })

  it('without customers that grew: an empty message and no button', () => {
    const empty = render(<DriversBlock
      drivers={{ ...DRIVERS, customers: { ...DRIVERS.customers!, count: 0, amount: 0, rows: [] }, products: { count: 0, rows: [] } }}
      brandKey="ZKTECO"
      linkTo={linkTo}
      download={async () => ({ fileName: 'x', rows: 0 })}
    />)

    expect(text(empty)).toContain('Ningún cliente compró más que en el periodo comparable.')
    expect(empty).not.toContain('data-driver-download')
  })

  it('no block at all when the server sends none (a month after the data)', () => {
    expect(render(<DriversBlock drivers={null} brandKey="ZKTECO" linkTo={linkTo} />)).toBe('')
  })
})

describe('MB-004 the block among the blocks of Inteligencia', () => {
  const base: BrandIntelligenceResponse = {
    ok: true,
    brandKey: 'ZKTECO',
    brandLabel: 'ZKTECO',
    period: '2026-11',
    periods: ['2026-11'],
    dataCutoff: '2026-11-30',
    costHidden: false,
    canCreateActions: true,
    periodStatus: 'closed',
    calendarMissingYears: [],
    month: { state: 'closed', text: 'Mes cerrado al 89.0 % de la cuota.' },
    health: null,
    summary: { happens: null, matters: null, today: null },
    signals: [],
    plan: [],
    drivers: DRIVERS,
  }

  it('it goes after "Riesgos y oportunidades" and before the plan', () => {
    const html = render(<IntelligenceContent data={base} linkTo={linkTo} />)
    const signals = html.indexOf('data-my-day-block="Riesgos y oportunidades"')
    const drivers = html.indexOf('data-my-day-block="Clientes que impulsan la venta"')
    const plan = html.indexOf('data-my-day-block="Plan de acción"')

    expect(signals).toBeGreaterThan(-1)
    expect(drivers).toBeGreaterThan(signals)
    expect(plan === -1 || plan > drivers).toBe(true)
  })

  it('an older answer without drivers renders the other blocks as before', () => {
    const html = render(<IntelligenceContent data={{ ...base, drivers: undefined }} linkTo={linkTo} />)

    expect(html).not.toContain('Clientes que impulsan la venta')
    expect(html).toContain('Riesgos y oportunidades')
  })
})

const clientRow = (extra: Partial<BrandCustomerRow>): BrandCustomerRow => ({
  customerId: 'CT',
  customerName: 'CT INTERNACIONAL DEL NOROESTE',
  revenue: 127_084,
  previousRevenue: 0,
  growth: 127_084,
  documents: 2,
  lastSaleDate: null,
  activeMonths: 2,
  lastPreviousSale: '2026-09-02',
  firstSale: '2020-05-26',
  profile: 'occasional',
  profileLabel: 'Ocasional',
  saleType: 'multiple',
  saleTypeLabel: 'Varias facturas',
  action: 'follow_up',
  actionLabel: 'Dar seguimiento',
  reason: 'Compró en 2 de los 6 meses previos.',
  projects: [],
  products: [{ itemKey: 'CC023ZKT40', itemCode: 'CC023ZKT40', model: 'SENSEFACE 2A', revenue: 127_084, previousRevenue: 0, growth: 127_084 }],
  ...extra,
})

describe('MB-004 Clientes → Impulsan', () => {
  it('the filter exists and Inteligencia can open the tab on it', () => {
    expect(CUSTOMER_FILTER_IDS).toContain('impulsan')
    expect(readFilterParam('impulsan', CUSTOMER_FILTER_IDS, 'activos')).toBe('impulsan')
    expect(brandReasonMessage('before-business-day-10')).toContain('día hábil 10')
  })

  it('every customer with its profile, last previous purchase, kind of sale, products and action', () => {
    const html = render(<DriverCustomerRowsTable rows={[clientRow({}), clientRow({ customerId: 'N', customerName: 'NUEVO', lastPreviousSale: null, profileLabel: 'Nuevo' })]} brandKey="ZKTECO" />)
    const content = text(html)

    expect(html).toContain('href="/customers/CT?brand=ZKTECO"')
    expect(content).toContain('Ocasional Compró en 2 de los 6 meses previos.')
    expect(content).toContain('2 sep 2026')
    expect(content).toContain('Sin compra previa')
    expect(content).toContain('Varias facturas 2 facturas')
    expect(content).toContain('CC023ZKT40 · SENSEFACE 2A')
    expect(html).toContain('data-driver-action="follow_up"')
    expect(html).toContain('data-driver-products="true"')
    expect(html).not.toMatch(/class="whitespace-nowrap [^"]*min-w-\[280px\]/)
  })
})

describe('MB-004 texts', () => {
  it('products, projects, new / recovered, the link and the last purchase', () => {
    expect(driverProductsText([])).toBe('—')
    expect(projectsText(['PROY1', 'PROY2'])).toBe('PROY1, PROY2')
    expect(projectsText([])).toBe('—')
    expect(newOrRecoveredText({ profiles: { new: 6, recovered: 12, recurrent: 0, occasional: 0, unknown: 0 } })).toBe('6 / 12')
    expect(customerLink('012 035', 'UNV (UNIVIEW)')).toBe('/customers/012%20035?brand=UNV%20(UNIVIEW)')
    expect(lastPreviousText(null)).toBe('Sin compra previa')
  })
})

describe('MB-004 Excel of the customers that drive the sales', () => {
  it('one row per customer with every column; missing values stay empty, never 0', () => {
    const sheets = buildDriverSheets([clientRow({ projects: ['PROY3733'] }), clientRow({ customerId: 'X', revenue: undefined, products: [] })])
    const [header, first, second] = sheets.customers

    expect(header).toEqual([...DRIVER_CUSTOMER_COLUMNS])
    expect(first).toEqual([
      'CT', 'CT INTERNACIONAL DEL NOROESTE', 127_084, 127_084, 0, 'Ocasional', 'Compró en 2 de los 6 meses previos.',
      2, '2026-09-02', '2020-05-26', 'Varias facturas', 2, 'PROY3733', 'Dar seguimiento',
      'CC023ZKT40 · SENSEFACE 2A', 127_084, null, null, null, null,
    ])
    expect(second?.[3]).toBeNull()
    expect(second?.slice(-6)).toEqual([null, null, null, null, null, null])
    expect(sheets.products).toBeNull()
  })

  it('the products of the block go in a second sheet', () => {
    const sheets = buildDriverSheets([], DRIVERS.products!.rows)

    expect(sheets.products).toHaveLength(3)
    expect(sheets.products?.[1]?.slice(0, 2)).toEqual(['CC023ZKT40 · SENSEFACE 2A', 1_285_641])
    expect(sheets.products?.[1]?.at(-2)).toBe('Tendencia')
  })

  it('every page is read until the server says there are no more', async () => {
    const offsets: number[] = []
    const rows = await loadAllDriverCustomers(async (offset, limit) => {
      offsets.push(offset)
      expect(limit).toBe(500)

      return { rows: [clientRow({ customerId: String(offset) })], hasMore: offset < 1000 }
    })

    expect(offsets).toEqual([0, 500, 1000])
    expect(rows).toHaveLength(3)
  })

  it('the name of the file says the brand and the period', () => {
    expect(driverExportFileName('UNV (UNIVIEW)', '2026-11')).toBe('clientes-que-impulsan-UNV_UNIVIEW_-2026-11.xlsx')
  })
})
