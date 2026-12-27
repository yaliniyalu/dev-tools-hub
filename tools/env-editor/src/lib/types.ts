export interface EnvFileSummary {
  path: string
  name: string
  directory: string
  environment: string
  encryption: 'encrypted' | 'partial' | 'plain' | 'invalid'
  fingerprint: string | null
  publicKeyName: string | null
  variableCount: number | null
  exists: boolean
  prominent: boolean
  hash: string | null
  error?: string
}

export interface EnvEntry {
  name: string
  value: string
  comment: string | null
  duplicate: boolean
  sensitive: boolean
  plainKey: boolean
  validName: boolean
}

export interface DiffLine {
  kind: 'add' | 'del' | 'change'
  text: string
}

export interface ChangeSummary {
  added: number
  updated: number
  removed: number
  formattingChanged: boolean
  unchanged: boolean
  blocked: string | null
  diff: DiffLine[]
}

export type DocumentOperation =
  | { type: 'add'; name: string; value: string }
  | { type: 'set'; name: string; value: string }
  | { type: 'remove'; name: string }
  | { type: 'rename'; name: string; nextName: string }
