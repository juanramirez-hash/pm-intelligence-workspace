// The way the bundled production scripts open the database: the .env of the server is loaded FIRST
// (from the real location of the file), the configuration is checked by NAME (never a value), every
// connection is forced to be read only (PGOPTIONS, a startup parameter) and it is checked with SHOW
// before anything is read. db/pool.js creates the pool, and reads DB_PASSWORD, when it loads: it is
// imported here, after the .env.

import {
  REQUIRED_DATABASE_VARIABLES,
  loadScriptEnvironment,
  missingConfigurationMessage,
} from './scriptEnvironment.js'

/**
 * @param {{ scriptDir: string, argv?: string[], log?: Pick<Console, 'log' | 'error'> }} options
 * @returns {Promise<{ pool: { query: Function, end: Function } } | { code: number }>}
 *   a pool, or the exit code to finish with (0 for --check-config, 2 on an error)
 */
export async function openReadOnlyPool({ scriptDir, argv = process.argv, log = console }) {
  const environment = await loadScriptEnvironment({ scriptDir })

  if (environment.missing.length > 0) {
    log.error(missingConfigurationMessage(environment))

    return { code: 2 }
  }

  if (argv.includes('--check-config')) {
    log.log(
      `Configuración de la base completa (${REQUIRED_DATABASE_VARIABLES.join(', ')}); ` +
      `.env: ${environment.path ?? 'ninguno (variables del entorno)'}. No se imprime ningún valor.`,
    )

    return { code: 0 }
  }

  process.env.PGOPTIONS = [process.env.PGOPTIONS, '-c default_transaction_read_only=on']
    .filter(Boolean)
    .join(' ')

  const { pool } = await import('../../db/pool.js')

  const readOnly = (await pool.query('SHOW transaction_read_only')).rows[0]?.transaction_read_only

  if (readOnly !== 'on') {
    log.error('La conexión no quedó en solo lectura (transaction_read_only no es "on"): no se consulta nada.')
    await pool.end().catch(() => {})

    return { code: 2 }
  }

  return { pool }
}
