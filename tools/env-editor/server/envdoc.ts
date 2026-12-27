import crypto from 'node:crypto'
import {
  decrypt,
  derive,
  encrypt,
  encrypted,
  publickeys,
  remove,
  scan,
  sealed,
  upsert,
} from '@dotenvx/primitives'
import { isSensitiveName, isValidEnvName } from '../src/lib/sensitive.ts'
import { summarizeChanges } from '../src/lib/summary.ts'
import type { ChangeSummary, DocumentOperation, EnvEntry } from '../src/lib/types.ts'
import { EnvEditorError } from './errors.ts'

const MAX_SOURCE = 1_000_000

export function normalizePrivateKey(input: string): string {
  if (typeof input !== 'string') {
    throw new EnvEditorError('INVALID_PRIVATE_KEY', 'The private key is not valid.')
  }
  const key = input.trim().replace(/^0x/i, '').replace(/\s+/g, '').toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(key)) {
    throw new EnvEditorError('INVALID_PRIVATE_KEY', 'The private key is not valid.')
  }
  return key
}

export function assertSource(content: string): void {
  if (typeof content !== 'string') {
    throw new EnvEditorError('INVALID_SYNTAX', 'The environment file could not be read as text.')
  }
  if (content.length > MAX_SOURCE || content.includes('\0')) {
    throw new EnvEditorError('TOO_LARGE', 'The environment file is too large to edit here.')
  }
}

export function fingerprintPublicKey(publicKey: string): string {
  return crypto.createHash('sha256').update(publicKey.toLowerCase()).digest('hex').slice(0, 16)
}

export function shouldEncryptKey(name: string): boolean {
  return !name.startsWith('DOTENV_PUBLIC_KEY') && !name.endsWith('_PLAIN')
}

function parsedOf(content: string): ReturnType<typeof scan> {
  try {
    return scan(content)
  } catch {
    throw new EnvEditorError('INVALID_SYNTAX', 'The environment file has a syntax error.')
  }
}

export function firstPublicKey(content: string): { name: string; value: string } | null {
  const { parsed } = parsedOf(content)
  for (const [name, values] of Object.entries(parsed)) {
    if (!name.startsWith('DOTENV_PUBLIC_KEY')) continue
    const value = values[0]
    if (!value) return null
    return { name, value }
  }
  return null
}

function assertSinglePublicKey(content: string): { name: string; value: string } {
  const { parsed } = parsedOf(content)
  const values = new Set<string>()
  let found: { name: string; value: string } | null = null
  for (const [name, list] of Object.entries(parsed)) {
    if (!name.startsWith('DOTENV_PUBLIC_KEY')) continue
    for (const value of list) {
      values.add(value.toLowerCase())
      if (!found && value) found = { name, value }
    }
  }
  if (!found || values.size === 0) {
    throw new EnvEditorError(
      'MISSING_PUBLIC_KEY',
      'This file has no dotenvx public key. The editor will not generate a new key pair.',
    )
  }
  if (values.size > 1) {
    throw new EnvEditorError(
      'MULTIPLE_PUBLIC_KEYS',
      'This file contains more than one dotenvx public key, so it was not changed.',
    )
  }
  return found
}

export function assertPrivateKeyMatches(privateKey: string, publicKey: string): void {
  let derived = ''
  try {
    derived = derive(privateKey).toLowerCase()
  } catch {
    throw new EnvEditorError('INVALID_PRIVATE_KEY', 'The private key is not valid.')
  }
  if (derived !== publicKey.toLowerCase()) {
    throw new EnvEditorError('WRONG_PRIVATE_KEY', 'The private key does not match this file’s public key.')
  }
}

function duplicateNames(parsed: Record<string, string[]>): string[] {
  return Object.entries(parsed)
    .filter(([name, values]) => !name.startsWith('DOTENV_PUBLIC_KEY') && values.length > 1)
    .map(([name]) => name)
}

export function listEntries(content: string): { entries: EnvEntry[]; safe: boolean; duplicates: string[] } {
  assertSource(content)
  const { parsed, comments } = parsedOf(content)
  const duplicates = duplicateNames(parsed)
  const entries: EnvEntry[] = []
  for (const [name, values] of Object.entries(parsed)) {
    if (name.startsWith('DOTENV_PUBLIC_KEY')) continue
    values.forEach((value, index) => {
      entries.push({
        name,
        value,
        comment: comments?.[name]?.[index] ?? null,
        duplicate: values.length > 1,
        sensitive: isSensitiveName(name),
        plainKey: name.endsWith('_PLAIN'),
        validName: isValidEnvName(name),
      })
    })
  }
  return { entries, safe: duplicates.length === 0, duplicates }
}

export function decryptSource(content: string, privateKeyInput: string): string {
  assertSource(content)
  const publicKey = assertSinglePublicKey(content)
  const privateKey = normalizePrivateKey(privateKeyInput)
  assertPrivateKeyMatches(privateKey, publicKey.value)
  const { parsed } = parsedOf(content)
  let output = content
  for (const [key, values] of Object.entries(parsed)) {
    if (!shouldEncryptKey(key)) continue
    const plain = values.map((value) => {
      if (!encrypted(value)) return value
      try {
        return decrypt(privateKey, value)
      } catch {
        throw new EnvEditorError(
          'INVALID_CIPHERTEXT',
          `Could not decrypt ${key}. The value is missing or uses an unsupported format.`,
        )
      }
    })
    output = upsert(output, key, plain)
  }
  return output
}

export function encryptSource(content: string, publicKey: string): string {
  assertSource(content)
  const { parsed } = parsedOf(content)
  const duplicates = duplicateNames(parsed)
  if (duplicates.length > 0) {
    throw new EnvEditorError(
      'DUPLICATE_KEYS',
      `Duplicate variables must be resolved before saving: ${duplicates.join(', ')}.`,
    )
  }
  let output = content
  for (const [key, values] of Object.entries(parsed)) {
    if (!shouldEncryptKey(key)) continue
    const next = values.map((value) => {
      try {
        return encrypt(publicKey, value)
      } catch {
        throw new EnvEditorError('ENCRYPTION_FAILED', 'Encryption failed, so the file was not saved.')
      }
    })
    output = upsert(output, key, next)
  }
  return output
}

function meaningful(content: string): Record<string, string[]> {
  const { parsed } = parsedOf(content)
  const result: Record<string, string[]> = {}
  for (const [key, values] of Object.entries(parsed)) {
    if (key.startsWith('DOTENV_PUBLIC_KEY')) continue
    result[key] = values
  }
  return result
}

export function prepareEncrypted(original: string, edited: string, privateKeyInput: string): {
  unchanged: boolean
  output: string
} {
  assertSource(original)
  assertSource(edited)
  const privateKey = normalizePrivateKey(privateKeyInput)
  const originalKey = assertSinglePublicKey(original)
  assertPrivateKeyMatches(privateKey, originalKey.value)
  const editedKey = assertSinglePublicKey(edited)
  if (editedKey.value.toLowerCase() !== originalKey.value.toLowerCase()) {
    throw new EnvEditorError(
      'PUBLIC_KEY_CHANGED',
      'The editor content changes the public key. Reload the file. Nothing was saved.',
    )
  }

  const opened = decryptSource(original, privateKey)
  if (opened === edited) return { unchanged: true, output: original }

  const output = encryptSource(edited, originalKey.value)
  if (publickeys(output).join('|').toLowerCase() !== publickeys(original).join('|').toLowerCase()) {
    throw new EnvEditorError('PUBLIC_KEY_CHANGED', 'The public key would have changed, so the file was not saved.')
  }
  if (!sealed(output)) {
    throw new EnvEditorError(
      'PLAINTEXT_REMAINING',
      'A variable would have been saved in plaintext, so the file was not saved.',
    )
  }

  const { parsed } = parsedOf(output)
  for (const [key, values] of Object.entries(parsed)) {
    if (!shouldEncryptKey(key)) continue
    for (const value of values) {
      if (!encrypted(value)) {
        throw new EnvEditorError(
          'PLAINTEXT_REMAINING',
          'A variable would have been saved in plaintext, so the file was not saved.',
        )
      }
      try {
        decrypt(privateKey, value)
      } catch {
        throw new EnvEditorError('VERIFICATION_FAILED', 'The encrypted file could not be verified, so it was not saved.')
      }
    }
  }

  const expected = JSON.stringify(meaningful(edited))
  let actual = ''
  try {
    actual = JSON.stringify(meaningful(decryptSource(output, privateKey)))
  } catch {
    throw new EnvEditorError('VERIFICATION_FAILED', 'The encrypted file could not be verified, so it was not saved.')
  }
  if (expected !== actual) {
    throw new EnvEditorError(
      'VERIFICATION_FAILED',
      'The encrypted file did not match the editor contents, so it was not saved.',
    )
  }
  return { unchanged: false, output }
}

export function changeSummary(
  original: string,
  edited: string,
  privateKey: string,
  reveal: boolean,
  extraMasked: readonly string[],
): ChangeSummary {
  const opened = decryptSource(original, privateKey)
  const before = parsedOf(opened)
  const after = parsedOf(edited)
  const summary = summarizeChanges(before, after, opened, edited, reveal, extraMasked)
  const duplicates = duplicateNames(after.parsed)
  if (duplicates.length > 0) {
    summary.blocked = `Duplicate variables must be resolved before saving: ${duplicates.join(', ')}.`
  }
  try {
    assertSinglePublicKey(edited)
  } catch (error) {
    if (error instanceof EnvEditorError) summary.blocked = error.message
    else summary.blocked = 'The environment file has a syntax error.'
  }
  return summary
}

export function applyOperation(content: string, operation: DocumentOperation): string {
  assertSource(content)
  const current = parsedOf(content)
  if (operation.type === 'remove') {
    if (!current.parsed[operation.name]) {
      throw new EnvEditorError('NOT_FOUND', 'That variable is not in the file.')
    }
    return remove(content, operation.name)
  }
  if (operation.type === 'set') {
    const values = current.parsed[operation.name]
    if (!values) throw new EnvEditorError('NOT_FOUND', 'That variable is not in the file.')
    if (values.length > 1) {
      throw new EnvEditorError('DUPLICATE_KEYS', `${operation.name} is duplicated. Edit it in the raw editor.`)
    }
    return upsert(content, operation.name, operation.value)
  }
  if (operation.type === 'add') {
    if (!isValidEnvName(operation.name) || operation.name.startsWith('DOTENV_PUBLIC_KEY')) {
      throw new EnvEditorError('INVALID_SYNTAX', 'That variable name is not allowed.')
    }
    if (current.parsed[operation.name]) {
      throw new EnvEditorError('DUPLICATE_KEYS', `${operation.name} already exists.`)
    }
    return upsert(content, operation.name, operation.value)
  }
  if (!isValidEnvName(operation.nextName) || operation.nextName.startsWith('DOTENV_PUBLIC_KEY')) {
    throw new EnvEditorError('INVALID_SYNTAX', 'That variable name is not allowed.')
  }
  const values = current.parsed[operation.name]
  if (!values) throw new EnvEditorError('NOT_FOUND', 'That variable is not in the file.')
  if (values.length > 1) {
    throw new EnvEditorError('DUPLICATE_KEYS', `${operation.name} is duplicated. Rename it in the raw editor.`)
  }
  if (current.parsed[operation.nextName]) {
    throw new EnvEditorError('DUPLICATE_KEYS', `${operation.nextName} already exists.`)
  }
  const escaped = operation.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`^([ \\t]*(?:export[ \\t]+)?)(${escaped})(?=[ \\t]*=)`, 'm')
  if (!pattern.test(content)) {
    throw new EnvEditorError(
      'INVALID_SYNTAX',
      'This variable cannot be renamed without changing formatting. Use the raw editor.',
    )
  }
  const next = content.replace(pattern, `$1${operation.nextName}`)
  const updated = parsedOf(next)
  if (
    updated.parsed[operation.name] ||
    JSON.stringify(updated.parsed[operation.nextName]) !== JSON.stringify(values)
  ) {
    throw new EnvEditorError(
      'INVALID_SYNTAX',
      'The rename would have changed more than the variable name. Use the raw editor.',
    )
  }
  return next
}

export function encryptionState(content: string): 'encrypted' | 'partial' | 'plain' | 'invalid' {
  try {
    const { parsed } = parsedOf(content)
    const keys = new Set<string>()
    let encryptedCount = 0
    let plainCount = 0
    for (const [name, values] of Object.entries(parsed)) {
      if (name.startsWith('DOTENV_PUBLIC_KEY')) {
        for (const value of values) keys.add(value.toLowerCase())
        continue
      }
      if (name.endsWith('_PLAIN')) continue
      for (const value of values) {
        if (encrypted(value)) encryptedCount += 1
        else plainCount += 1
      }
    }
    if (keys.size > 1) return 'invalid'
    if (encryptedCount > 0 && plainCount > 0) return 'partial'
    if (encryptedCount > 0) return 'encrypted'
    return 'plain'
  } catch {
    return 'invalid'
  }
}
