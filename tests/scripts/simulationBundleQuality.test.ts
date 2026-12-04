// PR-001C: the BUILT bundle of the Calidad de producto simulation (npm run build:simulation:quality) finds the database
// configuration from where the file really is, fails with the NAMES of what is missing, never prints a value,
// and opens the database read only by itself. The .env used here is a fake one in a temporary directory: the
// real server/.env is neither read nor printed.

import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const ROOT = process.cwd()
// Inside server/ so the bundle finds pg and dotenv in server/node_modules, like on the server.
const SANDBOX = join(ROOT, 'server', `.tmp-simulation-quality-test-${process.pid}`)
const SCRIPTS = join(SANDBOX, 'scripts')
const BUNDLE = join(SCRIPTS, 'simulateProductQuality.mjs')
const SENTINEL = 'sentinel-password-quality-7e21'

beforeAll(() => {
  mkdirSync(SANDBOX, { recursive: true })

  execFileSync(
    process.execPath,
    [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--config', 'vite.simulation.config.ts', '--mode', 'quality', '--outDir', SCRIPTS],
    { cwd: ROOT, stdio: 'pipe', env: { ...process.env, VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' } },
  )
}, 120000)

afterAll(() => {
  rmSync(SANDBOX, { recursive: true, force: true })
})

function run(args: string[], cwd: string) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^(DB_|PG)/.test(name)),
  ) as NodeJS.ProcessEnv
  const result = spawnSync(process.execPath, [BUNDLE, ...args], { cwd, env, encoding: 'utf8', timeout: 60000 })

  return { code: result.status, out: result.stdout, err: result.stderr }
}

const writeEnv = (content: string) => writeFileSync(join(SANDBOX, '.env'), content)

describe('PR-001C the built Calidad de producto simulation finds the .env from its own location', () => {
  it('from server/ and from server/scripts/', () => {
    writeEnv(`DB_USER=app\nDB_PASSWORD=${SENTINEL}\nDB_NAME=pm\n`)

    for (const cwd of [SANDBOX, SCRIPTS]) {
      const result = run(['--check-config'], cwd)

      expect(result.code, result.err).toBe(0)
      expect(result.out).toContain('Configuración de la base completa')
    }
  })

  it('never prints a value of the .env', () => {
    writeEnv(`DB_USER=app-user-quality\nDB_PASSWORD=${SENTINEL}\nDB_NAME=pm-name-quality\n`)

    for (const cwd of [SANDBOX, SCRIPTS]) {
      const result = run(['--check-config'], cwd)

      for (const secret of [SENTINEL, 'app-user-quality', 'pm-name-quality']) {
        expect(result.out + result.err).not.toContain(secret)
      }
    }
  })

  it('an incomplete configuration fails with the names of what is missing', () => {
    writeEnv('DB_USER=app-user-quality\n')

    const result = run(['--check-config'], SANDBOX)

    expect(result.code).toBe(2)
    expect(result.err).toContain('Falta la configuración de la base de datos: DB_PASSWORD, DB_NAME.')
    expect(result.out + result.err).not.toContain('app-user-quality')
  })

  it('without any .env it says where it looked', () => {
    rmSync(join(SANDBOX, '.env'), { force: true })

    const result = run(['--check-config'], SANDBOX)

    expect(result.code).toBe(2)
    expect(result.err).toContain('No se encontró ningún .env')
  })
})

describe('PR-001C the pool is loaded after the .env and every connection is read only', () => {
  const entry = readFileSync(join(ROOT, 'server', 'scripts', 'simulateProductQuality.entry.ts'), 'utf8')
  const lib = readFileSync(join(ROOT, 'server', 'scripts', 'lib', 'readOnlyPool.js'), 'utf8')

  it('the entry never imports db/pool.js: only the shared opener does, dynamically', () => {
    expect(entry).not.toMatch(/db\/pool\.js'/)
    expect(entry).toContain('openReadOnlyPool')
    expect(lib).not.toMatch(/from '\.\.\/\.\.\/db\/pool\.js'/)
    expect(lib).toContain("import('../../db/pool.js')")
  })

  it('the environment is loaded first, then PGOPTIONS forces read only, then SHOW verifies it before any read', () => {
    expect(lib.indexOf('await loadScriptEnvironment(')).toBeLessThan(lib.indexOf('process.env.PGOPTIONS ='))
    expect(lib).toContain('default_transaction_read_only=on')
    expect(lib.indexOf('process.env.PGOPTIONS =')).toBeLessThan(lib.indexOf("await import('../../db/pool.js')"))
    expect(lib.indexOf("await import('../../db/pool.js')")).toBeLessThan(lib.indexOf("query('SHOW transaction_read_only')"))
    expect(lib).toMatch(/readOnly !== 'on'/)
  })

  it('writes nothing: the entry and the simulation have no INSERT, UPDATE, DELETE nor DDL', () => {
    const simulation = readFileSync(join(ROOT, 'src', 'features', 'product-identity-quality', 'simulation', 'qualityParitySimulation.ts'), 'utf8')
    const service = readFileSync(join(ROOT, 'server', 'services', 'productQualityService.js'), 'utf8')

    for (const source of [entry, simulation, service, readFileSync(join(ROOT, 'server', 'services', 'productQualityRules.js'), 'utf8'), readFileSync(join(ROOT, 'server', 'routes', 'productQuality.js'), 'utf8')]) {
      expect(source).not.toMatch(/\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+(TABLE|INDEX|VIEW)|DROP\s+|ALTER\s+TABLE|TRUNCATE)\b/i)
    }
  })
})
