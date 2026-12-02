import {
  buildCostVisibilityCondition,
  normalizeBrandKey,
} from '../middleware/requireBrandScope.js'

/**
 * Does the cost scope show the gross profit of a row of this brand? The same rule as the SQL
 * condition (buildCostVisibilityCondition), in JavaScript, to tell the browser whether any row
 * went out with the gross profit hidden.
 */
function costVisibleForRow(
  costScope,
  brand,
) {
  if (costScope?.mode === 'all') {
    return true
  }

  return costScope?.mode === 'assigned' &&
    Array.isArray(costScope.brandKeys) &&
    costScope.brandKeys.includes(
      normalizeBrandKey(brand),
    )
}

/**
 * @param {string[]} brandIds
 */
export function normalizeAssignedBrandIds(
  brandIds,
) {
  return [
    ...new Set(
      brandIds
        .map(
          (brandId) =>
            brandId
              .toUpperCase()
              .replace(
                /[^A-Z0-9]/g,
                '',
              ),
        )
        .filter(
          (brandId) =>
            brandId.length > 0,
        ),
    ),
  ]
}

function buildBrandScopeFilter(
  access,
) {
  if (
    access?.scope !== 'assigned'
  ) {
    return {
      sql: '',
      params: undefined,
    }
  }

  const brandIds =
    normalizeAssignedBrandIds(
      access.brandIds ?? [],
    )

  return {
    sql: `
      WHERE REGEXP_REPLACE(
        UPPER(brand),
        '[^A-Z0-9]',
        '',
        'g'
      ) = ANY($1::TEXT[])
    `,
    params: [
      brandIds,
    ],
  }
}

/**
 * SEC-003D: gross profit reveals the cost. Without cost access to the brand of a row
 * (the same rule as SEC-003A: resolveCostScope + buildCostVisibilityCondition), the row
 * goes out with grossProfit null, never 0. A scope missing here denies the cost.
 *
 * @param {{ scope: 'all' | 'assigned', brandIds: string[] }} [access]
 * @param {{ mode: string, brandKeys?: string[] } | undefined} [costScope]
 */
export async function loadSalesDataset(
  pool,
  access = {
    scope: 'all',
    brandIds: [],
  },
  costScope = undefined,
) {
  const client =
    await pool.connect()

  try {
    const importResult =
      await client.query(
        `
          SELECT
            id,
            file_name,
            uploaded_at
          FROM data_imports
          WHERE
            dataset_type = 'sales'
            AND status = 'completed'
          ORDER BY
            completed_at DESC NULLS LAST,
            id DESC
          LIMIT 1
        `,
      )

    const latestImport =
      importResult.rows[0] ?? null

    if (
      latestImport === null
    ) {
      return null
    }

    const brandScopeFilter =
      buildBrandScopeFilter(
        access,
      )

    // The cost condition adds its parameter after the ones of the brand filter.
    const rowParams =
      [...(brandScopeFilter.params ?? [])]

    const costVisible =
      buildCostVisibilityCondition(
        costScope,
        'brand',
        rowParams,
      )

    // Sales accumulates history across imports.
    // The latest import supplies metadata only.
    const rowsResult =
      await client.query(
        `
          SELECT
            sale_date,
            brand,
            revenue,
            CASE WHEN ${costVisible} THEN gross_profit END AS gross_profit,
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
          FROM sales_facts
          ${brandScopeFilter.sql}
          ORDER BY
            sale_date,
            id
        `,
        rowParams.length > 0
          ? rowParams
          : undefined,
      )

    if (
      rowsResult.rowCount === 0
    ) {
      return null
    }

    const normalizedRows =
      rowsResult.rows.map(
        (row) => ({
          date:
            row.sale_date
              .toISOString()
              .slice(0, 10),

          brand:
            row.brand,

          revenue:
            Number(
              row.revenue,
            ),

          // null stays null: a hidden cost is never turned into 0 (SEC-003D).
          grossProfit:
            row.gross_profit === null
              ? null
              : Number(
                  row.gross_profit,
                ),

          customerId:
            row.customer_id,

          customerName:
            row.customer_name,

          productName:
            row.product_name,

          productCode:
            row.product_code,

          model:
            row.model,

          productStatus:
            row.product_status,

          quantity:
            Number(
              row.quantity,
            ),

          documentNumber:
            row.document_number,

          location:
            row.location,

          salesRep:
            row.sales_rep,

          currency:
            row.currency,
        }),
      )

    return {
      normalizedRows,

      // SEC-003D: true when some row went out with the gross profit hidden (null). The browser
      // hides the profit and margin of its screens instead of showing a 0.
      costHidden:
        normalizedRows.some(
          (row) =>
            !costVisibleForRow(
              costScope,
              row.brand,
            ),
        ),

      lastImportedFile:
        latestImport.file_name ??
        'PostgreSQL Sales',

      lastImportedAt:
        latestImport.uploaded_at
          ? new Date(
              latestImport.uploaded_at,
            ).toISOString()
          : new Date().toISOString(),
    }
  } finally {
    client.release()
  }
}