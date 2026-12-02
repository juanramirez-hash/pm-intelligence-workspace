import {
  buildCostVisibilityCondition,
} from '../middleware/requireBrandScope.js'

/**
 * SEC-003D: the gross profit and margin targets reveal the cost structure: without cost
 * access to the brand of a row (SEC-003A rule) they go out null, never 0. The revenue target
 * and the working days stay. A missing scope denies the cost.
 *
 * @param {{ mode: string, brandKeys?: string[] } | undefined} [costScope]
 */
export async function loadTargetDataset(
  pool,
  costScope = undefined,
) {
  const client =
    await pool.connect()

  try {
    const params = []
    const costVisible =
      buildCostVisibilityCondition(
        costScope,
        'brand_id',
        params,
      )

    const rowsResult =
      await client.query(
        `
          SELECT
            brand_id,
            period_id,
            target_revenue,
            CASE WHEN ${costVisible} THEN target_gross_profit END AS target_gross_profit,
            CASE WHEN ${costVisible} THEN target_gross_margin END AS target_gross_margin,
            working_days
          FROM brand_targets
          ORDER BY
            period_id,
            brand_id,
            id
        `,
        params.length > 0
          ? params
          : undefined,
      )

    const importResult =
      await client.query(
        `
          SELECT
            file_name,
            uploaded_at,
            ignored_rows
          FROM data_imports
          WHERE
            dataset_type = 'salesTargets'
            AND status = 'completed'
          ORDER BY
            completed_at DESC NULLS LAST,
            id DESC
          LIMIT 1
        `,
      )

    if (
      rowsResult.rowCount === 0
    ) {
      return null
    }

    const latestImport =
      importResult.rows[0] ?? null

    const normalizedRows =
      rowsResult.rows.map(
        (row) => ({
          brandId:
            row.brand_id,

          periodId:
            row.period_id,

          targetRevenue:
            row.target_revenue === null
              ? null
              : Number(
                  row.target_revenue,
                ),

          targetGrossProfit:
            row.target_gross_profit === null
              ? null
              : Number(
                  row.target_gross_profit,
                ),

          targetGrossMargin:
            row.target_gross_margin === null
              ? null
              : Number(
                  row.target_gross_margin,
                ),

          workingDays:
            row.working_days === null
              ? null
              : Number(
                  row.working_days,
                ),
        }),
      )

    return {
      normalizedRows,

      ignoredRows:
        latestImport?.ignored_rows ?? 0,

      lastImportedFile:
        latestImport?.file_name ??
        'PostgreSQL Sales Targets',

      lastImportedAt:
        latestImport?.uploaded_at
          ? new Date(
              latestImport.uploaded_at,
            ).toISOString()
          : new Date().toISOString(),
    }
  } finally {
    client.release()
  }
}