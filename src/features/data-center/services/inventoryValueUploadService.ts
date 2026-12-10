// IC-001A: server-only load of the inventory value photo (no IndexedDB, no Data Center store).
// start -> chunks of 500 rows -> finalize; the server computes the load summary (sum of Total Value and AGING).
import { authenticatedFetch } from '../../../shared/http/authenticatedFetch'
import type { SpreadsheetRow } from '../parsers/spreadsheetParser'
import { buildInventoryValueBusinessModel } from '../importers/inventory-value/inventoryValueBusinessModel'
import { normalizeInventoryValueRows } from '../importers/inventory-value/inventoryValueNormalizer'
import { validateInventoryValueHeaders } from '../importers/inventory-value/inventoryValueValidator'
import type {
  InventoryValueDatasetSummary,
  NormalizedInventoryValueRow,
} from '../importers/inventory-value/inventoryValueTypes'

const CHUNK_SIZE = 500
const BASE_URL = '/api/data/inventory-value'

export interface InventoryValueServerSummary {
  snapshotDate: string
  agingThreshold: string
  rowCount: number
  totalValueMxn: number
  agingRowCount: number
  agingValueMxn: number
  byClass: { commercialClass: string | null; rowCount: number; totalValueMxn: number }[]
  warnings: {
    stockWithoutValueRows: number
    valueWithoutStockRows: number
    negativeValueRows: number
  }
}

export interface InventoryValueLatestLoad {
  importId: number
  fileName: string
  completedAt: string
  snapshotDate: string
  ignoredRows: number
  summary: InventoryValueServerSummary | null
}

export interface PreparedInventoryValueFile {
  valid: boolean
  errors: string[]
  warnings: string[]
  rows: NormalizedInventoryValueRow[]
  summary: InventoryValueDatasetSummary | null
}

/** Today as a local calendar day (YYYY-MM-DD): the default of "Fecha del corte". */
export function todayIsoDate(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')

  return `${now.getFullYear()}-${month}-${day}`
}

export function prepareInventoryValueFile(rows: SpreadsheetRow[], headers: string[]): PreparedInventoryValueFile {
  const validation = validateInventoryValueHeaders(headers)

  if (!validation.valid) {
    return {
      valid: false,
      errors: validation.errors.map((error) => error.message),
      warnings: validation.warnings,
      rows: [],
      summary: null,
    }
  }

  const normalized = normalizeInventoryValueRows(rows, validation)
  const model = buildInventoryValueBusinessModel(normalized.rows, normalized.ignoredRows)
  const errors: string[] = []

  if (model.rows.length === 0) {
    errors.push('El archivo no trae artículos con Marca, Internal ID y Name.')
  }

  if (model.summary.duplicateRows > 0) {
    errors.push(
      `${model.summary.duplicateRows} filas repetidas por Internal ID o Name: el reporte debe traer un artículo por fila.`,
    )
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings: [...validation.warnings, ...model.summary.warnings],
    rows: model.rows,
    summary: model.summary,
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await authenticatedFetch(url, { credentials: 'include', ...init })
  const payload = await response.json().catch(() => null)

  if (!response.ok) {
    const message =
      payload && typeof payload === 'object' && typeof payload.error === 'string'
        ? payload.error
        : `Request failed with status ${response.status}`

    throw new Error(message)
  }

  return payload as T
}

function postJson<T>(url: string, body: unknown): Promise<T> {
  return requestJson<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function fetchLatestInventoryValueLoad(): Promise<InventoryValueLatestLoad | null> {
  const response = await requestJson<{ latest: InventoryValueLatestLoad | null }>(`${BASE_URL}/latest`)

  return response.latest
}

export async function uploadInventoryValue(input: {
  fileName: string
  snapshotDate: string
  rows: NormalizedInventoryValueRow[]
  ignoredRows: number
}): Promise<InventoryValueServerSummary> {
  const { fileName, snapshotDate, rows, ignoredRows } = input

  const started = await postJson<{ import: { id: number } }>(`${BASE_URL}/imports/start`, {
    fileName,
    sourceRowCount: rows.length,
    snapshotDate,
  })

  const importId = started.import.id
  let completed = false

  const handlePageHide = () => {
    if (!completed) {
      navigator.sendBeacon(`${BASE_URL}/imports/${importId}/cancel`)
    }
  }

  window.addEventListener('pagehide', handlePageHide)

  try {
    for (let offset = 0; offset < rows.length; offset += CHUNK_SIZE) {
      await postJson(`${BASE_URL}/imports/${importId}/chunks`, {
        chunkIndex: Math.floor(offset / CHUNK_SIZE),
        rows: rows.slice(offset, offset + CHUNK_SIZE).map((row) => ({ ...row, snapshotDate })),
      })
    }

    const finalized = await postJson<{ summary: InventoryValueServerSummary }>(
      `${BASE_URL}/imports/${importId}/finalize`,
      { ignoredRows },
    )

    completed = true

    return finalized.summary
  } catch (error) {
    try {
      await postJson(`${BASE_URL}/imports/${importId}/cancel`, { reason: 'Import cancelled after upload failure' })
    } catch {
      // Keep the original error.
    }

    throw error
  } finally {
    window.removeEventListener('pagehide', handlePageHide)
  }
}
