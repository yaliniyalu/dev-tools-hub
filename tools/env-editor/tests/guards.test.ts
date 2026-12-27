import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { analyzeSource, navigationBlocked } from '../src/lib/analyze.ts'
import { isSensitiveName } from '../src/lib/sensitive.ts'

test('blocks navigation while a file is dirty until the user confirms', () => {
  assert.equal(navigationBlocked(true, false), true)
  assert.equal(navigationBlocked(true, true), false)
  assert.equal(navigationBlocked(false, false), false)
})

test('flags duplicate variables and unclosed quotes', () => {
  const analysis = analyzeSource('A=1\nA=2\nB="unterminated\n')
  assert.equal(analysis.duplicates[0]?.name, 'A')
  assert.equal(analysis.errors.length > 0, true)
})

test('treats tokens and private material as sensitive names', () => {
  assert.equal(isSensitiveName('API_TOKEN'), true)
  assert.equal(isSensitiveName('APP_KEY'), true)
  assert.equal(isSensitiveName('PG_PASSWORD'), true)
  assert.equal(isSensitiveName('PORT'), false)
  assert.equal(isSensitiveName('DOTENV_PUBLIC_KEY_PRODUCTION'), false)
})

test('application source does not persist secrets in browser storage', () => {
  const roots = [
    path.resolve(import.meta.dirname, '../src'),
    path.resolve(import.meta.dirname, '../server'),
  ]
  const forbidden = [/localStorage/, /sessionStorage/, /indexedDB/, /document\.cookie/, /serviceWorker\.register/]
  for (const root of roots) {
    for (const file of walk(root)) {
      const source = fs.readFileSync(file, 'utf8')
      for (const pattern of forbidden) assert.doesNotMatch(source, pattern, file)
    }
  }
})

function walk(directory: string): string[] {
  const files: string[] = []
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const abs = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...walk(abs))
    else if (/\.(ts|vue|css|mjs)$/.test(entry.name)) files.push(abs)
  }
  return files
}
