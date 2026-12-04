// PR-001A-HOTFIX3 (migration 047): the FIRST FILL (and the manual refresh) of the persisted identity of the products and its aggregates.
//
// The tables are derived from sales_facts and products; the importers refill them when they close an import, so this script is only needed
//   - once, right after applying the migration 047 (until then Productos reads the live cascade, correct and slower),
//   - after a change to sales_facts or products that did not pass through an import (a correction with psql, a partial restore).
//
// It runs the SAME function as the importers (productIdentityRefresh.js) in ONE transaction, so a reader sees the old tables until the COMMIT.
// It WRITES (only the four tables of the 047): run it as the application user, from server/, outside business hours (n8n and the backups
// run on the same server):
//
//   node scripts/refreshProductIdentity.js                  # rebuild everything and print the sizes and the time of each step
//   node scripts/refreshProductIdentity.js --dry-run        # the same, then ROLLBACK: measures the cost of an import without keeping anything
//   node scripts/refreshProductIdentity.js --switch=off     # the switch: Productos reads the live cascade (nothing is rebuilt)
//   node scripts/refreshProductIdentity.js --switch=on      # ... and back to the persisted tables when they are fresh
//   node scripts/refreshProductIdentity.js --check-config   # only the configuration (no value is printed)

import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

import { TABLE_SIZES_QUERY } from '../services/productIdentityRefresh.js'
import {
  REQUIRED_DATABASE_VARIABLES,
  loadScriptEnvironment,
  missingConfigurationMessage,
} from './lib/scriptEnvironment.js'

const argument = (name) => process.argv.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null

const number = (value) => Math.round(Number(value)).toLocaleString('es-MX')

export function formatBytes(bytes) {
  const value = Number(bytes)

  if (!Number.isFinite(value)) {
    return '—'
  }

  if (value >= 1024 * 1024) {
    return `${(value / (1024 * 1024)).toFixed(1)} MB`
  }

  return `${Math.round(value / 1024)} kB`
}

export function formatRefresh(result, sizes, { dryRun = false } = {}) {
  const lines = [
    dryRun ? 'PRUEBA (--dry-run): se reconstruyó todo y se hizo ROLLBACK; no queda nada.' : 'Reconstruido y confirmado (COMMIT).',
    `  tiempo total          ${number(result.ms)} ms  (lo que suma al cierre de una importación de ventas)`,
    `  identidad             ${number(result.steps.identity.ms)} ms · ${number(result.identityRows)} tuplas`,
    `  ventas por tupla y día        ${number(result.steps.day.ms)} ms · ${number(result.dayRows)} filas`,
    `  ventas por tupla, cliente y mes  ${number(result.steps.customerMonth.ms)} ms · ${number(result.customerMonthRows)} filas`,
  ]

  if (sizes.length > 0) {
    lines.push('', 'Tamaño en disco (con índices):')

    for (const row of sizes) {
      lines.push(`  ${String(row.table_name).padEnd(30)} ${String(formatBytes(row.bytes)).padStart(10)}`)
    }
  }

  return lines.join('\n')
}

async function main() {
  const scriptDir = dirname(fileURLToPath(import.meta.url))
  const environment = await loadScriptEnvironment({ scriptDir })

  if (environment.missing.length > 0) {
    console.error(missingConfigurationMessage(environment))

    return 2
  }

  if (process.argv.includes('--check-config')) {
    console.log(
      `Configuración de la base completa (${REQUIRED_DATABASE_VARIABLES.join(', ')}); ` +
      `.env: ${environment.path ?? 'ninguno (variables del entorno)'}. No se imprime ningún valor.`,
    )

    return 0
  }

  const { pool } = await import('../db/pool.js')
  const { refreshProductIdentity } = await import('../services/productIdentityRefresh.js')

  try {
    const switchValue = argument('switch')

    if (switchValue !== null) {
      if (!['on', 'off'].includes(switchValue)) {
        console.error('--switch debe ser on u off.')

        return 2
      }

      await pool.query('UPDATE sales_product_identity_state SET enabled = $1 WHERE id = 1', [switchValue === 'on'])
      console.log(`Interruptor ${switchValue === 'on' ? 'ENCENDIDO: Productos lee las tablas cuando están al día' : 'APAGADO: Productos lee la cascada en vivo'}.`)

      return 0
    }

    const dryRun = process.argv.includes('--dry-run')
    const client = await pool.connect()
    let result

    try {
      await client.query('BEGIN')
      result = await refreshProductIdentity(client)

      const sizes = (await client.query(TABLE_SIZES_QUERY)).rows

      await client.query(dryRun ? 'ROLLBACK' : 'COMMIT')
      console.log(formatRefresh(result, sizes, { dryRun }))
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }

    return 0
  } finally {
    await pool.end().catch(() => {})
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error)
      process.exit(2)
    })
}
