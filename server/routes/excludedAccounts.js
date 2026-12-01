// MB-003: Configuración > Cuentas excluidas (administrators only).
//
// Accounts that are not customers to recover: the manufacturer of a brand (for
// example "BELDEN INC" for BELDEN) and the generic accounts of every brand (for
// example "001000 VENTA PUBLICO GENERAL", brand_key NULL = all the brands). They
// are left out of "por recuperar" (Mi día, Clientes, Productos and Inteligencia),
// of the "bajan" filter of Clientes, of the active customers of the health and of
// the recovery rates of Inteligencia (migrations 044 and 045).
//
//   GET    /                  the accounts, with the brands to choose from
//   GET    /customers?q=&brand=   searches a customer by id or name (sales)
//   POST   /                  adds an account { brandKey | null, customerId, note }
//   PUT    /:id               edits the note and the brand { brandKey | null, note }
//   DELETE /:id               removes it
//
// The caller mounts it behind requireAdmin.

import { Router } from 'express'

import {
  normalizeBrandKey,
} from '../middleware/requireBrandScope.js'

import {
  handleRouteError,
  httpError,
  positiveId,
} from '../services/actionValidation.js'

import {
  loadAllBrandKeys,
} from '../services/brandsService.js'

import {
  loadBrandLabels,
} from '../services/myDayService.js'

export const EXCLUDED_ACCOUNT_LIMITS = Object.freeze({
  noteMax: 200,
  searchMinimum: 2,
  searchLimit: 20,
})

const publicRow = (row, labels) => ({
  id: String(row.id),
  brandKey: row.brand_key ?? null,
  brandLabel: row.brand_key ? labels.get(row.brand_key) ?? row.brand_key : null,
  scope: row.brand_key ? 'brand' : 'all',
  customerId: row.customer_id,
  customerName: row.customer_name ?? null,
  note: row.note ?? null,
  createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at ?? null,
})

/** brandKey of a body: null (all the brands) or a normalized key; 400 otherwise. */
export function validateBrandKey(value) {
  if (value === null || value === undefined || value === '') {
    return null
  }

  if (typeof value !== 'string') {
    throw httpError(400, 'Marca inválida')
  }

  const key = normalizeBrandKey(value)

  if (!key) {
    throw httpError(400, 'Marca inválida')
  }

  return key
}

/** Note of a body: trimmed text up to the limit, or null. */
export function validateNote(value) {
  if (value === null || value === undefined) {
    return null
  }

  if (typeof value !== 'string') {
    throw httpError(400, 'La nota debe ser texto')
  }

  const note = value.trim()

  if (note.length > EXCLUDED_ACCOUNT_LIMITS.noteMax) {
    throw httpError(400, `La nota admite máximo ${EXCLUDED_ACCOUNT_LIMITS.noteMax} caracteres`)
  }

  return note === '' ? null : note
}

/** The pattern of an ILIKE with the user's text (its % and _ are literal). */
export function likePattern(text) {
  return `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`
}

/** Customers of the sales that match the text, with their sales (to pick the right one). */
export function customerSearchQuery(text, brandKey) {
  return {
    sql: `SELECT m.customer_id, MIN(m.customer_name) AS customer_name,
                 SUM(m.revenue) AS revenue,
                 ARRAY_AGG(DISTINCT m.brand_key) AS brands
            FROM brand_customer_period_metrics m
           WHERE (m.customer_id ILIKE $1 OR m.customer_name ILIKE $1)
             AND ($2::TEXT IS NULL OR m.brand_key = $2)
           GROUP BY m.customer_id
           ORDER BY revenue DESC NULLS LAST, m.customer_id
           LIMIT $3`,
    params: [likePattern(text), brandKey, EXCLUDED_ACCOUNT_LIMITS.searchLimit],
  }
}

export function createSettingsExcludedAccountsRouter(pool) {
  const router = Router()

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  router.get('/', async (_req, res) => {
    try {
      const [rows, brandKeys] = await Promise.all([
        pool.query(
          `SELECT id, brand_key, customer_id, customer_name, note, created_at
             FROM brand_manufacturer_customers
            ORDER BY (brand_key IS NOT NULL), brand_key, customer_name, customer_id`,
        ),
        loadAllBrandKeys(pool),
      ])
      const keys = [...new Set([...brandKeys, ...rows.rows.map((row) => row.brand_key).filter(Boolean)])]
      const labels = await loadBrandLabels(pool, keys)

      return res.json({
        ok: true,
        accounts: rows.rows.map((row) => publicRow(row, labels)),
        brands: keys
          .map((brandKey) => ({ brandKey, brandLabel: labels.get(brandKey) ?? brandKey }))
          .sort((left, right) => left.brandLabel.localeCompare(right.brandLabel, 'es-MX')),
        limits: EXCLUDED_ACCOUNT_LIMITS,
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudieron consultar las cuentas excluidas')
    }
  })

  router.get('/customers', async (req, res) => {
    try {
      const text = typeof req.query.q === 'string' ? req.query.q.trim() : ''

      if (text.length < EXCLUDED_ACCOUNT_LIMITS.searchMinimum) {
        throw httpError(400, `Escribe al menos ${EXCLUDED_ACCOUNT_LIMITS.searchMinimum} caracteres para buscar`)
      }

      const brandKey = validateBrandKey(req.query.brand)
      const { sql, params } = customerSearchQuery(text, brandKey)
      const result = await pool.query(sql, params)

      return res.json({
        ok: true,
        customers: result.rows.map((row) => ({
          customerId: row.customer_id,
          customerName: row.customer_name ?? null,
          revenue: row.revenue === null || row.revenue === undefined ? null : Number(row.revenue),
          brands: row.brands ?? [],
        })),
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo buscar el cliente')
    }
  })

  router.post('/', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
      const brandKey = validateBrandKey(body.brandKey)
      const note = validateNote(body.note)
      const customerId = typeof body.customerId === 'string' ? body.customerId.trim() : ''

      if (customerId === '' || customerId.length > 100) {
        throw httpError(400, 'Elige un cliente')
      }

      // The customer must exist in the sales (the id is what the queries compare).
      const customer = await pool.query(
        'SELECT MIN(customer_name) AS customer_name FROM brand_customer_period_metrics WHERE customer_id = $1',
        [customerId],
      )

      if (customer.rows.length === 0 || customer.rows[0].customer_name === null) {
        throw httpError(400, 'Ese cliente no existe en las ventas')
      }

      const inserted = await pool.query(
        `INSERT INTO brand_manufacturer_customers (brand_key, customer_id, customer_name, note, created_by)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (COALESCE(brand_key, ''), customer_id) DO NOTHING
         RETURNING id, brand_key, customer_id, customer_name, note, created_at`,
        [brandKey, customerId, customer.rows[0].customer_name, note, req.authUser?.id ?? null],
      )

      if (inserted.rows.length === 0) {
        throw httpError(409, brandKey ? 'Esa cuenta ya está excluida para esa marca' : 'Esa cuenta ya está excluida para todas las marcas')
      }

      const labels = await loadBrandLabels(pool, brandKey ? [brandKey] : [])

      return res.status(201).json({ ok: true, account: publicRow(inserted.rows[0], labels) })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo agregar la cuenta excluida')
    }
  })

  router.put('/:id', async (req, res) => {
    try {
      const id = positiveId(req.params.id)
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}

      if (!Object.hasOwn(body, 'brandKey') && !Object.hasOwn(body, 'note')) {
        throw httpError(400, 'No hay cambios que guardar')
      }

      const current = await pool.query(
        'SELECT id, brand_key, note FROM brand_manufacturer_customers WHERE id = $1',
        [id],
      )

      if (current.rows.length === 0) {
        throw httpError(404, 'Esa cuenta no está en la lista')
      }

      const brandKey = Object.hasOwn(body, 'brandKey') ? validateBrandKey(body.brandKey) : current.rows[0].brand_key
      const note = Object.hasOwn(body, 'note') ? validateNote(body.note) : current.rows[0].note
      const updated = await pool.query(
        `UPDATE brand_manufacturer_customers
            SET brand_key = $2, note = $3
          WHERE id = $1
          RETURNING id, brand_key, customer_id, customer_name, note, created_at`,
        [id, brandKey, note],
      )
      const labels = await loadBrandLabels(pool, brandKey ? [brandKey] : [])

      return res.json({ ok: true, account: publicRow(updated.rows[0], labels) })
    } catch (error) {
      // 23505: that customer is already excluded for the new brand.
      if (error && typeof error === 'object' && 'code' in error && error.code === '23505') {
        return handleRouteError(res, httpError(409, 'Esa cuenta ya está excluida para esa marca'), 'No se pudo guardar la cuenta excluida')
      }

      return handleRouteError(res, error, 'No se pudo guardar la cuenta excluida')
    }
  })

  router.delete('/:id', async (req, res) => {
    try {
      const id = positiveId(req.params.id)
      const removed = await pool.query(
        'DELETE FROM brand_manufacturer_customers WHERE id = $1 RETURNING id',
        [id],
      )

      if (removed.rows.length === 0) {
        throw httpError(404, 'Esa cuenta no está en la lista')
      }

      return res.json({ ok: true, removed: String(removed.rows[0].id) })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo quitar la cuenta excluida')
    }
  })

  return router
}
