import JSON5 from 'json5'

type ScanState = {
  unterminatedString: boolean
  openStack: Array<'{' | '['>
}

function scanStructure(input: string): ScanState {
  let inString = false
  let escape = false
  const stack: Array<'{' | '['> = []
  const len = input.length

  for (let i = 0; i < len; i++) {
    const ch = input[i]

    if (inString) {
      if (escape) {
        escape = false
      } else if (ch === '\\') {
        escape = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }

    if (ch === '"') {
      inString = true
    } else if (ch === '{') {
      stack.push('{')
    } else if (ch === '[') {
      stack.push('[')
    } else if (ch === '}') {
      const idx = stack.lastIndexOf('{')
      if (idx !== -1) stack.splice(idx, 1)
    } else if (ch === ']') {
      const idx = stack.lastIndexOf('[')
      if (idx !== -1) stack.splice(idx, 1)
    }
  }

  return {
    unterminatedString: inString,
    openStack: stack,
  }
}

export type StructuralFixResult = {
  fixed: string
  lossy: boolean
}

/**
 * "Bare literal + stray quote" pattern: `: 98.5"` followed by `}`, `,`, `]`, or EOF.
 * Strong signal that the user missed the string's opening quote.
 */
const BARE_LITERAL_PATTERN =
  /:\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|true|false|null)\s*"(?=[\s,\]}]|$)/

function tryAddMissingOpeningQuote(input: string): string | null {
  const m = input.match(BARE_LITERAL_PATTERN)
  if (!m || m[1] === undefined) return null
  const literal = m[1]
  const literalStart = m.index + m[0].indexOf(literal)
  return input.slice(0, literalStart) + '"' + input.slice(literalStart)
}

function tryInsertMissingSeparator(input: string): string | null {
  let pos = -1
  try {
    JSON.parse(input)
    return null
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    const posMatch = message.match(/at position (\d+)/i)
    if (posMatch) {
      pos = Number(posMatch[1])
    }
  }

  if (pos <= 0 || pos >= input.length) {
    return null
  }

  const before = input.slice(0, pos)
  const after = input.slice(pos)
  const lastChar = input[pos - 1]
  const nextChar = input[pos]

  const isValueEnd = /[\d"\]}]/.test(lastChar)
  const isValueStart = /[\["{tfn\-0-9]/.test(nextChar)
  if (isValueEnd && isValueStart) {
    const candidate = before + ',' + after
    try {
      JSON.parse(candidate)
      return candidate
    } catch {
      // Not a comma
    }
  }

  if (lastChar === '"' && nextChar && !/[:,}\]\s]/.test(nextChar)) {
    const candidate = before + ':' + after
    try {
      JSON.parse(candidate)
      return candidate
    } catch {
      // Give up
    }
  }

  return null
}

/**
 * String-aware scan that drops redundant colons between key and value.
 * Catches typos like `"theme":: "light"` (user typed two colons in a row)
 * and `"theme": : "light"` (colon separated by whitespace). It must be
 * string-aware so legitimate `::` inside string values — e.g. URLs like
 * `"https://example.com"` — is never touched.
 *
 * Returns the input unchanged when no redundant colons are present.
 */
function tryRemoveExtraColons(input: string): string {
  let result = ''
  let inString = false
  let escape = false
  // Track the most recent non-whitespace structural char seen outside a
  // string. Used to detect "two colons in a row" patterns at property
  // boundaries. The closing `"` of a string is the meaningful char so
  // `{"foo":` correctly records `:` and then catches the next stray `:`.
  let lastMeaningfulChar = ''

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (inString) {
      result += ch
      if (escape) {
        escape = false
      } else if (ch === '\\') {
        escape = true
      } else if (ch === '"') {
        inString = false
        lastMeaningfulChar = '"'
      }
      continue
    }
    if (ch === '"') {
      inString = true
      result += ch
      lastMeaningfulChar = '"'
      continue
    }
    if (ch === ':' && lastMeaningfulChar === ':') {
      // Skip the redundant colon.
      continue
    }
    result += ch
    if (!/\s/.test(ch)) {
      lastMeaningfulChar = ch
    }
  }
  return result
}

function isParseable(text: string): boolean {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

function applyStructuralClose(trimmed: string): string {
  const state = scanStructure(trimmed)
  let fixed = trimmed
  if (state.unterminatedString) {
    fixed += '"'
  }
  if (state.openStack.length > 0) {
    for (let i = state.openStack.length - 1; i >= 0; i--) {
      const opener = state.openStack[i]
      fixed += opener === '{' ? '}' : ']'
    }
  }
  return fixed
}

/**
 * Entry point: try one pass of structural repair on `input`.
 * Returns null when nothing applies; otherwise returns the fixed text and a
 * `lossy` flag (true when the fix changed a value's data type).
 *
 * Order of attempts:
 * 1) Lossy: add missing opening quote for "bare literal + stray quote" pattern
 * 2) Safe: close unterminated strings / braces / brackets
 * 3) Safe: insert missing `,` or `:` between adjacent tokens
 * 4) Fallback: JSON5.parse on the original trimmed input
 */
export function tryStructuralFix(input: string): StructuralFixResult | null {
  const trimmed = input.trim()
  if (!trimmed) return null

  if (isParseable(trimmed)) {
    return null
  }

  // Step 1: try lossy fix on the original input first.
  // This must run before the structural close, otherwise the stray `"`
  // would be misread as the start of an unterminated string.
  const withOpeningQuote = tryAddMissingOpeningQuote(trimmed)
  if (withOpeningQuote && isParseable(withOpeningQuote)) {
    return { fixed: withOpeningQuote, lossy: true }
  }

  // Step 1.5: drop redundant colons (e.g. `"theme":: "light"`). This is
  // safe — it only removes a character that is itself invalid at this
  // position, never inside a string value.
  const withoutExtraColons = tryRemoveExtraColons(trimmed)
  if (withoutExtraColons !== trimmed && isParseable(withoutExtraColons)) {
    return { fixed: withoutExtraColons, lossy: false }
  }

  // Step 2: safe structural close.
  const closed = applyStructuralClose(trimmed)
  if (isParseable(closed)) {
    return { fixed: closed, lossy: false }
  }

  // Step 3: insert missing separator.
  const withSeparator = tryInsertMissingSeparator(closed)
  if (withSeparator) {
    return { fixed: withSeparator, lossy: false }
  }

  // Step 4: one more lossy attempt on the closed version.
  if (withOpeningQuote && withOpeningQuote !== closed) {
    const reclosed = applyStructuralClose(withOpeningQuote)
    if (isParseable(reclosed)) {
      return { fixed: reclosed, lossy: true }
    }
  }

  // Step 5: JSON5 fallback on the original input.
  try {
    const parsed = JSON5.parse(trimmed)
    return { fixed: JSON.stringify(parsed, null, 2), lossy: false }
  } catch {
    return null
  }
}
