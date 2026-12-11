// IC-001B paso A: AGING targets per brand and quarter (inventory_aging_targets, migration 049).
// The brand identity is brand_key (same as everywhere); the label is only for display.

import { httpError } from './actionValidation.js'
import { normalizeBrandKey } from '../middleware/requireBrandScope.js'
import { INVENTORY_VALUE_DATASET_TYPE } from './inventoryValueRules.js'

export const AGING_TARGET_LIMITS = Object.freeze({
  maxAmount: 1e12,
  firstYear: 2020,
  lastYear: 2100,
})

const QUARTER_PATTERN = /^(\d{4})-Q([1-4])$/

/** 'YYYY-Qn' of a date (UTC). */
export function quarterOf(date) {
  return `${date.getUTCFullYear()}-Q${Math.floor(date.getUTCMonth() / 3) + 1}`
}

/** The quarter that follows 'YYYY-Qn'. */
export function nextQuarter(quarter) {
  const [, year, number] = QUARTER_PATTERN.exec(quarter) ?? []

  return Number(number) === 4 ? `${Number(year) + 1}-Q1` : `${year}-Q${Number(number) + 1}`
}

export function validateQuarter(value) {
  const match = typeof value === 'string' ? QUARTER_PATTERN.exec(value) : null

  if (!match || Number(match[1]) < AGING_TARGET_LIMITS.firstYear || Number(match[1]) > AGING_TARGET_LIMITS.lastYear) {
    throw httpError(400, 'El trimestre debe tener el formato AAAA-Tn, por ejemplo 2026-Q4')
  }

  return value
}

export function validateBrandKey(value) {
  const key = normalizeBrandKey(typeof value === 'string' ? decodeURIComponent(value) : value)

  if (key === null) {
    throw httpError(400, 'Marca inválida')
  }

  return key
}

/** Amount in MXN: a finite number >= 0 (0 is a real target; missing is not sent). */
export function validateTargetAmount(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > AGING_TARGET_LIMITS.maxAmount) {
    throw httpError(400, 'El objetivo debe ser un monto en MXN mayor o igual a 0')
  }

  return Math.round(value * 100) / 100
}

/** Brands the system knows: the sales brands and the brands of the latest inventory photo. */
export async function loadKnownBrands(pool) {
  const [sales, photo] = await Promise.all([
    pool.query(
      `SELECT brand_key, MAX(brand_label) AS brand_label
         FROM brand_period_metrics
        WHERE brand_key IS NOT NULL
        GROUP BY brand_key`,
    ),
    pool.query(
      `SELECT brand_key(brand) AS brand_key, MAX(brand) AS brand_label
         FROM inventory_value_snapshots
        WHERE import_id = (
                SELECT id FROM data_imports
                 WHERE dataset_type = $1 AND status = 'completed' AND period_end IS NOT NULL
                 ORDER BY period_end DESC, id DESC
                 LIMIT 1
              )
          AND brand IS NOT NULL
        GROUP BY brand_key(brand)`,
      [INVENTORY_VALUE_DATASET_TYPE],
    ),
  ])
  const brands = new Map()

  for (const row of sales.rows) {
    brands.set(row.brand_key, { brandKey: row.brand_key, brandLabel: row.brand_label, inSales: true, inPhoto: false })
  }

  for (const row of photo.rows) {
    const known = brands.get(row.brand_key)

    if (known) {
      known.inPhoto = true
    } else {
      brands.set(row.brand_key, { brandKey: row.brand_key, brandLabel: row.brand_label, inSales: false, inPhoto: true })
    }
  }

  return brands
}

export async function loadAgingTargets(pool, quarter, now = new Date()) {
  const [quarters, targets, brands] = await Promise.all([
    pool.query('SELECT DISTINCT quarter FROM inventory_aging_targets ORDER BY quarter'),
    pool.query(
      `SELECT quarter, brand_key, brand_label, target_mxn::TEXT AS target_mxn, updated_at
         FROM inventory_aging_targets
        WHERE quarter = $1
        ORDER BY brand_label`,
      [quarter],
    ),
    loadKnownBrands(pool),
  ])
  const current = quarterOf(now)
  const offered = new Set(quarters.rows.map((row) => row.quarter))

  for (const candidate of [current, nextQuarter(current), quarter]) {
    offered.add(candidate)
  }

  return {
    quarter,
    quarters: [...offered].sort(),
    targets: targets.rows.map((row) => ({
      quarter: row.quarter,
      brandKey: row.brand_key,
      brandLabel: row.brand_label,
      targetMxn: Number(row.target_mxn),
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
      // Whether the brand_key matches a brand of the sales and of the latest inventory photo.
      inSales: brands.get(row.brand_key)?.inSales ?? false,
      inPhoto: brands.get(row.brand_key)?.inPhoto ?? false,
    })),
    brands: [...brands.values()].sort((left, right) => left.brandLabel.localeCompare(right.brandLabel)),
  }
}

export async function saveAgingTarget(pool, { quarter, brandKey, targetMxn, userId }) {
  const existing = await pool.query(
    'SELECT brand_label FROM inventory_aging_targets WHERE brand_key = $1 ORDER BY quarter DESC LIMIT 1',
    [brandKey],
  )
  const brandLabel = existing.rows[0]?.brand_label ?? (await loadKnownBrands(pool)).get(brandKey)?.brandLabel

  if (!brandLabel) {
    throw httpError(400, 'Esa marca no existe en las ventas ni en el inventario')
  }

  const result = await pool.query(
    `INSERT INTO inventory_aging_targets
       (quarter, brand_key, brand_label, target_mxn, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $5)
     ON CONFLICT (quarter, brand_key) DO UPDATE
        SET target_mxn = EXCLUDED.target_mxn,
            updated_at = NOW(),
            updated_by = EXCLUDED.updated_by
     RETURNING quarter, brand_key, brand_label, target_mxn::TEXT AS target_mxn, (xmax = 0) AS inserted`,
    [quarter, brandKey, brandLabel, targetMxn, userId ?? null],
  )
  const [row] = result.rows

  return {
    created: Boolean(row.inserted),
    target: { quarter: row.quarter, brandKey: row.brand_key, brandLabel: row.brand_label, targetMxn: Number(row.target_mxn) },
  }
}

export async function removeAgingTarget(pool, { quarter, brandKey }) {
  const result = await pool.query(
    'DELETE FROM inventory_aging_targets WHERE quarter = $1 AND brand_key = $2 RETURNING brand_key',
    [quarter, brandKey],
  )

  if (result.rows.length === 0) {
    throw httpError(404, 'Esa marca no tiene objetivo en ese trimestre')
  }

  return { removed: result.rows[0].brand_key }
}
