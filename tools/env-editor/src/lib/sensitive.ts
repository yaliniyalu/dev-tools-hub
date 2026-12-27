const SENSITIVE_WORD =
  /(?:password|passwd|secret|token|private|credential|auth|jwt|session|cookie|apikey|api[-_]?key|access[-_]?key|client[-_]?secret|dsn|database[-_]?url|smtp|bearer)/i
const KEY_SUFFIX = /(?:^|_)(?:key|secret|token|password|pwd)$/i

export function isSensitiveName(name: string): boolean {
  if (name.startsWith('DOTENV_PUBLIC_KEY')) return false
  return SENSITIVE_WORD.test(name) || KEY_SUFFIX.test(name)
}

export function isValidEnvName(name: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)
}
