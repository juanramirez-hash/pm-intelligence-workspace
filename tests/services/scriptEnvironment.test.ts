// The environment of the bundled production scripts (server/scripts/lib/scriptEnvironment.js): the
// .env is found from the real location of the file, and only names and paths are ever reported.

import { describe, expect, it } from 'vitest'

import {
  REQUIRED_DATABASE_VARIABLES,
  candidateEnvFiles,
  findEnvFile,
  loadScriptEnvironment,
  missingConfigurationMessage,
  missingDatabaseVariables,
} from '../../server/scripts/lib/scriptEnvironment.js'

describe('where the .env is looked for', () => {
  it('server/.env from server/scripts, then next to the file, then the working directory', () => {
    const candidates = candidateEnvFiles('/srv/app/server/scripts', '/srv/app/server').map((path) => path.replace(/\\/g, '/'))

    expect(candidates.map((path) => path.replace(/^[A-Za-z]:/, ''))).toEqual([
      '/srv/app/server/.env',
      '/srv/app/server/scripts/.env',
    ])
  })

  it('from the location of the file, not from the working directory', () => {
    const exists = (path: string) => path.replace(/\\/g, '/').endsWith('/srv/app/server/.env')

    // Run from a directory that has nothing to do with server/.
    expect(findEnvFile('/srv/app/server/scripts', '/home/someone', exists)?.replace(/\\/g, '/')).toMatch(/\/srv\/app\/server\/\.env$/)
  })

  it('never looks above the working directory', () => {
    const candidates = candidateEnvFiles('/srv/app/server/scripts', '/srv/app/server/scripts').map((path) => path.replace(/\\/g, '/'))

    expect(candidates.some((path) => path.endsWith('/srv/app/.env'))).toBe(false)
  })

  it('without any .env there is none', () => {
    expect(findEnvFile('/srv/app/server/scripts', '/srv/app/server', () => false)).toBeNull()
  })
})

describe('what is missing', () => {
  it('reports the NAMES of the required variables that are missing or empty', () => {
    expect(REQUIRED_DATABASE_VARIABLES).toEqual(['DB_USER', 'DB_PASSWORD', 'DB_NAME'])
    expect(missingDatabaseVariables({ DB_USER: 'app', DB_PASSWORD: '', DB_NAME: undefined })).toEqual(['DB_PASSWORD', 'DB_NAME'])
    expect(missingDatabaseVariables({ DB_USER: 'app', DB_PASSWORD: 'x', DB_NAME: 'db' })).toEqual([])
  })

  it('loads the file it found into the environment and reports what is still missing', async () => {
    const env: Record<string, string | undefined> = {}
    const loaded: string[] = []

    const result = await loadScriptEnvironment({
      scriptDir: '/srv/app/server/scripts',
      cwd: '/srv/app/server',
      env,
      exists: (path) => path.replace(/\\/g, '/').endsWith('/server/.env'),
      loadFile: (path) => {
        loaded.push(path)
        env.DB_USER = 'app'
        env.DB_NAME = 'db'
      },
    })

    expect(loaded).toHaveLength(1)
    expect(result.path?.replace(/\\/g, '/')).toMatch(/server\/\.env$/)
    expect(result.missing).toEqual(['DB_PASSWORD'])
  })

  it('without a .env it loads nothing and still checks the environment', async () => {
    const result = await loadScriptEnvironment({
      scriptDir: '/srv/app/server/scripts',
      cwd: '/srv/app/server',
      env: { DB_USER: 'app', DB_PASSWORD: 'x', DB_NAME: 'db' },
      exists: () => false,
      loadFile: () => { throw new Error('nothing to load') },
    })

    expect(result.path).toBeNull()
    expect(result.missing).toEqual([])
  })

  it('the message names variables and paths, and never a value', () => {
    const message = missingConfigurationMessage({
      path: null,
      missing: ['DB_PASSWORD'],
      searched: ['/srv/app/server/.env'],
    })

    expect(message).toContain('DB_PASSWORD')
    expect(message).toContain('/srv/app/server/.env')
    expect(message).toContain('No se imprime ningún valor')
  })
})
