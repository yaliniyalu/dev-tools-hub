export interface SourceMarker {
  line: number
  message: string
}

export interface SourceAnalysis {
  duplicates: Array<{ name: string; lines: number[] }>
  errors: SourceMarker[]
}

export function analyzeSource(content: string): SourceAnalysis {
  const errors: SourceMarker[] = []
  const keys = new Map<string, number[]>()
  const lines = content.split(/\r?\n/)
  let openQuote = false

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    if (openQuote) {
      if (countUnescapedQuotes(line) % 2 === 1) openQuote = false
      continue
    }

    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    const match = /^[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=(.*)$/.exec(line)
    if (!match) {
      errors.push({ line: index + 1, message: 'This line is not a valid assignment.' })
      continue
    }

    const name = match[1] ?? ''
    const rawValue = match[2] ?? ''
    const seen = keys.get(name) ?? []
    seen.push(index + 1)
    keys.set(name, seen)

    const value = rawValue.trim()
    if (value.startsWith('"') && countUnescapedQuotes(value) % 2 === 1) openQuote = true
    if (value.startsWith("'") && !value.endsWith("'")) {
      errors.push({ line: index + 1, message: 'Unclosed quote.' })
    }
  }

  if (openQuote) errors.push({ line: Math.max(lines.length, 1), message: 'Unclosed quote.' })

  const duplicates = [...keys.entries()]
    .filter(([, lineNumbers]) => lineNumbers.length > 1)
    .map(([name, lineNumbers]) => ({ name, lines: lineNumbers }))

  return { duplicates, errors }
}

function countUnescapedQuotes(value: string): number {
  let count = 0
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === '\\') {
      index += 1
      continue
    }
    if (value[index] === '"') count += 1
  }
  return count
}

export function navigationBlocked(dirty: boolean, confirmed: boolean): boolean {
  return dirty && !confirmed
}
