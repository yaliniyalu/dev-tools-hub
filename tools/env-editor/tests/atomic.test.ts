import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { atomicReplace } from '../server/atomic.ts'
import { removeTree, tempRoot } from './helpers.ts'

test('replaces a file atomically and leaves no editor temp file behind', () => {
  const root = tempRoot()
  try {
    const file = path.join(root, '.env.production')
    fs.writeFileSync(file, 'before\n')
    if (process.platform !== 'win32') fs.chmodSync(file, 0o640)
    const mode = fs.statSync(file).mode
    atomicReplace(file, 'encrypted:after\n')
    assert.equal(fs.readFileSync(file, 'utf8'), 'encrypted:after\n')
    assert.equal(fs.readdirSync(root).some((name) => name.includes('__env-editor')), false)
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode, mode)
  } finally {
    removeTree(root)
  }
})
