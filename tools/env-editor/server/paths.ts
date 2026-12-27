import fs from 'node:fs'
import path from 'node:path'
import { EnvEditorError } from './errors.ts'

export function normalizeRelative(input: string): string {
  if (typeof input !== 'string' || input.length === 0 || input.length > 500) {
    throw new EnvEditorError('PATH', 'That file path is not allowed.')
  }
  if (input.includes('\0')) throw new EnvEditorError('PATH', 'That file path is not allowed.')
  const slash = input.replace(/\\/g, '/')
  if (slash.startsWith('/') || /^[a-zA-Z]:/.test(slash)) {
    throw new EnvEditorError('PATH', 'Absolute paths are not allowed.')
  }
  const parts = slash.split('/')
  if (parts.some((part) => part === '' || part === '.' || part === '..')) {
    throw new EnvEditorError('PATH', 'That file path is not allowed.')
  }
  return parts.join('/')
}

export function realRoot(root: string): string {
  return fs.realpathSync(path.resolve(root))
}

export function isInsideRoot(root: string, candidate: string): boolean {
  const base = realRoot(root)
  const resolved = path.resolve(candidate)
  const relative = path.relative(base, resolved)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

export function resolveAuthorized(root: string, relativePath: string): string {
  const relative = normalizeRelative(relativePath)
  const base = realRoot(root)
  const abs = path.resolve(base, relative)
  if (!isInsideRoot(base, abs)) throw new EnvEditorError('PATH', 'That file path is not allowed.')
  return abs
}

export function assertRegularFileInside(root: string, abs: string): void {
  if (!isInsideRoot(root, abs)) throw new EnvEditorError('PATH', 'That file path is not allowed.')
  let listed: fs.Stats
  try {
    listed = fs.lstatSync(abs)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') throw new EnvEditorError('NOT_FOUND', 'The environment file no longer exists.')
    if (code === 'EACCES' || code === 'EPERM') {
      throw new EnvEditorError('PERMISSION', 'The environment file cannot be read.')
    }
    throw new EnvEditorError('PERMISSION', 'The environment file cannot be read.')
  }
  if (listed.isSymbolicLink()) {
    let target = abs
    try {
      target = fs.realpathSync(abs)
    } catch {
      target = abs
    }
    if (!isInsideRoot(root, target)) {
      throw new EnvEditorError('SYMLINK', 'That path points outside the project and was not opened.')
    }
    throw new EnvEditorError('SYMLINK', 'Symbolic links are not opened or saved by this editor.')
  }
  if (!listed.isFile()) throw new EnvEditorError('NOT_A_FILE', 'That path is not an environment file.')
}
