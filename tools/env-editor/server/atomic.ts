import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { EnvEditorError } from './errors.ts'

export function hashBuffer(content: Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex')
}

export function atomicReplace(destination: string, content: string | Buffer): void {
  const stat = fs.statSync(destination)
  const mode = stat.mode
  const temporary = path.join(
    path.dirname(destination),
    `.__env-editor-${crypto.randomBytes(12).toString('hex')}.tmp`,
  )
  const payload = typeof content === 'string' ? Buffer.from(content, 'utf8') : content
  const fd = fs.openSync(temporary, 'w', mode)
  try {
    fs.writeFileSync(fd, payload)
    fs.fsyncSync(fd)
  } catch (error) {
    fs.closeSync(fd)
    fs.rmSync(temporary, { force: true })
    throw error
  }
  fs.closeSync(fd)
  try {
    fs.chmodSync(temporary, mode)
  } catch {
    // Windows only honors a subset of permission bits. The original mode is still applied again after replace.
  }
  try {
    fs.renameSync(temporary, destination)
  } catch (error) {
    fs.rmSync(temporary, { force: true })
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'EACCES' || code === 'EPERM') {
      throw new EnvEditorError('PERMISSION', 'The environment file could not be replaced.')
    }
    throw new EnvEditorError('SAVE_FAILED', 'The encrypted file could not be replaced. The original file was left unchanged.')
  }
  try {
    fs.chmodSync(destination, mode)
  } catch {
    // The encrypted bytes are already in place. Permission restoration is best-effort on Windows.
  }
  if (process.platform !== 'win32') {
    const directory = fs.openSync(path.dirname(destination), 'r')
    try {
      fs.fsyncSync(directory)
    } finally {
      fs.closeSync(directory)
    }
  }
}
