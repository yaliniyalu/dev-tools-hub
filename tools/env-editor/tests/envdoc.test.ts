import assert from 'node:assert/strict'
import { test } from 'node:test'
import { keypair } from '@dotenvx/primitives'
import {
  applyOperation,
  changeSummary,
  decryptSource,
  encryptSource,
  listEntries,
  prepareEncrypted,
} from '../server/envdoc.ts'
import { fixtureSource } from './helpers.ts'

function sample(extra = 'HELLO=World # keep\nEMPTY=\nQUOTED="say \\"hi\\""\nMULTI="line1\\nline2"\nSECRET=p@ss word') {
  const keys = keypair()
  const source = fixtureSource(keys.publicKey, extra)
  return { ...keys, source }
}

test('decrypts with the matching key and rejects a different key', () => {
  const { privateKey, publicKey, source } = sample()
  const encrypted = encryptSource(source, publicKey)
  const opened = decryptSource(encrypted, privateKey)
  assert.match(opened, /HELLO=World # keep/)
  assert.equal(JSON.stringify(listEntries(opened).entries.find((entry) => entry.name === 'MULTI')?.value), JSON.stringify('line1\nline2'))
  const other = keypair()
  assert.throws(() => decryptSource(encrypted, other.privateKey), /does not match/)
  assert.throws(() => decryptSource(encrypted, 'zzzz'), /not valid/)
})

test('preserves comments, quotes, empty values, and the original public key', () => {
  const { privateKey, publicKey, source } = sample()
  const encrypted = encryptSource(source, publicKey)
  assert.match(encrypted, new RegExp(`DOTENV_PUBLIC_KEY_PRODUCTION="${publicKey}" # -fk \\.env\\.keys`))
  assert.match(encrypted, /HELLO=encrypted:[^\r\n]+ # keep/)
  assert.doesNotMatch(encrypted, /World/)
  assert.doesNotMatch(encrypted, /p@ss word/)
  const prepared = prepareEncrypted(encrypted, decryptSource(encrypted, privateKey).replace('World', 'Earth'), privateKey)
  assert.equal(prepared.unchanged, false)
  const again = decryptSource(prepared.output, privateKey)
  assert.match(again, /HELLO=Earth # keep/)
  assert.match(again, /# group/)
  assert.match(prepared.output, new RegExp(publicKey))
  assert.doesNotMatch(prepared.output, /Earth/)
})

test('reports an unchanged save and blocks duplicate keys without rewriting', () => {
  const { privateKey, publicKey, source } = sample('HELLO=one\nHELLO=two')
  assert.throws(() => encryptSource(source, publicKey), /Duplicate/)
  const clean = fixtureSource(publicKey, 'HELLO=one')
  const encrypted = encryptSource(clean, publicKey)
  const opened = decryptSource(encrypted, privateKey)
  const same = prepareEncrypted(encrypted, opened, privateKey)
  assert.equal(same.unchanged, true)
  assert.equal(same.output, encrypted)
})

test('edits variables without dropping surrounding comments', () => {
  const { publicKey } = keypair()
  let source = fixtureSource(publicKey, 'KEEP=yes # stay\nGONE=1')
  source = applyOperation(source, { type: 'set', name: 'KEEP', value: 'updated' })
  source = applyOperation(source, { type: 'add', name: 'ADDED', value: 'line1\nline2' })
  source = applyOperation(source, { type: 'rename', name: 'ADDED', nextName: 'RENAMED' })
  source = applyOperation(source, { type: 'remove', name: 'GONE' })
  assert.match(source, /KEEP=updated # stay/)
  assert.match(source, /# group/)
  assert.doesNotMatch(source, /^GONE=/m)
  assert.equal(listEntries(source).entries.find((entry) => entry.name === 'RENAMED')?.value, 'line1\nline2')
})

test('masks sensitive diff values until reveal is requested', () => {
  const { privateKey, publicKey } = keypair()
  const original = encryptSource(fixtureSource(publicKey, 'PORT=3000\nAPI_TOKEN=old-token'), publicKey)
  const edited = decryptSource(original, privateKey).replace('old-token', 'new-token').replace('PORT=3000', 'PORT=4000') + 'NEW_FLAG=1\n'
  const hidden = changeSummary(original, edited, privateKey, false, [])
  assert.equal(hidden.added, 1)
  assert.equal(hidden.updated, 2)
  assert.match(hidden.diff.map((line) => line.text).join('\n'), /PORT=4000/)
  assert.match(hidden.diff.map((line) => line.text).join('\n'), /API_TOKEN value changed \(hidden\)/)
  assert.doesNotMatch(JSON.stringify(hidden), /new-token/)
  const shown = changeSummary(original, edited, privateKey, true, [])
  assert.match(JSON.stringify(shown), /new-token/)
})
