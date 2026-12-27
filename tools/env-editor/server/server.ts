import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { atomicReplace, hashBuffer } from './atomic.ts'
import { discoverEnvFiles } from './discover.ts'
import {
  applyOperation,
  changeSummary,
  decryptSource,
  encryptionState,
  listEntries,
  prepareEncrypted,
} from './envdoc.ts'
import { EnvEditorError, statusFor } from './errors.ts'
import { assertRegularFileInside, resolveAuthorized } from './paths.ts'
import type { DocumentOperation } from '../src/lib/types.ts'
import { assertDotenvxSupported } from './version.ts'

const MAX_BODY = 1_500_000

export interface ServerOptions {
  root: string
  port?: number
  idleMs?: number
  initialFile?: string
  distDir?: string
  handleSignals?: boolean
  exitOnClose?: boolean
  log?: (line: string) => void
}

export interface RunningServer {
  url: string
  port: number
  token: string
  close: () => Promise<void>
}

interface RequestContext {
  req: http.IncomingMessage
  res: http.ServerResponse
  url: URL
  body: unknown
}

export async function startEditorServer(options: ServerOptions): Promise<RunningServer> {
  const version = assertDotenvxSupported()
  const root = path.resolve(options.root)
  const idleMs = options.idleMs ?? 10 * 60 * 1000
  const token = crypto.randomBytes(32).toString('hex')
  const log = options.log ?? ((line: string) => {
    process.stdout.write(`${line}\n`)
  })
  let lastActivity = Date.now()
  let closed = false

  const touch = () => {
    lastActivity = Date.now()
  }

  const authorizedFile = (relativePath: string) => {
    const relative = typeof relativePath === 'string' ? relativePath : ''
    const known = new Set(discoverEnvFiles(root).map((file) => file.path))
    if (!known.has(relative)) throw new EnvEditorError('NOT_FOUND', 'That environment file is not available in this session.')
    const abs = resolveAuthorized(root, relative)
    assertRegularFileInside(root, abs)
    return { relative, abs }
  }

  const readOriginal = (abs: string) => {
    const bytes = fs.readFileSync(abs)
    if (bytes.length > 1_000_000) throw new EnvEditorError('TOO_LARGE', 'The environment file is too large to edit here.')
    return bytes
  }

  const server = http.createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => {
      const editorError = error instanceof EnvEditorError
        ? error
        : new EnvEditorError('SAVE_FAILED', 'The request could not be completed.')
      if (!(error instanceof EnvEditorError)) log('request failed')
      sendJson(res, statusFor(editorError.code), { error: editorError.message, code: editorError.code })
    })
  })

  async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
    applySecurityHeaders(res)
    if (closed) {
      sendJson(res, 401, { error: 'This session has ended.', code: 'SESSION_EXPIRED' })
      return
    }
    const host = req.headers.host
    const port = serverAddress(server).port
    if (!isLoopbackHost(host, port)) {
      sendJson(res, 403, { error: 'This editor only accepts local requests.', code: 'FORBIDDEN' })
      return
    }
    if (req.headers['x-forwarded-host'] || req.headers['x-forwarded-proto']) {
      sendJson(res, 403, { error: 'Forwarded requests are not accepted.', code: 'FORBIDDEN' })
      return
    }
    const origin = headerValue(req.headers.origin)
    if (!isAllowedOrigin(origin, port)) {
      sendJson(res, 403, { error: 'The request origin was rejected.', code: 'FORBIDDEN' })
      return
    }
    const fetchSite = headerValue(req.headers['sec-fetch-site'])
    if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
      sendJson(res, 403, { error: 'Cross-site requests are not accepted.', code: 'FORBIDDEN' })
      return
    }

    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`)
    if (req.method === 'OPTIONS') {
      sendJson(res, 403, { error: 'This method is not available.', code: 'FORBIDDEN' })
      return
    }
    if (url.pathname === '/session.js' && req.method === 'GET') {
      const body = `window.__ENV_EDITOR__=${JSON.stringify({ token })};`
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
      res.end(body)
      return
    }
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(res, 405, { error: 'This method is not available.', code: 'FORBIDDEN' })
        return
      }
      const here = path.dirname(fileURLToPath(import.meta.url))
      serveStatic(res, options.distDir ?? path.resolve(here, '../dist'), url.pathname)
      return
    }

    if (!authorizedToken(req, token)) {
      sendJson(res, 401, { error: 'This session is not authorized.', code: 'UNAUTHORIZED' })
      return
    }
    const idleExpired = Date.now() - lastActivity > idleMs
    if (idleExpired && url.pathname !== '/api/session/close') {
      sendJson(res, 401, { error: 'The session expired after a period of inactivity.', code: 'SESSION_EXPIRED' })
      return
    }
    touch()

    const body = req.method === 'GET' || req.method === 'HEAD' ? null : await readBody(req)
    const ctx: RequestContext = { req, res, url, body }
    if (url.pathname === '/api/meta' && req.method === 'GET') {
      sendJson(res, 200, {
        workspaceName: path.basename(root),
        workspacePath: root,
        idleMs,
        initialFile: options.initialFile ?? null,
        dotenvxVersion: version,
      })
      return
    }
    if (url.pathname === '/api/files' && req.method === 'GET') {
      sendJson(res, 200, { files: discoverEnvFiles(root) })
      return
    }
    if (url.pathname === '/api/session/heartbeat' && req.method === 'POST') {
      sendJson(res, 200, { ok: true })
      return
    }
    if (url.pathname === '/api/session/close' && req.method === 'POST') {
      sendJson(res, 200, { ok: true })
      setTimeout(() => {
        void shutdown(0, options.exitOnClose === true)
      }, 40)
      return
    }
    if (url.pathname === '/api/files/unlock' && req.method === 'POST') {
      const payload = objectBody(body)
      const { abs } = authorizedFile(stringField(payload, 'path'))
      const bytes = readOriginal(abs)
      const source = bytes.toString('utf8')
      let content = source
      let readOnly = false
      try {
        content = decryptSource(source, typeof payload.privateKey === 'string' ? payload.privateKey : '')
      } catch (error) {
        if (error instanceof EnvEditorError && error.code === 'MISSING_PUBLIC_KEY' && encryptionState(source) === 'plain') {
          readOnly = true
        } else {
          throw error
        }
      }
      const listed = listEntries(content)
      sendJson(res, 200, {
        content,
        readOnly,
        baseHash: hashBuffer(bytes),
        entries: listed.entries,
        safe: listed.safe,
        duplicates: listed.duplicates,
      })
      return
    }
    if (url.pathname === '/api/files/preview' && req.method === 'POST') {
      const payload = objectBody(body)
      const { abs } = authorizedFile(stringField(payload, 'path'))
      const bytes = readOriginal(abs)
      const summary = changeSummary(
        bytes.toString('utf8'),
        stringField(payload, 'content'),
        stringField(payload, 'privateKey'),
        payload.reveal === true,
        Array.isArray(payload.maskedNames) ? payload.maskedNames.filter((item): item is string => typeof item === 'string') : [],
      )
      sendJson(res, 200, summary)
      return
    }
    if (url.pathname === '/api/files/save' && req.method === 'POST') {
      const payload = objectBody(body)
      const { abs } = authorizedFile(stringField(payload, 'path'))
      const baseHash = stringField(payload, 'baseHash')
      const before = readOriginal(abs)
      if (hashBuffer(before) !== baseHash) {
        throw new EnvEditorError(
          'EXTERNAL_CHANGE',
          'The file changed on disk after it was opened. Reload it before saving. Nothing was written.',
        )
      }
      const prepared = prepareEncrypted(before.toString('utf8'), stringField(payload, 'content'), stringField(payload, 'privateKey'))
      if (prepared.unchanged) {
        sendJson(res, 200, { ok: true, unchanged: true, baseHash })
        return
      }
      const temporaryCheck = readOriginal(abs)
      if (hashBuffer(temporaryCheck) !== baseHash) {
        throw new EnvEditorError(
          'EXTERNAL_CHANGE',
          'The file changed on disk after it was opened. Reload it before saving. Nothing was written.',
        )
      }
      try {
        atomicReplace(abs, prepared.output)
      } catch (error) {
        if (error instanceof EnvEditorError) throw error
        const code = (error as NodeJS.ErrnoException).code
        if (code === 'EACCES' || code === 'EPERM') {
          throw new EnvEditorError('PERMISSION', 'The environment file could not be replaced.')
        }
        throw new EnvEditorError('SAVE_FAILED', 'The encrypted file could not be saved. The original file was left unchanged.')
      }
      const saved = readOriginal(abs)
      sendJson(res, 200, { ok: true, unchanged: false, baseHash: hashBuffer(saved) })
      return
    }
    if (url.pathname === '/api/document/entries' && req.method === 'POST') {
      const payload = objectBody(body)
      sendJson(res, 200, listEntries(stringField(payload, 'content')))
      return
    }
    if (url.pathname === '/api/document/apply' && req.method === 'POST') {
      const payload = objectBody(body)
      const operation = payload.operation
      if (!isOperation(operation)) throw new EnvEditorError('INVALID_SYNTAX', 'That edit could not be applied.')
      const content = applyOperation(stringField(payload, 'content'), operation)
      sendJson(res, 200, { content, ...listEntries(content) })
      return
    }
    sendJson(res, 404, { error: 'That action is not available.', code: 'NOT_FOUND' })
    void ctx
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port ?? 0, '127.0.0.1', () => resolve())
  })

  const address = serverAddress(server)
  if (address.address !== '127.0.0.1') {
    server.close()
    throw new EnvEditorError('SAVE_FAILED', 'The editor refused to bind to a non-local address.')
  }
  const url = `http://127.0.0.1:${address.port}/`
  log(`Environment editor listening on ${url} (dotenvx ${version})`)

  const shutdown = async (exitCode: number, exitProcess: boolean) => {
    if (closed) return
    closed = true
    await new Promise<void>((resolve) => server.close(() => resolve()))
    log('Environment editor stopped')
    if (exitProcess) process.exit(exitCode)
  }

  if (options.handleSignals) {
    const stop = () => {
      void shutdown(0, true)
    }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  }

  return {
    url,
    port: address.port,
    token,
    close: () => shutdown(0, false),
  }
}

function isLoopbackHost(host: string | undefined, port: number): boolean {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}` || host === `[::1]:${port}`
}

function isAllowedOrigin(origin: string | undefined, port: number): boolean {
  // Same-origin document loads and some embedded browsers omit Origin.
  // A foreign page cannot omit it on a fetch, and it still needs the session token.
  if (!origin || origin === 'null') return true
  return origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}` || origin === `http://[::1]:${port}`
}

function serverAddress(server: http.Server): { address: string; port: number } {
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new EnvEditorError('SAVE_FAILED', 'The local server did not start.')
  }
  return { address: address.address, port: address.port }
}

function applySecurityHeaders(res: http.ServerResponse) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Pragma', 'no-cache')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'; frame-src 'none'",
  )
}

function authorizedToken(req: http.IncomingMessage, token: string): boolean {
  const header = headerValue(req.headers.authorization)
  if (!header?.startsWith('Bearer ')) return false
  const presented = header.slice('Bearer '.length)
  const left = crypto.createHash('sha256').update(presented).digest()
  const right = crypto.createHash('sha256').update(token).digest()
  return crypto.timingSafeEqual(left, right)
}

function headerValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0]
  return value
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown) {
  if (res.headersSent || res.writableEnded) return
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(payload))
}

function readBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new EnvEditorError('TOO_LARGE', 'The request was too large.'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve(null)
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown)
      } catch {
        reject(new EnvEditorError('INVALID_SYNTAX', 'The request could not be read.'))
      }
    })
    req.on('error', () => reject(new EnvEditorError('SAVE_FAILED', 'The request could not be read.')))
  })
}

function objectBody(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new EnvEditorError('INVALID_SYNTAX', 'The request could not be read.')
  }
  return body as Record<string, unknown>
}

function stringField(body: Record<string, unknown>, key: string): string {
  const value = body[key]
  if (typeof value !== 'string') throw new EnvEditorError('INVALID_SYNTAX', 'The request could not be read.')
  return value
}

function isOperation(value: unknown): value is DocumentOperation {
  if (!value || typeof value !== 'object') return false
  const operation = value as Record<string, unknown>
  if (operation.type === 'remove') return typeof operation.name === 'string'
  if (operation.type === 'set' || operation.type === 'add') {
    return typeof operation.name === 'string' && typeof operation.value === 'string'
  }
  if (operation.type === 'rename') return typeof operation.name === 'string' && typeof operation.nextName === 'string'
  return false
}

function serveStatic(res: http.ServerResponse, distDir: string, pathname: string) {
  const root = path.resolve(distDir)
  const requested = pathname === '/' ? '/index.html' : pathname
  const decoded = decodeURIComponent(requested)
  if (decoded.includes('\0') || decoded.includes('..')) {
    sendJson(res, 404, { error: 'Not found.', code: 'NOT_FOUND' })
    return
  }
  const abs = path.resolve(root, `.${decoded}`)
  const relative = path.relative(root, abs)
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    sendJson(res, 404, { error: 'Not found.', code: 'NOT_FOUND' })
    return
  }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    const index = path.join(root, 'index.html')
    if (!fs.existsSync(index)) {
      res.statusCode = 503
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.end('The editor interface has not been built yet.')
      return
    }
    res.statusCode = 200
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end(fs.readFileSync(index))
    return
  }
  res.statusCode = 200
  res.setHeader('Content-Type', contentType(abs))
  res.end(fs.readFileSync(abs))
}

function contentType(file: string): string {
  switch (path.extname(file)) {
    case '.html':
      return 'text/html; charset=utf-8'
    case '.js':
    case '.mjs':
      return 'text/javascript; charset=utf-8'
    case '.css':
      return 'text/css; charset=utf-8'
    case '.svg':
      return 'image/svg+xml'
    case '.woff':
      return 'font/woff'
    case '.woff2':
      return 'font/woff2'
    case '.ttf':
      return 'font/ttf'
    case '.json':
      return 'application/json; charset=utf-8'
    case '.png':
      return 'image/png'
    case '.ico':
      return 'image/x-icon'
    default:
      return 'application/octet-stream'
  }
}
