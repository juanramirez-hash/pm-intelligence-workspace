// C-001A: datasets are loaded on demand: only the missing ones, once per session, in flight once.

import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  loadSalesDataset: vi.fn(),
  loadTargetDataset: vi.fn(),
  loadProductMasterDataset: vi.fn(),
  loadInventoryDataset: vi.fn(),
  loadPurchaseOrderDataset: vi.fn(),
  loadPurchaseRequestDataset: vi.fn(),
  loadProjectDataset: vi.fn(),
  loadProjectBillingSummary: vi.fn(),
  loadExchangeRateDataset: vi.fn(),
  loadPricingDataset: vi.fn(),
  loadCustomerMasterDataset: vi.fn(),
}))

vi.mock('../repositories/apiDataRepository', () => ({
  apiDataRepository: api,
}))

// C-001B: the demand per item of Compras (GET /api/purchasing/item-demand).
const demandApi = vi.hoisted(() => ({
  loadPurchasingDemand: vi.fn(),
}))

vi.mock('../../purchasing-workspace/api/purchasingDemandApi', () => demandApi)

import { datasetsSettled, initialDatasetStatus } from './datasetLoaders'
import { useDataCenterStore } from './dataCenterStore'

const dataset = (rows: unknown[], extra: Record<string, unknown> = {}) => ({
  normalizedRows: rows,
  summary: { processedRows: rows.length, ignoredRows: 0, periodStart: null, periodEnd: null },
  lastImportedFile: 'archivo.xlsx',
  lastImportedAt: '2026-12-01T00:00:00Z',
  ...extra,
})

const store = () => useDataCenterStore.getState()
const requested = () =>
  [...Object.entries(api), ...Object.entries(demandApi)]
    .filter(([, fn]) => fn.mock.calls.length > 0)
    .map(([name]) => name)

beforeEach(() => {
  vi.clearAllMocks()

  useDataCenterStore.setState({
    datasetStatus: initialDatasetStatus(),
    normalizedSales: [],
    normalizedProductMaster: [],
    normalizedCustomerMaster: [],
    normalizedPricing: [],
    importStatus: 'idle',
    persistenceError: null,
  })

  api.loadSalesDataset.mockResolvedValue(dataset([{ revenue: 1 }], { costHidden: false }))
  api.loadProductMasterDataset.mockResolvedValue(dataset([{ name: 'P-1' }]))
  api.loadCustomerMasterDataset.mockResolvedValue(dataset([{ customerId: 'C-1' }]))
  api.loadInventoryDataset.mockResolvedValue(dataset([{ productName: 'P-1' }]))
  api.loadPricingDataset.mockResolvedValue(dataset([]))
  api.loadPurchaseOrderDataset.mockResolvedValue(dataset([]))
  api.loadPurchaseRequestDataset.mockResolvedValue(dataset([]))
})

describe('C-001A ensureDatasets', () => {
  it('requests only the datasets of the route, never the other ones', async () => {
    await store().ensureDatasets(['sales', 'customers', 'products'])

    expect(requested().sort()).toEqual([
      'loadCustomerMasterDataset',
      'loadProductMasterDataset',
      'loadSalesDataset',
    ])
    expect(store().normalizedSales).toHaveLength(1)
    expect(store().normalizedCustomerMaster).toHaveLength(1)
    expect(store().datasetStatus).toMatchObject({
      sales: 'loaded',
      customers: 'loaded',
      products: 'loaded',
      targets: 'idle',
      projects: 'idle',
      'project-billings': 'idle',
      'exchange-rates': 'idle',
    })
  })

  it('Clientes -> Productos does not ask for sales again (what is loaded is reused)', async () => {
    await store().ensureDatasets(['sales', 'customers', 'products'])
    api.loadSalesDataset.mockClear()
    api.loadProductMasterDataset.mockClear()

    await store().ensureDatasets(['sales', 'products'])

    expect(api.loadSalesDataset).not.toHaveBeenCalled()
    expect(api.loadProductMasterDataset).not.toHaveBeenCalled()

    // Productos -> ficha: only inventory is new.
    await store().ensureDatasets(['sales', 'products', 'customers', 'inventory'])

    expect(api.loadSalesDataset).not.toHaveBeenCalled()
    expect(api.loadInventoryDataset).toHaveBeenCalledTimes(1)
  })

  it('a request in flight is shared: two gates at once make one request', async () => {
    let finish!: (value: unknown) => void

    api.loadSalesDataset.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))

    const first = store().ensureDatasets(['sales'])
    const second = store().ensureDatasets(['sales'])

    expect(store().datasetStatus.sales).toBe('loading')

    finish(dataset([{ revenue: 1 }]))
    await Promise.all([first, second])

    expect(api.loadSalesDataset).toHaveBeenCalledTimes(1)
    expect(store().datasetStatus.sales).toBe('loaded')
  })

  it('pricing loads the product master first and is built against it', async () => {
    const order: string[] = []

    api.loadProductMasterDataset.mockImplementation(async () => {
      order.push('products')

      return dataset([{ name: 'P-1' }])
    })
    api.loadPricingDataset.mockImplementation(async () => {
      order.push('pricing')

      return dataset([])
    })

    await store().ensureDatasets(['pricing'])

    expect(order).toEqual(['products', 'pricing'])
    expect(store().datasetStatus).toMatchObject({ products: 'loaded', pricing: 'loaded' })
    expect(api.loadSalesDataset).not.toHaveBeenCalled()
  })

  it('a dataset without data is loaded (empty), not pending', async () => {
    api.loadInventoryDataset.mockResolvedValueOnce(null)

    await store().ensureDatasets(['inventory'])

    expect(store().datasetStatus.inventory).toBe('loaded')
    expect(store().normalizedInventory).toEqual([])
  })

  it('a failure leaves the dataset as error with the message, and the next visit tries again', async () => {
    api.loadSalesDataset.mockRejectedValueOnce(new Error('Sin conexión'))

    await store().ensureDatasets(['sales', 'products'])

    expect(store().datasetStatus).toMatchObject({ sales: 'error', products: 'loaded' })
    expect(store().persistenceError).toBe('Sin conexión')
    // The screen renders (it does not hang on "Cargando datos…").
    expect(datasetsSettled(store().datasetStatus, ['sales', 'products'])).toBe(true)

    await store().ensureDatasets(['sales'])

    expect(api.loadSalesDataset).toHaveBeenCalledTimes(2)
    expect(store().datasetStatus.sales).toBe('loaded')
  })

  it('the loading indicator is for the datasets of the route only', () => {
    const status = initialDatasetStatus()

    // Nothing requested yet: a route with datasets is not settled; one without them always is.
    expect(datasetsSettled(status, ['sales'])).toBe(false)
    expect(datasetsSettled(status, [])).toBe(true)

    status.sales = 'loaded'

    expect(datasetsSettled(status, ['sales'])).toBe(true)
    expect(datasetsSettled(status, ['sales', 'products'])).toBe(false)
    // pricing is not settled until the master it depends on is.
    expect(datasetsSettled({ ...status, pricing: 'loaded' }, ['pricing'])).toBe(false)
  })

  it('a reset of the data asks for everything again', async () => {
    await store().ensureDatasets(['products'])

    useDataCenterStore.setState({ datasetStatus: initialDatasetStatus() })
    await store().ensureDatasets(['products'])

    expect(api.loadProductMasterDataset).toHaveBeenCalledTimes(2)
  })
})

describe('C-001B the demand per item of Compras loads on its own, with no sales', () => {
  const demand = {
    currentPeriodId: '2026-03',
    dataCutoff: '2026-03-13',
    periodIds: ['2026-02', '2026-03'],
    windowPeriodIds: ['2026-02', '2026-03'],
    rows: [],
  }

  it('the route of Compras asks for its datasets and the demand, never for the sales', async () => {
    demandApi.loadPurchasingDemand.mockResolvedValue(demand)

    await store().ensureDatasets(['purchases', 'purchase-requests', 'inventory', 'products', 'targets', 'purchasing-demand'])

    expect(requested().sort()).toEqual([
      'loadInventoryDataset',
      'loadProductMasterDataset',
      'loadPurchaseOrderDataset',
      'loadPurchaseRequestDataset',
      'loadPurchasingDemand',
      'loadTargetDataset',
    ])
    expect(api.loadSalesDataset).not.toHaveBeenCalled()
    expect(store().purchasingDemand).toEqual(demand)
    expect(store().datasetStatus['purchasing-demand']).toBe('loaded')
    expect(store().datasetStatus.sales).toBe('idle')
  })

  it('it is reused during the session and revalidated by the browser (no cache mode is set)', async () => {
    demandApi.loadPurchasingDemand.mockResolvedValue(demand)

    await store().ensureDatasets(['purchasing-demand'])
    await store().ensureDatasets(['purchasing-demand'])

    expect(demandApi.loadPurchasingDemand).toHaveBeenCalledTimes(1)
  })

  it('a failure leaves it in error with the message, and the next visit tries again', async () => {
    demandApi.loadPurchasingDemand.mockRejectedValueOnce(new Error('Purchasing demand load failed'))
    demandApi.loadPurchasingDemand.mockResolvedValueOnce(demand)

    await store().ensureDatasets(['purchasing-demand'])

    expect(store().datasetStatus['purchasing-demand']).toBe('error')
    expect(store().persistenceError).toBe('Purchasing demand load failed')

    await store().ensureDatasets(['purchasing-demand'])

    expect(store().datasetStatus['purchasing-demand']).toBe('loaded')
  })
})
