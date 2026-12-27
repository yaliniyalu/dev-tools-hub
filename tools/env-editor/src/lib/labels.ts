const ENVIRONMENT_ORDER = ['production', 'development', 'staging', 'test', 'local', 'default']

export function groupLabel(directory: string): string {
  const base = directory === '.' || directory === '' ? 'workspace' : (directory.split('/').pop() ?? directory)
  if (base.toLowerCase() === 'api') return 'API'
  return base.replace(/[-_]+/g, ' ').replace(/\b\p{L}/gu, (char) => char.toUpperCase())
}

export function environmentName(filename: string): string {
  const match = /^\.env(?:\.([^.]+))?/.exec(filename)
  if (!match?.[1]) return 'default'
  return match[1]
}

export function environmentRank(environment: string): number {
  const index = ENVIRONMENT_ORDER.indexOf(environment)
  return index === -1 ? ENVIRONMENT_ORDER.length : index
}

export function formatFingerprint(fingerprint: string | null): string {
  if (!fingerprint) return 'none'
  return fingerprint.replace(/(.{4})/g, '$1 ').trim()
}
