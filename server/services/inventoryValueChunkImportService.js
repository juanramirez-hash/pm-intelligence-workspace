// IC-001A step 3: chunked import of the inventory value photo (server only, no IndexedDB).
// start -> chunks into inventory_value_staging -> finalize into inventory_value_snapshots (one photo per import, all photos kept).
// The load summary (sum of Total Value and AGING) is computed here, in SQL, and stored in data_imports.metadata.

import {
  cancelDataImport,
  completeDataImport,
  createDataImport,
} from './dataImportService.js'
import {
  INVENTORY_VALUE_COMMERCIAL_CLASSES,
  INVENTORY_VALUE_DATASET_TYPE,
  INVENTORY_VALUE_IMPORT_MODE,
  MAX_ROWS_PER_CHUNK,
  agingThresholdDate,
  isIsoDate,
} from './inventoryValueRules.js'

export class InventoryValueValidationError extends Error {
  constructor(message) {
    super(message)
    this.name = 'InventoryValueValidationError'
  }
}

function fail(message) {
  throw new InventoryValueValidationError(message)
}

function text(value, label, rowNumber, { required = false } = {}) {
  if (value === null || value === undefined || value === '') {
    if (required) {
      fail(`Row ${rowNumber}: ${label} is required`)
    }

    return null
  }

  if (typeof value !== 'string') {
    fail(`Row ${rowNumber}: ${label} must be text`)
  }

  const trimmed = value.trim()

  if (trimmed === '' && required) {
    fail(`Row ${rowNumber}: ${label} is required`)
  }

  return trimmed === '' ? null : trimmed
}

function number(value, label, rowNumber) {
  if (value === null || value === undefined) {
    return null
  }

  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(`Row ${rowNumber}: ${label} must be a finite number or empty`)
  }

  return value
}

function date(value, label, rowNumber) {
  if (value === null || value === undefined) {
    return null
  }

  if (!isIsoDate(value)) {
    fail(`Row ${rowNumber}: ${label} must be an ISO date (YYYY-MM-DD) or empty`)
  }

  return value
}

export function validateInventoryValueRow(row, snapshotDate) {
  if (row === null || typeof row !== 'object') {
    fail('Every row must be an object')
  }

  const rowNumber = row.sourceRowNumber

  if (!Number.isInteger(rowNumber) || rowNumber < 1) {
    fail('sourceRowNumber must be a positive integer')
  }

  if (row.snapshotDate !== snapshotDate) {
    fail(`Row ${rowNumber}: snapshotDate does not match the cut date of the import`)
  }

  const commercialClass = text(row.commercialClass, 'commercialClass', rowNumber)

  if (commercialClass !== null && !INVENTORY_VALUE_COMMERCIAL_CLASSES.includes(commercialClass)) {
    fail(`Row ${rowNumber}: commercialClass must be A, B, C, D, E or empty`)
  }

  return {
    sourceRowNumber: rowNumber,
    itemKey: text(row.itemKey, 'itemKey', rowNumber, { required: true }),
    internalId: text(row.internalId, 'internalId', rowNumber, { required: true }),
    name: text(row.name, 'name', rowNumber, { required: true }),
    brand: text(row.brand, 'brand', rowNumber),
    model: text(row.model, 'model', rowNumber),
    commercialClass,
    onHand: number(row.onHand, 'onHand', rowNumber),
    totalValueMxn: number(row.totalValueMxn, 'totalValueMxn', rowNumber),
    averageCostUsd: number(row.averageCostUsd, 'averageCostUsd', rowNumber),
    purchaseCurrency: text(row.purchaseCurrency, 'purchaseCurrency', rowNumber),
    lastPurchaseDate: date(row.lastPurchaseDate, 'lastPurchaseDate', rowNumber),
    lastSaleDate: date(row.lastSaleDate, 'lastSaleDate', rowNumber),
  }
}

async function lockProcessingImport(client, importId) {
  const result = await client.query(
    `
      SELECT id, dataset_type, status, source_row_count, period_end::text AS snapshot_date
      FROM data_imports
      WHERE id = $1
      FOR UPDATE
    `,
    [importId],
  )

  const record = result.rows[0]

  if (!record) {
    fail('Inventory value import not found')
  }

  if (record.dataset_type !== INVENTORY_VALUE_DATASET_TYPE) {
    fail('Import does not belong to inventory value')
  }

  if (record.status !== 'processing') {
    fail('Inventory value import is not processing')
  }

  return record
}

export async function startInventoryValueChunkImport(
  pool,
  { fileName, uploadedByUserId, sourceRowCount, snapshotDate, checksumSha256 = null },
) {
  if (!isIsoDate(snapshotDate)) {
    fail('snapshotDate (Fecha del corte) must be an ISO date (YYYY-MM-DD)')
  }

  const client = await pool.connect()

  try {
    return await createDataImport(client, {
      datasetType: INVENTORY_VALUE_DATASET_TYPE,
      fileName,
      uploadedByUserId,
      importMode: INVENTORY_VALUE_IMPORT_MODE,
      periodStart: snapshotDate,
      periodEnd: snapshotDate,
      sourceRowCount,
      checksumSha256,
      metadata: { chunked: true, snapshotDate },
    })
  } finally {
    client.release()
  }
}

export async function appendInventoryValueChunk(pool, { importId, chunkIndex, rows, checksumSha256 = null }) {
  if (!Array.isArray(rows)) {
    fail('Inventory value chunk rows must be an array')
  }

  if (rows.length > MAX_ROWS_PER_CHUNK) {
    fail(`Inventory value chunk has more than ${MAX_ROWS_PER_CHUNK} rows`)
  }

  const client = await pool.connect()

  try {
    await client.query('BEGIN')

    const record = await lockProcessingImport(client, importId)

    // The 048 gives pm_intelligence only SELECT, INSERT and DELETE on inventory_value_*: no FOR UPDATE, UPDATE or DO UPDATE here.
    // The chunk row is claimed first with ON CONFLICT DO NOTHING; a concurrent twin waits on the unique key until this one ends.
    const validRows = rows.map((row) => validateInventoryValueRow(row, record.snapshot_date))

    const claimed = await client.query(
      `
        INSERT INTO inventory_value_import_chunks (import_id, chunk_index, row_count, checksum_sha256)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (import_id, chunk_index) DO NOTHING
      `,
      [importId, chunkIndex, validRows.length, checksumSha256],
    )

    if (claimed.rowCount === 0) {
      const existing = await client.query(
        `SELECT checksum_sha256 FROM inventory_value_import_chunks WHERE import_id = $1 AND chunk_index = $2`,
        [importId, chunkIndex],
      )

      await client.query('ROLLBACK')

      if ((existing.rows[0]?.checksum_sha256 ?? null) !== checksumSha256) {
        fail(`Inventory value chunk ${chunkIndex} was already received with a different checksum`)
      }

      return { duplicate: true, insertedRows: 0 }
    }

    if (validRows.length > 0) {
      await client.query(
        `
          INSERT INTO inventory_value_staging (
            import_id, source_row_number, snapshot_date, item_key, internal_id, name, brand, model,
            commercial_class, on_hand, total_value_mxn, average_cost_usd, purchase_currency,
            last_purchase_date, last_sale_date
          )
          SELECT
            $1, r."sourceRowNumber", $3::date, r."itemKey", r."internalId", r."name", r."brand", r."model",
            r."commercialClass", r."onHand", r."totalValueMxn", r."averageCostUsd", r."purchaseCurrency",
            r."lastPurchaseDate", r."lastSaleDate"
          FROM jsonb_to_recordset($2::jsonb) AS r(
            "sourceRowNumber" integer, "itemKey" text, "internalId" text, "name" text, "brand" text, "model" text,
            "commercialClass" text, "onHand" numeric, "totalValueMxn" numeric, "averageCostUsd" numeric,
            "purchaseCurrency" text, "lastPurchaseDate" date, "lastSaleDate" date
          )
        `,
        [importId, JSON.stringify(validRows), record.snapshot_date],
      )
    }

    await client.query('COMMIT')

    return { duplicate: false, insertedRows: validRows.length }
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch (rollbackError) {
      console.error('Inventory value chunk rollback failed:', rollbackError)
    }

    throw error
  } finally {
    client.release()
  }
}

export async function cancelInventoryValueChunkImport(pool, { importId, reason = 'Import cancelled by user' }) {
  const client = await pool.connect()

  try {
    await client.query('BEGIN')
    await lockProcessingImport(client, importId)

    const staging = await client.query(`DELETE FROM inventory_value_staging WHERE import_id = $1`, [importId])
    const chunks = await client.query(`DELETE FROM inventory_value_import_chunks WHERE import_id = $1`, [importId])
    const cancelled = await cancelDataImport(client, importId, reason)

    if (!cancelled) {
      fail('Inventory value import could not be cancelled')
    }

    await client.query('COMMIT')

    return { import: cancelled, deletedStagingRows: staging.rowCount ?? 0, deletedChunks: chunks.rowCount ?? 0 }
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch (rollbackError) {
      console.error('Inventory value cancel rollback failed:', rollbackError)
    }

    throw error
  } finally {
    client.release()
  }
}

/**
 * Summary of one stored photo. Total Value is MXN. AGING = last purchase on or before the threshold of the cut date
 * (or no purchase), On Hand different from 0 (null and 0 excluded), all locations, summed over Total Value.
 */
export async function summarizeInventoryValueImport(client, importId, snapshotDate) {
  const agingThreshold = agingThresholdDate(snapshotDate)

  const totals = await client.query(
    `
      SELECT
        COUNT(*)::integer AS row_count,
        COALESCE(SUM(total_value_mxn), 0)::float8 AS total_value_mxn,
        COUNT(*) FILTER (WHERE on_hand IS NOT NULL AND on_hand <> 0
          AND (last_purchase_date IS NULL OR last_purchase_date <= $2::date))::integer AS aging_rows,
        COALESCE(SUM(total_value_mxn) FILTER (WHERE on_hand IS NOT NULL AND on_hand <> 0
          AND (last_purchase_date IS NULL OR last_purchase_date <= $2::date)), 0)::float8 AS aging_value_mxn,
        COUNT(*) FILTER (WHERE on_hand IS NOT NULL AND on_hand <> 0 AND total_value_mxn IS NULL)::integer AS stock_without_value_rows,
        COUNT(*) FILTER (WHERE total_value_mxn IS NOT NULL AND total_value_mxn <> 0
          AND (on_hand IS NULL OR on_hand = 0))::integer AS value_without_stock_rows,
        COUNT(*) FILTER (WHERE total_value_mxn < 0)::integer AS negative_value_rows
      FROM inventory_value_snapshots
      WHERE import_id = $1
    `,
    [importId, agingThreshold],
  )

  const byClass = await client.query(
    `
      SELECT commercial_class, COUNT(*)::integer AS row_count, COALESCE(SUM(total_value_mxn), 0)::float8 AS total_value_mxn
      FROM inventory_value_snapshots
      WHERE import_id = $1
      GROUP BY commercial_class
      ORDER BY commercial_class NULLS LAST
    `,
    [importId],
  )

  const row = totals.rows[0]

  return {
    snapshotDate,
    agingThreshold,
    rowCount: row.row_count,
    totalValueMxn: row.total_value_mxn,
    agingRowCount: row.aging_rows,
    agingValueMxn: row.aging_value_mxn,
    byClass: byClass.rows.map((entry) => ({
      commercialClass: entry.commercial_class,
      rowCount: entry.row_count,
      totalValueMxn: entry.total_value_mxn,
    })),
    warnings: {
      stockWithoutValueRows: row.stock_without_value_rows,
      valueWithoutStockRows: row.value_without_stock_rows,
      negativeValueRows: row.negative_value_rows,
    },
  }
}

export async function finalizeInventoryValueChunkImport(pool, { importId, ignoredRows = 0 }) {
  const client = await pool.connect()

  try {
    await client.query('BEGIN')

    const record = await lockProcessingImport(client, importId)

    const staged = await client.query(
      `SELECT COUNT(*)::integer AS row_count, COUNT(DISTINCT snapshot_date)::integer AS dates FROM inventory_value_staging WHERE import_id = $1`,
      [importId],
    )

    const stagedRows = Number(staged.rows[0]?.row_count ?? 0)
    const expectedRows = Number(record.source_row_count ?? 0)

    if (stagedRows !== expectedRows) {
      fail(`Inventory value import row count mismatch: expected ${expectedRows}, received ${stagedRows}`)
    }

    if (stagedRows === 0) {
      fail('Inventory value import has no rows')
    }

    if (Number(staged.rows[0].dates) !== 1) {
      fail('Inventory value import must have a single cut date')
    }

    const inserted = await client.query(
      `
        INSERT INTO inventory_value_snapshots (
          import_id, snapshot_date, item_key, internal_id, name, brand, model, commercial_class,
          on_hand, total_value_mxn, average_cost_usd, purchase_currency, last_purchase_date, last_sale_date
        )
        SELECT
          import_id, snapshot_date, item_key, internal_id, name, brand, model, commercial_class,
          on_hand, total_value_mxn, average_cost_usd, purchase_currency, last_purchase_date, last_sale_date
        FROM inventory_value_staging
        WHERE import_id = $1
        ORDER BY source_row_number
      `,
      [importId],
    )

    const summary = await summarizeInventoryValueImport(client, importId, record.snapshot_date)

    const completed = await completeDataImport(client, importId, {
      processedRows: stagedRows,
      insertedRows: inserted.rowCount ?? 0,
      ignoredRows,
    })

    await client.query(
      `UPDATE data_imports SET metadata = metadata || $2::jsonb WHERE id = $1`,
      [importId, JSON.stringify({ summary })],
    )

    await client.query(`DELETE FROM inventory_value_staging WHERE import_id = $1`, [importId])
    await client.query(`DELETE FROM inventory_value_import_chunks WHERE import_id = $1`, [importId])

    await client.query('COMMIT')

    return { import: completed, summary }
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch (rollbackError) {
      console.error('Inventory value finalize rollback failed:', rollbackError)
    }

    throw error
  } finally {
    client.release()
  }
}

/** Summary of the last completed load, or null when nothing was loaded yet. */
export async function loadLatestInventoryValueImport(pool) {
  const result = await pool.query(
    `
      SELECT id, file_name, completed_at, period_end::text AS snapshot_date, ignored_rows, metadata -> 'summary' AS summary
      FROM data_imports
      WHERE dataset_type = $1 AND status = 'completed'
      ORDER BY completed_at DESC, id DESC
      LIMIT 1
    `,
    [INVENTORY_VALUE_DATASET_TYPE],
  )

  const row = result.rows[0]

  if (!row) {
    return null
  }

  return {
    importId: Number(row.id),
    fileName: row.file_name,
    completedAt: row.completed_at,
    snapshotDate: row.snapshot_date,
    ignoredRows: row.ignored_rows,
    summary: row.summary ?? null,
  }
}
