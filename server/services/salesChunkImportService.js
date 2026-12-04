import {
  cancelDataImport,
  completeDataImport,
  createDataImport,
  failDataImport,
} from './dataImportService.js'

import { refreshProductIdentitySafely } from './productIdentityRefresh.js'

function getPeriodId(
  date,
) {
  return date.slice(0, 7)
}

export async function startSalesChunkImport(
  pool,
  {
    fileName,
    uploadedByUserId,
    sourceRowCount,
    importScope = 'partial',
    checksumSha256 = null,
  },
) {
  const client =
    await pool.connect()

  try {
    const importRecord =
      await createDataImport(
        client,
        {
          datasetType: 'sales',
          fileName,
          uploadedByUserId,
          importMode:
            importScope === 'full-periods'
              ? 'replace-periods'
              : 'append',
          sourceRowCount,
          checksumSha256,
          metadata: {
            chunked: true,
            importScope,
          },
        },
      )

    return importRecord
  } finally {
    client.release()
  }
}

export async function appendSalesChunk(
  pool,
  {
    importId,
    chunkIndex,
    rows,
    checksumSha256 = null,
    sourceRowOffset = 0,
  },
) {
  if (!Array.isArray(rows)) {
    throw new TypeError(
      'Sales chunk rows must be an array',
    )
  }

  const client =
    await pool.connect()

  try {
    await client.query('BEGIN')

    const existingChunk =
      await client.query(
        `
          SELECT
            row_count
          FROM sales_import_chunks
          WHERE
            import_id = $1
            AND chunk_index = $2
          FOR UPDATE
        `,
        [
          importId,
          chunkIndex,
        ],
      )

    if (
      existingChunk.rowCount &&
      existingChunk.rowCount > 0
    ) {
      await client.query('ROLLBACK')

      return {
        duplicate: true,
        insertedRows: 0,
      }
    }

    let insertedRows = 0

    for (
      let index = 0;
      index < rows.length;
      index += 1
    ) {
      const row = rows[index]

      await client.query(
        `
          INSERT INTO sales_import_staging (
            import_id,
            source_row_number,
            sale_date,
            period_id,
            brand,
            revenue,
            gross_profit,
            customer_id,
            customer_name,
            product_name,
            product_code,
            model,
            product_status,
            quantity,
            document_number,
            location,
            sales_rep,
            currency
          )
          VALUES (
            $1,
            $2,
            $3,
            $4,
            $5,
            $6,
            $7,
            $8,
            $9,
            $10,
            $11,
            $12,
            $13,
            $14,
            $15,
            $16,
            $17,
            $18
          )
        `,
        [
          importId,
          sourceRowOffset +
            index +
            1,
          row.date,
          getPeriodId(
            row.date,
          ),
          row.brand,
          row.revenue,
          row.grossProfit,
          row.customerId,
          row.customerName,
          row.productName ?? null,
          row.productCode ?? null,
          row.model,
          row.productStatus ?? null,
          row.quantity,
          row.documentNumber,
          row.location,
          row.salesRep,
          row.currency,
        ],
      )

      insertedRows += 1
    }

    await client.query(
      `
        INSERT INTO sales_import_chunks (
          import_id,
          chunk_index,
          row_count,
          checksum_sha256
        )
        VALUES (
          $1,
          $2,
          $3,
          $4
        )
      `,
      [
        importId,
        chunkIndex,
        insertedRows,
        checksumSha256,
      ],
    )

    await client.query('COMMIT')

    return {
      duplicate: false,
      insertedRows,
    }
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch (rollbackError) {
      console.error(
        'Sales chunk rollback failed:',
        rollbackError,
      )
    }

    throw error
  } finally {
    client.release()
  }
}

export async function cancelSalesChunkImport(
  pool,
  {
    importId,
    reason =
      'Import cancelled by user',
  },
) {
  const client =
    await pool.connect()

  try {
    await client.query('BEGIN')

    const importResult =
      await client.query(
        `
          SELECT
            id,
            dataset_type,
            status
          FROM data_imports
          WHERE id = $1
          FOR UPDATE
        `,
        [importId],
      )

    const importRecord =
      importResult.rows[0]

    if (!importRecord) {
      throw new Error(
        'Sales import not found',
      )
    }

    if (
      importRecord.dataset_type !==
      'sales'
    ) {
      throw new Error(
        'Import does not belong to sales',
      )
    }

    if (
      importRecord.status !==
      'processing'
    ) {
      throw new Error(
        'Sales import is not processing',
      )
    }

    const stagingResult =
      await client.query(
        `
          DELETE FROM sales_import_staging
          WHERE import_id = $1
        `,
        [importId],
      )

    const chunksResult =
      await client.query(
        `
          DELETE FROM sales_import_chunks
          WHERE import_id = $1
        `,
        [importId],
      )

    const cancelled =
      await cancelDataImport(
        client,
        importId,
        reason,
      )

    if (!cancelled) {
      throw new Error(
        'Sales import could not be cancelled',
      )
    }

    await client.query('COMMIT')

    return {
      import: cancelled,
      deletedStagingRows:
        stagingResult.rowCount ?? 0,
      deletedChunks:
        chunksResult.rowCount ?? 0,
    }
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch (rollbackError) {
      console.error(
        'Sales cancel rollback failed:',
        rollbackError,
      )
    }

    throw error
  } finally {
    client.release()
  }
}

export async function finalizeSalesChunkImport(
  pool,
  {
    importId,
    ignoredRows = 0,
  },
) {
  const client =
    await pool.connect()

  try {
    await client.query('BEGIN')
    // This transaction refreshes aggregates; the pool default is 2 min (SEC-004).
    await client.query("SET LOCAL statement_timeout = '15min'")

    const importResult =
      await client.query(
        `
          SELECT
            id,
            status,
            source_row_count,
            import_mode
          FROM data_imports
          WHERE id = $1
          FOR UPDATE
        `,
        [importId],
      )

    const importRecord =
      importResult.rows[0]

    if (!importRecord) {
      throw new Error(
        'Sales import not found',
      )
    }

    if (
      importRecord.status !==
      'processing'
    ) {
      throw new Error(
        'Sales import is not processing',
      )
    }

    const stagingResult =
      await client.query(
        `
          SELECT
            COUNT(*)::integer
              AS row_count,
            MIN(sale_date)
              AS period_start,
            MAX(sale_date)
              AS period_end,
            ARRAY_AGG(
              DISTINCT period_id
              ORDER BY period_id
            )
              AS period_ids
          FROM sales_import_staging
          WHERE import_id = $1
        `,
        [importId],
      )

    const staging =
      stagingResult.rows[0]

    const stagedRows =
      Number(
        staging?.row_count ??
          0,
      )

    const expectedRows =
      Number(
        importRecord
          .source_row_count ??
          0,
      )

    if (
      stagedRows !== expectedRows
    ) {
      throw new Error(
        `Sales import row count mismatch: expected ${expectedRows}, received ${stagedRows}`,
      )
    }

    const periodIds =
      Array.isArray(
        staging?.period_ids,
      )
        ? staging.period_ids
        : []

        const shouldReplacePeriods =
      importRecord.import_mode ===
      'replace-periods'

    let replacedResult = {
      rowCount: 0,
    }

    if (
      shouldReplacePeriods &&
      periodIds.length > 0
    ) {
      replacedResult =
        await client.query(
          `
            DELETE FROM sales_facts
            WHERE period_id =
              ANY($1::text[])
          `,
          [periodIds],
        )
    } else if (
      importRecord.import_mode ===
        'append' &&
      stagedRows > 0
    ) {
      replacedResult =
        await client.query(
          `
            DELETE FROM sales_facts existing
            USING sales_import_staging staging
            WHERE
              staging.import_id = $1
              AND existing.sale_date =
                staging.sale_date
              AND COALESCE(
                existing.document_number,
                ''
              ) =
                COALESCE(
                  staging.document_number,
                  ''
                )
              AND COALESCE(
                existing.customer_id,
                ''
              ) =
                COALESCE(
                  staging.customer_id,
                  ''
                )
              AND COALESCE(
                existing.product_name,
                ''
              ) =
                COALESCE(
                  staging.product_name,
                  ''
                )
              AND COALESCE(
                existing.product_code,
                ''
              ) =
                COALESCE(
                  staging.product_code,
                  ''
                )
              AND COALESCE(
                existing.model,
                ''
              ) =
                COALESCE(
                  staging.model,
                  ''
                )
          `,
          [importId],
        )
    }

    let insertedRows = 0

    if (stagedRows > 0) {
      const insertResult =
        await client.query(
          `
            INSERT INTO sales_facts (
              import_id,
              sale_date,
              period_id,
              brand,
              revenue,
              gross_profit,
              customer_id,
              customer_name,
              product_name,
              product_code,
              model,
              product_status,
              quantity,
              document_number,
              location,
              sales_rep,
              currency,
              source_row_number
            )
            SELECT
              staging.import_id,
              staging.sale_date,
              staging.period_id,
              staging.brand,
              staging.revenue,
              staging.gross_profit,
              staging.customer_id,
              staging.customer_name,
              staging.product_name,
              staging.product_code,
              staging.model,
              staging.product_status,
              staging.quantity,
              staging.document_number,
              staging.location,
              staging.sales_rep,
              staging.currency,
              staging.source_row_number
            FROM sales_import_staging staging
            WHERE
              staging.import_id = $1
              AND (
                $2::text <> 'append'
                OR NOT EXISTS (
                  SELECT 1
                  FROM sales_facts existing
                  WHERE
                    existing.sale_date =
                      staging.sale_date
                    AND COALESCE(
                      existing.document_number,
                      ''
                    ) =
                      COALESCE(
                        staging.document_number,
                        ''
                      )
                    AND COALESCE(
                      existing.customer_id,
                      ''
                    ) =
                      COALESCE(
                        staging.customer_id,
                        ''
                      )
                    AND COALESCE(
                      existing.customer_name,
                      ''
                    ) =
                      COALESCE(
                        staging.customer_name,
                        ''
                      )
                    AND COALESCE(
                      existing.product_name,
                      ''
                    ) =
                      COALESCE(
                        staging.product_name,
                        ''
                      )
                    AND COALESCE(
                      existing.product_code,
                      ''
                    ) =
                      COALESCE(
                        staging.product_code,
                        ''
                      )
                    AND COALESCE(
                      existing.model,
                      ''
                    ) =
                      COALESCE(
                        staging.model,
                        ''
                      )
                    AND COALESCE(
                      existing.product_status,
                      ''
                    ) =
                      COALESCE(
                        staging.product_status,
                        ''
                      )
                    AND existing.quantity =
                      staging.quantity
                    AND existing.revenue =
                      staging.revenue
                    AND existing.gross_profit =
                      staging.gross_profit
                    AND COALESCE(
                      existing.location,
                      ''
                    ) =
                      COALESCE(
                        staging.location,
                        ''
                      )
                    AND COALESCE(
                      existing.sales_rep,
                      ''
                    ) =
                      COALESCE(
                        staging.sales_rep,
                        ''
                      )
                    AND COALESCE(
                      existing.currency,
                      ''
                    ) =
                      COALESCE(
                        staging.currency,
                        ''
                      )
                )
              )
            ORDER BY
              staging.source_row_number
          `,
          [
            importId,
            importRecord.import_mode,
          ],
        )

      insertedRows =
        insertResult.rowCount ?? 0
    }

    await client.query(
      `
        UPDATE data_imports
        SET
          period_start = $2,
          period_end = $3,
          metadata =
            metadata ||
            jsonb_build_object(
              'periodIds',
              $4::text[]
            )
        WHERE id = $1
      `,
      [
        importId,
        staging?.period_start ??
          null,
        staging?.period_end ??
          null,
        periodIds,
      ],
    )

    const completed =
      await completeDataImport(
        client,
        importId,
        {
          processedRows:
            stagedRows,
          insertedRows,
          replacedRows:
            replacedResult
              .rowCount ?? 0,
          ignoredRows,
        },
      )

    await client.query(
      `
        DELETE FROM sales_import_staging
        WHERE import_id = $1
      `,
      [importId],
    )

    await client.query(
      `
        DELETE FROM sales_import_chunks
        WHERE import_id = $1
      `,
      [importId],
    )

    await client.query('SELECT refresh_business_aggregates(FALSE)')
    await client.query(
      'SELECT refresh_sales_fallback_owner_candidates(FALSE)',
    )
    // PR-001A-HOTFIX3 (047): the persisted identity of the products and its aggregates, in this same transaction. It never fails the
    // import (it runs in a savepoint): if it fails, Productos reads the live cascade until the next refresh.
    await refreshProductIdentitySafely(client, 'sales')
    await client.query('COMMIT')

    return {
      import: completed,
      periodIds,
      insertedRows,
      replacedRows:
        replacedResult
          .rowCount ?? 0,
    }
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch (rollbackError) {
      console.error(
        'Sales finalize rollback failed:',
        rollbackError,
      )
    }

    try {
      await failDataImport(
        client,
        importId,
        error instanceof Error
          ? error.message
          : 'Unknown sales finalize error',
      )
    } catch (auditError) {
      console.error(
        'Sales finalize audit update failed:',
        auditError,
      )
    }

    throw error
  } finally {
    client.release()
  }
}