// Environment of the production scripts that are bundled into one file (C-001B simulation).
//
// The file is copied to server/scripts/ (or run from wherever it was left), so the .env is looked up
// from the REAL location of the file, never from where the bundler built it, and also from the
// working directory. Only names and paths are ever printed: never a value of the .env.

import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

/** The variables db/pool.js needs and that have no default. */
export const REQUIRED_DATABASE_VARIABLES = Object.freeze(['DB_USER', 'DB_PASSWORD', 'DB_NAME'])

/**
 * server/.env as seen from server/scripts/, then next to the file, then the working directory. Never
 * a directory above the working directory: a .env that was not meant for this script is not loaded.
 */
export function candidateEnvFiles(scriptDir, cwd = process.cwd()) {
  return [
    ...new Set([
      resolve(scriptDir, '..', '.env'),
      resolve(scriptDir, '.env'),
      resolve(cwd, '.env'),
    ]),
  ]
}

export function findEnvFile(scriptDir, cwd = process.cwd(), exists = existsSync) {
  return candidateEnvFiles(scriptDir, cwd).find((path) => exists(path)) ?? null
}

/** Names of the required variables that are missing or empty (the pool would get undefined). */
export function missingDatabaseVariables(env = process.env) {
  return REQUIRED_DATABASE_VARIABLES.filter(
    (name) => typeof env[name] !== 'string' || env[name].trim() === '',
  )
}

/**
 * Loads the .env found from the location of the script (without overriding what the environment
 * already has) and reports what is missing. It never returns nor prints a value.
 *
 * @param {{
 *   scriptDir: string,
 *   cwd?: string,
 *   env?: Record<string, string | undefined>,
 *   exists?: (path: string) => boolean,
 *   loadFile?: (path: string) => void | Promise<void>,
 * }} options
 */
export async function loadScriptEnvironment({
  scriptDir,
  cwd = process.cwd(),
  env = process.env,
  exists = existsSync,
  loadFile = async (path) => {
    const dotenv = await import('dotenv')

    dotenv.config({ path, quiet: true })
  },
}) {
  const path = findEnvFile(scriptDir, cwd, exists)

  if (path) {
    await loadFile(path)
  }

  return {
    path,
    searched: candidateEnvFiles(scriptDir, cwd),
    missing: missingDatabaseVariables(env),
  }
}

/** The message when the database configuration is not complete: names and paths, no values. */
export function missingConfigurationMessage({ searched, missing, path }) {
  return [
    `Falta la configuración de la base de datos: ${missing.join(', ')}.`,
    path
      ? `Se leyó ${path}, pero no define esas variables.`
      : `No se encontró ningún .env. Se buscó en: ${searched.join(', ')}.`,
    'Corre el script desde server/ o copia el archivo a server/scripts/ (usa server/.env). No se imprime ningún valor.',
  ].join('\n')
}
