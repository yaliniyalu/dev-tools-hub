import { createRequire } from 'node:module'
import { EnvEditorError } from './errors.ts'

const require = createRequire(import.meta.url)

export function isSupportedVersion(version: string): boolean {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version)
  if (!match) return false
  const major = Number(match[1])
  const minor = Number(match[2])
  return major === 2 && minor >= 38
}

export function dotenvxVersion(): string {
  try {
    const pkg = require('@dotenvx/dotenvx/package.json') as { version?: string }
    if (!pkg.version) throw new Error('missing version')
    return pkg.version
  } catch {
    throw new EnvEditorError(
      'MISSING_DOTENVX',
      'dotenvx is not installed. Install the env-editor dependencies and try again.',
    )
  }
}

export function dotenvxCliPath(): string {
  const pkgJson = require.resolve('@dotenvx/dotenvx/package.json')
  return pkgJson.replace(/package\.json$/, 'src/cli/dotenvx.js')
}

export function assertDotenvxSupported(): string {
  const version = dotenvxVersion()
  if (!isSupportedVersion(version)) {
    throw new EnvEditorError(
      'UNSUPPORTED_DOTENVX',
      `dotenvx ${version} is not supported. This editor requires @dotenvx/dotenvx 2.38.x so saved files stay compatible with the existing decrypt command.`,
    )
  }
  return version
}
