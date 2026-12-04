// C-001A: the ONE place that says which /api/data/* datasets each route downloads.
// DataHydrationGate reads it (the router builds one gate per route from it) and the tests check it
// against the real screens (tests/architecture/routeDatasets.test.tsx and
// src/app/routeDatasetsParity.test.tsx). A route with an empty list is not wrapped in a gate and
// shows no loading indicator.
//
// Dataset ids are the ones of /api/data/<id>, plus 'purchasing-demand' (C-001B): the sales demand per
// item that Compras needs, aggregated by the server (GET /api/purchasing/item-demand). It is not a
// dataset of the Data Center (no import, no catalog entry): it replaces the 207 MB of sales that
// Compras downloaded only to feed its inventory forecast.

export type HydratedDatasetId =
  | 'sales'
  | 'targets'
  | 'products'
  | 'inventory'
  | 'purchases'
  | 'purchase-requests'
  | 'projects'
  | 'project-billings'
  | 'exchange-rates'
  | 'pricing'
  | 'customers'
  | 'purchasing-demand'

/** The datasets of the Data Center catalog (the ones GET /api/data/summary counts). */
export type SummaryDatasetId = Exclude<HydratedDatasetId, 'purchasing-demand'>

export const HYDRATED_DATASET_IDS: readonly HydratedDatasetId[] = [
  'sales',
  'targets',
  'products',
  'inventory',
  'purchases',
  'purchase-requests',
  'projects',
  'project-billings',
  'exchange-rates',
  'pricing',
  'customers',
  'purchasing-demand',
]

/**
 * A dataset that cannot be built without another one. Pricing is built against the product
 * master (buildPricingBusinessModel), so asking for pricing also loads products first.
 */
export const DATASET_DEPENDENCIES: Readonly<
  Partial<Record<HydratedDatasetId, readonly HydratedDatasetId[]>>
> = {
  pricing: ['products'],
}

export interface RouteDatasets {
  /** The route path, as written in the router (no leading slash). */
  path: string
  datasets: readonly HydratedDatasetId[]
  /** Why: what the screen reads from the repository (verified, see the parity tests). */
  reason: string
}

export const ROUTE_DATASETS: readonly RouteDatasets[] = [
  {
    path: 'pricing',
    datasets: ['pricing', 'products'],
    reason: 'Laboratorio de precios: precios contra el maestro de productos.',
  },
  {
    path: 'inventory',
    datasets: ['inventory', 'products'],
    reason: 'Inventario: posiciones enriquecidas con el catálogo (estatus comercial y reemplazos).',
  },
  {
    path: 'purchasing',
    datasets: ['purchases', 'purchase-requests', 'inventory', 'products', 'targets', 'purchasing-demand'],
    reason: 'Compras: órdenes y solicitudes contra inventario y catálogo, y la demanda de venta por artículo (pronóstico de inventario), que el servidor agrega (GET /api/purchasing/item-demand: ventana de periodos, solo cantidad e ingreso) en lugar de bajar las ventas. Los objetivos NO se leen en pantalla pero sí en el motor: los días laborables de la plantilla de cuotas de la marca del producto (brand_targets.working_days) definen el ritmo del mes (50 % de la demanda esperada), y de ahí salen la cobertura y la señal de posible sobrecompra (forecastBaselineEngine.resolveTarget). El paso al calendario CAL-001 es un sprint aparte.',
  },
  // Without datasets: no gate, no loading indicator.
  { path: 'actions', datasets: [], reason: 'Lee /api/actions.' },
  {
    path: 'data-quality/products',
    datasets: [],
    reason: 'PR-001C: Calidad de producto lee GET /api/data-quality/products (el gate, la cobertura y las excepciones de la conciliación que calcula el servidor con la cascada de identidad); no baja ventas ni productos.',
  },
  {
    path: 'products',
    datasets: [],
    reason: 'PR-001B: el directorio lee GET /api/products (indicadores, Top 10, tabla y Excel del servidor); no baja ventas, productos, clientes ni inventario.',
  },
  {
    path: 'products/:itemKey',
    datasets: [],
    reason: 'PR-001B: la ficha lee GET /api/products/:itemKey (encabezado, indicadores, 24 meses, inventario por sucursal, clientes y señales); no baja ventas, productos, clientes ni inventario.',
  },
  {
    path: 'customers',
    datasets: [],
    reason: 'CU-001B: el directorio lee GET /api/customers (indicadores, Top 10 y tabla del servidor); no baja ventas, clientes ni productos.',
  },
  {
    path: 'customers/:customerId',
    datasets: [],
    reason: 'CU-001B: la ficha lee GET /api/customers/:id (encabezado, indicadores, 24 meses, mezcla por marca, productos y señales); no baja ventas, clientes ni productos.',
  },
  { path: 'settings', datasets: [], reason: 'Lee /api/settings/* (la lista de marcas sale de GET /api/settings/brands).' },
  {
    path: 'data-center',
    datasets: [],
    reason: 'El catálogo lee GET /api/data/summary; el editor de tipos de cambio carga sus filas al abrirse.',
  },
]

/** Routes that never use the datasets (they read their own /api/* endpoints). */
export const ROUTES_WITHOUT_DATASETS: readonly string[] = [
  '',
  'brands',
  'brands/:brandId',
  'forecast',
  // PRJ-001B: Análisis > Proyectos reads GET /api/projects (the server applies the brand scope).
  'projects',
]

export function datasetsForRoute(path: string): readonly HydratedDatasetId[] {
  const entry = ROUTE_DATASETS.find((item) => item.path === path)

  if (!entry) {
    throw new Error(`La ruta "${path}" no está en el registro de datasets (routeDatasets.ts).`)
  }

  return entry.datasets
}

/** The datasets plus the ones they depend on, each once, dependencies first. */
export function withDatasetDependencies(
  ids: readonly HydratedDatasetId[],
): HydratedDatasetId[] {
  const ordered: HydratedDatasetId[] = []

  const add = (id: HydratedDatasetId) => {
    if (ordered.includes(id)) {
      return
    }

    for (const dependency of DATASET_DEPENDENCIES[id] ?? []) {
      add(dependency)
    }

    ordered.push(id)
  }

  ids.forEach(add)

  return ordered
}
