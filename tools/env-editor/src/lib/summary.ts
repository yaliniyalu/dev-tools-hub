import { isSensitiveName } from './sensitive.ts'
import type { ChangeSummary, DiffLine } from './types.ts'

export interface ParsedAssignments {
  parsed: Record<string, string[]>
}

export function summarizeChanges(
  before: ParsedAssignments,
  after: ParsedAssignments,
  beforeText: string,
  afterText: string,
  reveal: boolean,
  extraMasked: readonly string[],
): ChangeSummary {
  const left = meaningful(before.parsed)
  const right = meaningful(after.parsed)
  const masked = new Set(extraMasked)
  const names = new Set([...Object.keys(left), ...Object.keys(right)])
  let added = 0
  let updated = 0
  let removed = 0
  const diff: DiffLine[] = []

  for (const name of names) {
    const previous = left[name]
    const next = right[name]
    const hide = masked.has(name) || (!reveal && isSensitiveName(name))
    if (!previous && next) {
      added += 1
      diff.push({ kind: 'add', text: formatLine(name, next, hide) })
    } else if (previous && !next) {
      removed += 1
      diff.push({ kind: 'del', text: formatLine(name, previous, hide) })
    } else if (JSON.stringify(previous) !== JSON.stringify(next)) {
      updated += 1
      if (hide) {
        diff.push({ kind: 'change', text: `${name} value changed (hidden)` })
      } else {
        diff.push({ kind: 'del', text: formatLine(name, previous ?? [], false) })
        diff.push({ kind: 'add', text: formatLine(name, next ?? [], false) })
      }
    }
  }

  const formattingChanged = beforeText !== afterText && added === 0 && updated === 0 && removed === 0
  return {
    added,
    updated,
    removed,
    formattingChanged,
    unchanged: beforeText === afterText,
    blocked: null,
    diff,
  }
}

function meaningful(parsed: Record<string, string[]>): Record<string, string[]> {
  const result: Record<string, string[]> = {}
  for (const [name, values] of Object.entries(parsed)) {
    if (name.startsWith('DOTENV_PUBLIC_KEY')) continue
    result[name] = values
  }
  return result
}

function formatLine(name: string, values: string[], hide: boolean): string {
  const rendered = hide ? '(hidden)' : values.map(showValue).join(' | ')
  return `${name}=${rendered}`
}

function showValue(value: string): string {
  return value.replace(/\r/g, '\\r').replace(/\n/g, '\\n')
}
