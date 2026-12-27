import type { ChangeSummary, DocumentOperation, EnvEntry, EnvFileSummary } from '../lib/types.ts'

let token = ''

export function setSessionToken(value: string) {
  token = value
}

export function sessionToken(): string {
  return token
}

export async function api<T>(path: string, body?: unknown, method?: 'GET' | 'POST'): Promise<T> {
  const verb = method ?? (body === undefined ? 'GET' : 'POST')
  const response = await fetch(path, {
    method: verb,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(verb === 'POST' ? { 'Content-Type': 'application/json' } : {}),
    },
    body: verb === 'POST' ? JSON.stringify(body ?? {}) : undefined,
    cache: 'no-store',
  })
  let payload: { error?: string; code?: string } = {}
  try {
    payload = await response.json() as { error?: string; code?: string }
  } catch {
    payload = {}
  }
  if (!response.ok) {
    throw new ApiError(response.status, payload.code ?? 'SAVE_FAILED', payload.error ?? 'The request failed.')
  }
  return payload as T
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export interface MetaResponse {
  workspaceName: string
  workspacePath: string
  idleMs: number
  initialFile: string | null
  dotenvxVersion: string
}

export interface UnlockResponse {
  content: string
  readOnly: boolean
  baseHash: string
  entries: EnvEntry[]
  safe: boolean
  duplicates: string[]
}

export interface SaveResponse {
  ok: boolean
  unchanged: boolean
  baseHash: string
}

export type { ChangeSummary, DocumentOperation, EnvEntry, EnvFileSummary }
