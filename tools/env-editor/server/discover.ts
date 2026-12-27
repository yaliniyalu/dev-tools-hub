import fs from 'node:fs'
import path from 'node:path'
import { scan } from '@dotenvx/primitives'
import { environmentName } from '../src/lib/labels.ts'
import type { EnvFileSummary } from '../src/lib/types.ts'
import { hashBuffer } from './atomic.ts'
import { encryptionState, fingerprintPublicKey, firstPublicKey } from './envdoc.ts'
import { isInsideRoot, realRoot } from './paths.ts'

const SKIP_DIRECTORIES = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.turbo',
  '.pnpm-store',
  'coverage',
  'release',
  'releases',
  'out',
  '.output',
  '.cache',
  '.adonisjs',
  'tmp',
  'temp',
  '.idea',
  '.vscode',
  '.cursor',
])

const MAX_FILE = 1_000_000

export function isSupportedEnvFile(name: string): boolean {
  if (name === '.env.keys' || name.startsWith('.env.keys')) return false
  if (name === '.env.vault' || name.startsWith('.env.vault')) return false
  if (!(name === '.env' || name.startsWith('.env.'))) return false
  const lower = name.toLowerCase()
  if (lower.includes('example') || lower.includes('template') || lower.includes('sample')) return false
  if (lower.endsWith('.dist')) return false
  return true
}

export function discoverEnvFiles(root: string): EnvFileSummary[] {
  const base = realRoot(root)
  const found: EnvFileSummary[] = []

  const walk = (directory: string) => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const abs = path.join(directory, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        if (SKIP_DIRECTORIES.has(entry.name)) continue
        if (!isInsideRoot(base, abs)) continue
        walk(abs)
        continue
      }
      if (!entry.isFile() || !isSupportedEnvFile(entry.name)) continue
      const relative = path.relative(base, abs).split(path.sep).join('/')
      found.push(inspectFile(abs, relative))
    }
  }

  walk(base)
  return found
}

function inspectFile(abs: string, relative: string): EnvFileSummary {
  const name = path.posix.basename(relative)
  const directory = path.posix.dirname(relative)
  const summary: EnvFileSummary = {
    path: relative,
    name,
    directory,
    environment: environmentName(name),
    encryption: 'invalid',
    fingerprint: null,
    publicKeyName: null,
    variableCount: null,
    exists: true,
    prominent: name === '.env.production',
    hash: null,
  }
  try {
    const bytes = fs.readFileSync(abs)
    summary.hash = hashBuffer(bytes)
    if (bytes.length > MAX_FILE) {
      summary.error = 'This file is too large to open in the editor.'
      return summary
    }
    const source = bytes.toString('utf8')
    let parsed: ReturnType<typeof scan>
    try {
      parsed = scan(source)
    } catch {
      summary.error = 'This file is not valid dotenv syntax.'
      return summary
    }
    let variables = 0
    for (const [key, values] of Object.entries(parsed.parsed)) {
      if (key.startsWith('DOTENV_PUBLIC_KEY')) continue
      variables += values.length
    }
    const publicKey = firstPublicKey(source)
    summary.variableCount = variables
    summary.publicKeyName = publicKey?.name ?? null
    summary.fingerprint = publicKey ? fingerprintPublicKey(publicKey.value) : null
    summary.encryption = encryptionState(source)
    if (summary.encryption === 'invalid' && !summary.error) {
      summary.error = publicKey
        ? 'This file has an unsupported encryption layout.'
        : 'This file has no dotenvx public key.'
    }
    if (summary.encryption === 'plain' && !publicKey) {
      summary.error = 'This file has no dotenvx public key. A new key pair will not be created.'
    }
    return summary
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    summary.error = code === 'EACCES' || code === 'EPERM'
      ? 'This file cannot be read.'
      : 'This file could not be inspected.'
    return summary
  }
}
