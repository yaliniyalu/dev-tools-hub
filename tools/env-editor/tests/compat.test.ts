import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { decryptSource, encryptSource } from '../server/envdoc.ts'
import { isSupportedVersion } from '../server/version.ts'
import { fixtureSource, isolatedEnv, makeKey, removeTree, runDotenvx, tempRoot } from './helpers.ts'

test('accepts the dotenvx 2.38 release used by this repository', () => {
  assert.equal(isSupportedVersion('2.38.2'), true)
  assert.equal(isSupportedVersion('2.37.0'), false)
  assert.equal(isSupportedVersion('3.0.0'), false)
})

test('round-trips through the same dotenvx decrypt command used in GitHub Actions', () => {
  const root = tempRoot()
  const { privateKey, publicKey } = makeKey()
  const source = fixtureSource(publicKey, 'HELLO=fixture-hello # keep\nQUOTED="say \\"hi\\""\nMULTI="line1\\nline2"')
  try {
    const encrypted = encryptSource(source, publicKey)
    const relative = 'api/.env.production'
    const abs = path.join(root, 'api', '.env.production')
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, encrypted)
    const decrypt = runDotenvx(
      ['decrypt', '-f', relative, '--no-armor', '--no-native'],
      root,
      isolatedEnv({ DOTENV_PRIVATE_KEY_PRODUCTION: privateKey }),
    )
    const output = `${decrypt.stdout ?? ''}\n${decrypt.stderr ?? ''}`
    assert.equal(output.includes(privateKey), false, output.replaceAll(privateKey, '[key]'))
    assert.equal(decrypt.status, 0, output.replaceAll(privateKey, '[key]'))
    const decrypted = fs.readFileSync(abs, 'utf8')
    assert.match(decrypted, /HELLO=fixture-hello # keep/)
    assert.match(decrypted, new RegExp(publicKey))
    assert.match(decryptSource(encrypted, privateKey), /HELLO=fixture-hello/)

    const plaintext = fixtureSource(publicKey, 'FROM_CLI=cli-value # note')
    fs.writeFileSync(abs, plaintext)
    const encrypt = runDotenvx(
      ['encrypt', '-f', relative, '--stdout', '--no-armor', '--no-native', '--with', publicKey],
      root,
      isolatedEnv(),
    )
    assert.equal(encrypt.status, 0, `${encrypt.stdout}\n${encrypt.stderr}`)
    const cliCipher = encrypt.stdout ?? ''
    assert.match(cliCipher, /FROM_CLI=encrypted:/)
    assert.equal(fs.readFileSync(abs, 'utf8'), plaintext)
    const opened = decryptSource(cliCipher, privateKey)
    assert.match(opened, /FROM_CLI=cli-value # note/)

    const protect = runDotenvx(
      ['protect', '--git-file', relative],
      root,
      isolatedEnv(),
      encrypted,
    )
    assert.equal(protect.status, 0, `${protect.stdout}\n${protect.stderr}`)
  } finally {
    removeTree(root)
  }
})
