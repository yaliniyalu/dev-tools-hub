import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { discoverEnvFiles, isSupportedEnvFile } from '../server/discover.ts'
import { makeKey, removeTree, tempRoot, writeEncrypted, fixtureSource } from './helpers.ts'

test('ignores examples, keys, dependencies, release folders, and symlinks', () => {
  const root = tempRoot()
  const { publicKey } = makeKey()
  try {
    writeEncrypted(root, 'api/.env.production', fixtureSource(publicKey, 'PORT=1'), publicKey)
    fs.writeFileSync(path.join(root, 'api', '.env.example'), 'PORT=1\n')
    fs.writeFileSync(path.join(root, 'api', '.env.keys'), 'DOTENV_PRIVATE_KEY_PRODUCTION=secret\n')
    fs.mkdirSync(path.join(root, 'node_modules', 'pkg'), { recursive: true })
    fs.writeFileSync(path.join(root, 'node_modules', 'pkg', '.env.production'), 'SECRET=1\n')
    fs.mkdirSync(path.join(root, 'release', 'api'), { recursive: true })
    fs.writeFileSync(path.join(root, 'release', 'api', '.env.production'), 'SECRET=1\n')
    fs.mkdirSync(path.join(root, 'web-admin', 'dist'), { recursive: true })
    fs.writeFileSync(path.join(root, 'web-admin', 'dist', '.env.production'), 'SECRET=1\n')
    const outside = path.join(path.dirname(root), 'outside.env.production')
    fs.writeFileSync(outside, 'SECRET=outside\n')
    let symlinkCreated = false
    try {
      fs.symlinkSync(outside, path.join(root, 'linked.env.production'), 'file')
      symlinkCreated = true
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'EPERM' && code !== 'EACCES') throw error
    }
    const files = discoverEnvFiles(root)
    assert.deepEqual(files.map((file) => file.path), ['api/.env.production'])
    assert.equal(files[0]?.encryption, 'encrypted')
    assert.equal(files[0]?.variableCount, 1)
    assert.equal(isSupportedEnvFile('.env.keys'), false)
    assert.equal(isSupportedEnvFile('.env.example'), false)
    assert.equal(symlinkCreated, symlinkCreated)
    fs.rmSync(outside, { force: true })
  } finally {
    removeTree(root)
  }
})

test('finds production environment files without exposing values', () => {
  const root = tempRoot()
  try {
    const { publicKey } = makeKey()
    const relative = 'api/.env.production'
    writeEncrypted(root, relative, fixtureSource(publicKey, 'SECRET=fixture-secret'), publicKey)
    const [file] = discoverEnvFiles(root)
    assert.equal(file?.path, relative)
    assert.equal(file?.encryption, 'encrypted')
    assert.match(file?.fingerprint ?? '', /^[0-9a-f]{16}$/)
    assert.equal(JSON.stringify(file).includes('encrypted:'), false)
    assert.equal(JSON.stringify(file).includes('fixture-secret'), false)
  } finally {
    removeTree(root)
  }
})
