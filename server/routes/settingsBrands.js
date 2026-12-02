// C-001A: the light brand list of Configuración (names and keys only). It used to come from the
// browser, after downloading every dataset (the sales included); now it is one small query on the
// brand_period_metrics materialized view (one row per brand, newest period first).
//
// brandId and brandName keep the format the screen always had (the brand as written in the sales,
// upper case with the spaces collapsed, and the visible name), so the assignments already saved
// (app_user_brand_assignments.brand_id) still match. The route is mounted behind requireAdmin and
// also applies the brand scope of the user (an administrator has all of them).

import { Router } from 'express'
import { requireBrandScope } from '../middleware/requireBrandScope.js'

const MERIVA_ALIAS = 'MERIVA TECHNOLOGY - STREAMAX'
const MERIVA_NAME = 'STREAMAX - MERIVA'

function collapse(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ')
}

/** The visible name of a brand (same rule as the browser model). */
export function settingsBrandName(label) {
  const name = collapse(label)

  return name.toLocaleUpperCase('es-MX') === MERIVA_ALIAS ? MERIVA_NAME : name
}

/** The brand id that assignments store (same rule as the browser model). */
export function settingsBrandId(label) {
  const id = collapse(label).toLocaleUpperCase('es-MX')

  return id === MERIVA_ALIAS ? MERIVA_NAME : id
}

export function settingsBrandsQuery() {
  return {
    sql: `SELECT DISTINCT ON (brand_key) brand_key, brand_label
            FROM brand_period_metrics
           ORDER BY brand_key, period_id DESC`,
    params: [],
  }
}

export async function loadSettingsBrands(pool, brandScope) {
  const { sql, params } = settingsBrandsQuery()
  const rows = (await pool.query(sql, params)).rows
  const allowed = brandScope?.mode === 'assigned'
    ? new Set(brandScope.brandKeys)
    : null

  return rows
    .filter((row) => typeof row.brand_label === 'string' && row.brand_label.trim() !== '')
    .filter((row) => allowed === null || allowed.has(row.brand_key))
    .map((row) => ({
      brandId: settingsBrandId(row.brand_label),
      brandName: settingsBrandName(row.brand_label),
    }))
    .sort((left, right) => left.brandName.localeCompare(right.brandName, 'es-MX'))
}

export function createSettingsBrandsRouter(pool) {
  const router = Router()

  router.use(requireBrandScope)

  router.get('/', async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store')

      return res.json({
        ok: true,
        brands: await loadSettingsBrands(pool, req.brandScope),
      })
    } catch (error) {
      console.error('Settings brands load failed:', error)

      return res.status(500).json({
        ok: false,
        error: 'Settings brands load failed',
      })
    }
  })

  return router
}
