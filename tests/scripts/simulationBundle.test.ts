// C-001B: the BUILT bundle of the production simulation finds the database configuration from where
// the file really is (run from server/ and from server/scripts/), fails with a clear message when
// it is incomplete, and never prints a value. The .env used here is a fake one in a temporary
// directory: the real server/.env is neither read nor printed.

import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const ROOT = process.cwd()
// Inside server/ so the bundle finds pg and dotenv in server/node_modules, like on the server.
const SANDBOX = join(ROOT, 'server', `.tmp-simulation-test-${process.pid}`)
const SCRIPTS = join(SANDBOX, 'scripts')
const BUNDLE = join(SCRIPTS, 'simulatePurchasingDemand.mjs')
const SENTINEL = 'sentinel-password-9f3a'

beforeAll(() => {
  mkdirSync(SANDBOX, { recursive: true })

  // The build of `npm run build:simulation`, written where the file would be copied: server/scripts/.
  execFileSync(
    process.execPath,
    [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--config', 'vite.simulation.config.ts', '--outDir', SCRIPTS, '--emptyOutDir'],
    { cwd: ROOT, stdio: 'pipe', env: { ...process.env, VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' } },
  )
}, 120000)

afterAll(() => {
  rmSync(SANDBOX, { recursive: true, force: true })
})

function run(args: string[], cwd: string) {
  // No database variable of this process reaches the bundle: only the fake .env can give them.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^(DB_|PG)/.test(name)),
  ) as NodeJS.ProcessEnv

  const result = spawnSync(process.execPath, [BUNDLE, ...args], { cwd, env, encoding: 'utf8', timeout: 60000 })

  return { code: result.status, out: result.stdout, err: result.stderr }
}

const writeEnv = (content: string) => writeFileSync(join(SANDBOX, '.env'), content)

describe('C-001B the built simulation finds the .env from its own location', () => {
  it('from server/ (the directory above the file)', () => {
    writeEnv(`DB_USER=app\nDB_PASSWORD=${SENTINEL}\nDB_NAME=pm\nDB_HOST=127.0.0.1\n`)

    const result = run(['--check-config'], SANDBOX)

    expect(result.code, result.err).toBe(0)
    expect(result.out).toContain('Configuración de la base completa')
    expect(result.out).toContain('.env')
  })

  it('from server/scripts/ (next to the file)', () => {
    writeEnv(`DB_USER=app\nDB_PASSWORD=${SENTINEL}\nDB_NAME=pm\n`)

    const result = run(['--check-config'], SCRIPTS)

    expect(result.code, result.err).toBe(0)
    expect(result.out).toContain('Configuración de la base completa')
  })

  it('from any other directory too: the location of the file decides, not where it was run', () => {
    writeEnv(`DB_USER=app\nDB_PASSWORD=${SENTINEL}\nDB_NAME=pm\n`)

    const result = run(['--check-config'], ROOT)

    expect(result.code, result.err).toBe(0)
  })

  it('never prints a value of the .env', () => {
    writeEnv(`DB_USER=app-user-value\nDB_PASSWORD=${SENTINEL}\nDB_NAME=pm-name-value\n`)

    for (const cwd of [SANDBOX, SCRIPTS]) {
      const result = run(['--check-config'], cwd)

      for (const secret of [SENTINEL, 'app-user-value', 'pm-name-value']) {
        expect(result.out + result.err).not.toContain(secret)
      }
    }
  })

  it('an incomplete configuration fails with the NAMES of what is missing, and no value', () => {
    writeEnv(`DB_USER=app-user-value\nDB_HOST=127.0.0.1\n`)

    const result = run(['--check-config'], SANDBOX)

    expect(result.code).toBe(2)
    expect(result.err).toContain('Falta la configuración de la base de datos: DB_PASSWORD, DB_NAME.')
    expect(result.err).toContain('No se imprime ningún valor')
    expect(result.out + result.err).not.toContain('app-user-value')
  })

  it('without any .env it says where it looked', () => {
    rmSync(join(SANDBOX, '.env'), { force: true })

    const result = run(['--check-config'], SANDBOX)

    expect(result.code).toBe(2)
    expect(result.err).toContain('No se encontró ningún .env')
    expect(result.err).toContain(join(SANDBOX, '.env'))
  })
})

describe('C-001B the simulation loads the pool after the environment and forces read only itself', () => {
  const entry = readFileSync(join(ROOT, 'server', 'scripts', 'simulatePurchasingDemand.entry.ts'), 'utf8')

  it('db/pool.js (it reads DB_PASSWORD when it loads) is imported dynamically, after the .env', () => {
    // The failure in production: a static import created the pool before the .env was loaded.
    expect(entry).not.toMatch(/from '\.\.\/db\/pool\.js'/)
    expect(entry.indexOf('loadScriptEnvironment({')).toBeLessThan(entry.indexOf("import('../db/pool.js')"))
  })

  it('every connection is read only from its start (PGOPTIONS) and it is checked with SHOW before any query', () => {
    expect(entry).toContain('default_transaction_read_only=on')
    expect(entry.indexOf('PGOPTIONS')).toBeLessThan(entry.indexOf("import('../db/pool.js')"))
    expect(entry).toContain("SHOW transaction_read_only")
    expect(entry.indexOf('SHOW transaction_read_only')).toBeLessThan(entry.indexOf('createDirectFetch({'))
    expect(entry).toMatch(/readOnly !== 'on'/)
  })

  it('the vite config imports its sibling with the extension (no warning)', () => {
    expect(readFileSync(join(ROOT, 'vite.simulation.config.ts'), 'utf8')).toContain("from './vite.config.ts'")
  })
})
