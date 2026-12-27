import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import { hashBuffer } from '../server/atomic.ts'
import { authed, fixtureSource, makeKey, removeTree, startTestServer, tempRoot, writeEncrypted } from './helpers.ts'

async function project() {
  const root = tempRoot()
  const logs: string[] = []
  const primary = makeKey()
  const secondary = makeKey()
  const abs = writeEncrypted(root, 'api/.env.production', fixtureSource(primary.publicKey, 'HELLO=fixture-hello # keep\nAPI_TOKEN=fixture-token'), primary.publicKey)
  writeEncrypted(root, 'web-tenant/.env.production', fixtureSource(secondary.publicKey, 'HELLO=other-app'), secondary.publicKey)
  const server = await startTestServer(root, 60_000, logs)
  return { root, logs, primary, secondary, abs, server }
}

test('rejects missing credentials, bad origins, bad hosts, and path escape', async () => {
  const ctx = await project()
  try {
    const missing = await fetch(new URL('/api/files', ctx.server.url))
    assert.equal(missing.status, 401)
    const omittedOrigin = await fetch(new URL('/api/files', ctx.server.url), {
      headers: { Authorization: `Bearer ${ctx.server.token}` },
    })
    assert.equal(omittedOrigin.status, 200)
    const localhost = await new Promise<number>((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: ctx.server.port,
        path: '/api/files',
        headers: {
          host: `localhost:${ctx.server.port}`,
          authorization: `Bearer ${ctx.server.token}`,
          origin: `http://localhost:${ctx.server.port}`,
        },
      }, (response) => {
        response.resume()
        resolve(response.statusCode ?? 0)
      })
      req.on('error', reject)
      req.end()
    })
    assert.equal(localhost, 200)
    const evil = await fetch(new URL('/api/files', ctx.server.url), {
      headers: { Authorization: `Bearer ${ctx.server.token}`, Origin: 'http://evil.example' },
    })
    assert.equal(evil.status, 403)
    const hostStatus = await new Promise<number>((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: ctx.server.port,
        path: '/api/files',
        headers: {
          host: 'evil.example',
          authorization: `Bearer ${ctx.server.token}`,
          origin: ctx.server.url.replace(/\/$/, ''),
        },
      }, (response) => {
        response.resume()
        resolve(response.statusCode ?? 0)
      })
      req.on('error', reject)
      req.end()
    })
    assert.equal(hostStatus, 403)
    const escaped = await authed(ctx.server, '/api/files/unlock', { path: '../secret.env', privateKey: ctx.primary.privateKey })
    assert.equal(escaped.status, 404)
    const traversal = await authed(ctx.server, '/api/files/unlock', { path: 'api/../../secret.env', privateKey: ctx.primary.privateKey })
    assert.notEqual(traversal.status, 200)
    const outside = path.join(path.dirname(ctx.root), 'secret.env')
    fs.writeFileSync(outside, 'TOP-SECRET-OUTSIDE')
    try {
      fs.symlinkSync(outside, path.join(ctx.root, 'linked.env.production'), 'file')
      const listed = await authed(ctx.server, '/api/files')
      assert.equal(JSON.stringify(listed.json).includes('linked.env.production'), false)
      assert.equal(JSON.stringify(listed.json).includes('TOP-SECRET-OUTSIDE'), false)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'EPERM' && code !== 'EACCES') throw error
    } finally {
      fs.rmSync(outside, { force: true })
    }
    const headers = await authed(ctx.server, '/api/files')
    assert.equal(headers.headers.get('cache-control'), 'no-store')
    assert.match(headers.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/)
    assert.equal(headers.headers.get('x-content-type-options'), 'nosniff')
  } finally {
    await ctx.server.close()
    removeTree(ctx.root)
  }
})

test('unlocks each file with its own key and leaves the original untouched on failure', async () => {
  const ctx = await project()
  try {
    const before = fs.readFileSync(ctx.abs)
    const wrong = await authed(ctx.server, '/api/files/unlock', {
      path: 'api/.env.production',
      privateKey: ctx.secondary.privateKey,
    })
    assert.equal(wrong.status, 400)
    assert.deepEqual(fs.readFileSync(ctx.abs), before)
    const cross = await authed(ctx.server, '/api/files/unlock', {
      path: 'web-tenant/.env.production',
      privateKey: ctx.primary.privateKey,
    })
    assert.equal(cross.status, 400)
    const opened = await authed(ctx.server, '/api/files/unlock', {
      path: 'api/.env.production',
      privateKey: ctx.primary.privateKey,
    })
    assert.equal(opened.status, 200)
    const body = opened.json as { content: string; baseHash: string }
    assert.match(body.content, /fixture-hello/)
    assert.equal(body.baseHash, hashBuffer(before))
    assert.equal(ctx.logs.join('\n').includes(ctx.primary.privateKey), false)
    assert.equal(ctx.logs.join('\n').includes('fixture-token'), false)
    const listed = await authed(ctx.server, '/api/files')
    assert.equal(JSON.stringify(listed.json).includes('fixture-token'), false)
  } finally {
    await ctx.server.close()
    removeTree(ctx.root)
  }
})

test('saves encrypted content, detects external edits, and preserves the file when verification cannot finish', async () => {
  const ctx = await project()
  try {
    const opened = await authed(ctx.server, '/api/files/unlock', {
      path: 'api/.env.production',
      privateKey: ctx.primary.privateKey,
    })
    const body = opened.json as { content: string; baseHash: string }
    const edited = body.content.replace('fixture-hello', 'fixture-edited')
    fs.appendFileSync(ctx.abs, '\nEXTRA=1\n')
    const conflict = await authed(ctx.server, '/api/files/save', {
      path: 'api/.env.production',
      privateKey: ctx.primary.privateKey,
      content: edited,
      baseHash: body.baseHash,
    })
    assert.equal(conflict.status, 409)
    assert.match(fs.readFileSync(ctx.abs, 'utf8'), /EXTRA=1/)
    assert.doesNotMatch(fs.readFileSync(ctx.abs, 'utf8'), /fixture-edited/)
    const restored = fs.readFileSync(ctx.abs, 'utf8').replace(/\nEXTRA=1\n$/, '\n')
    fs.writeFileSync(ctx.abs, restored)
    const duplicate = `${edited}\nHELLO=again\n`
    const blocked = await authed(ctx.server, '/api/files/save', {
      path: 'api/.env.production',
      privateKey: ctx.primary.privateKey,
      content: duplicate,
      baseHash: hashBuffer(fs.readFileSync(ctx.abs)),
    })
    assert.equal(blocked.status, 400)
    assert.equal(fs.readdirSync(path.dirname(ctx.abs)).some((name) => name.includes('__env-editor')), false)
    const saved = await authed(ctx.server, '/api/files/save', {
      path: 'api/.env.production',
      privateKey: ctx.primary.privateKey,
      content: edited,
      baseHash: hashBuffer(fs.readFileSync(ctx.abs)),
    })
    assert.equal(saved.status, 200)
    const disk = fs.readFileSync(ctx.abs, 'utf8')
    assert.match(disk, new RegExp(ctx.primary.publicKey))
    assert.doesNotMatch(disk, /fixture-edited/)
    assert.match(disk, /# keep/)
    assert.equal(ctx.logs.join('\n').includes('fixture-edited'), false)
  } finally {
    await ctx.server.close()
    removeTree(ctx.root)
  }
})

test('expires the session after inactivity', async () => {
  const root = tempRoot()
  try {
    const server = await startTestServer(root, 200)
    await new Promise((resolve) => setTimeout(resolve, 350))
    const response = await authed(server, '/api/files')
    assert.equal(response.status, 401)
    const body = response.json as { code?: string }
    assert.equal(body.code, 'SESSION_EXPIRED')
    await server.close()
  } finally {
    removeTree(root)
  }
})
