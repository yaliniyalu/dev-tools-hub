import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { keypair } from '@dotenvx/primitives'
import { encryptSource } from '../server/envdoc.ts'
import { dotenvxCliPath } from '../server/version.ts'
import type { RunningServer } from '../server/server.ts'
import { startEditorServer } from '../server/server.ts'

export function tempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'env-editor-'))
}

export function writeEncrypted(root: string, relativePath: string, source: string, publicKey: string): string {
  const abs = path.join(root, ...relativePath.split('/'))
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, encryptSource(source, publicKey))
  return abs
}

export function fixtureSource(publicKey: string, body: string): string {
  return [
    '# header',
    `DOTENV_PUBLIC_KEY_PRODUCTION="${publicKey}" # -fk .env.keys`,
    '',
    '# group',
    body.trimEnd(),
    '',
  ].join('\n')
}

export function makeKey(): { privateKey: string; publicKey: string } {
  return keypair()
}

export async function startTestServer(root: string, idleMs = 60_000, logs: string[] = []) {
  return startEditorServer({
    root,
    port: 0,
    idleMs,
    handleSignals: false,
    exitOnClose: false,
    log: (line) => logs.push(line),
  })
}

export async function authed(server: RunningServer, pathname: string, body?: unknown, extra: Record<string, string> = {}) {
  const response = await fetch(new URL(pathname, server.url), {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${server.token}`,
      Origin: server.url.replace(/\/$/, ''),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...extra,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  let json: unknown = null
  try {
    json = JSON.parse(text) as unknown
  } catch {
    json = text
  }
  return { status: response.status, json, text, headers: response.headers }
}

export function isolatedEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { DOTENVX_NO_ARMOR: 'true' }
  for (const key of ['PATH', 'SystemRoot', 'PATHEXT', 'ComSpec', 'TEMP', 'TMP', 'WINDIR', 'HOME', 'USERPROFILE']) {
    const value = process.env[key]
    if (value) env[key] = value
  }
  return { ...env, ...extra }
}

export function runDotenvx(args: string[], cwd: string, env: NodeJS.ProcessEnv, input?: string) {
  return spawnSync(process.execPath, [dotenvxCliPath(), ...args], {
    cwd,
    env,
    input,
    encoding: 'utf8',
    timeout: 20_000,
  })
}

export function removeTree(root: string) {
  fs.rmSync(root, { recursive: true, force: true })
}
