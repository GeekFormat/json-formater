import { PATH_SEPARATOR, AUTO_EXPAND_ALL_KEY_THRESHOLD } from './config'
import type { JsonStats, ParseErrorDetails } from './types'

export function getLineColumnFromPosition(text: string, position: number) {
  let line = 1
  let column = 1

  for (let i = 0; i < position && i < text.length; i += 1) {
    if (text[i] === '\n') {
      line += 1
      column = 1
    } else {
      column += 1
    }
  }

  return { line, column }
}

export function parseJsonErrorDetails(message: string, source: string): ParseErrorDetails {
  const raw = message.trim()
  const summary = raw.replace(/\s+at position \d+(?:\s*\(line \d+ column \d+\))?/i, '').trim() || raw

  let position: number | null = null
  let line: number | null = null
  let column: number | null = null

  const fullLocationMatch = raw.match(/at position (\d+)(?:\s*\(line (\d+) column (\d+)\))?/i)
  if (fullLocationMatch) {
    position = Number(fullLocationMatch[1])
    line = fullLocationMatch[2] ? Number(fullLocationMatch[2]) : null
    column = fullLocationMatch[3] ? Number(fullLocationMatch[3]) : null
  } else {
    const lineColumnMatch = raw.match(/line (\d+) column (\d+)/i)
    if (lineColumnMatch) {
      line = Number(lineColumnMatch[1])
      column = Number(lineColumnMatch[2])
    }
  }

  if (position !== null && (line === null || column === null)) {
    const calculated = getLineColumnFromPosition(source, position)
    line = calculated.line
    column = calculated.column
  }

  return { raw, summary, position, line, column }
}

export function formatParseErrorLocation(details: ParseErrorDetails | null) {
  if (!details) return ''

  const parts: string[] = []
  if (details.line !== null && details.column !== null) {
    parts.push(`Ln ${details.line}, Col ${details.column}`)
  }
  if (details.position !== null) {
    parts.push(`Pos ${details.position}`)
  }

  return parts.join(' · ')
}

export function joinNodePath(parentPath: string, key: string) {
  return `${parentPath}${PATH_SEPARATOR}${encodeURIComponent(key)}`
}

export function splitNodePath(path: string) {
  return path
    .split(PATH_SEPARATOR)
    .slice(1)
    .map((segment) => decodeURIComponent(segment))
}

export function isArraySegment(segment: string) {
  return /^\d+$/.test(segment)
}

export function isSimpleObjectKey(key: string) {
  return /^[A-Za-z_$][\w$]*$/.test(key)
}

export function formatCopiedPath(path: string) {
  const parts = splitNodePath(path)
  if (parts.length === 0) return '$'

  return parts.reduce((acc, part) => {
    if (isArraySegment(part)) return `${acc}[${part}]`
    if (isSimpleObjectKey(part)) return `${acc}.${part}`
    return `${acc}[${JSON.stringify(part)}]`
  }, '$')
}

export function escapeInputText(value: string) {
  return JSON.stringify(value)
}

export function unescapeInputText(value: string) {
  const tryUnwrapJson = (source: string) => {
    let current = source.trim()
    let unwrappedString: string | null = null

    for (let depth = 0; depth < 3 && current; depth += 1) {
      try {
        const parsed = JSON.parse(current)
        if (typeof parsed === 'string') {
          unwrappedString = parsed
          current = parsed.trim()
          continue
        }

        return JSON.stringify(parsed, null, 2)
      } catch {
        break
      }
    }

    return unwrappedString
  }

  const direct = tryUnwrapJson(value)
  if (direct !== null) return direct

  const structuralUnescaped = value
    .replace(/\\"/g, '"')
    .replace(/\\\//g, '/')

  const reparsed = structuralUnescaped !== value ? tryUnwrapJson(structuralUnescaped) : null
  if (reparsed !== null) return reparsed

  return structuralUnescaped
    .replace(/\\u([0-9a-fA-F]{4})/g, (_match, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    )
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\r/g, '\r')
    .replace(/\\b/g, '\b')
    .replace(/\\f/g, '\f')
    .replace(/\\\\/g, '\\')
}

export function encodeUnicodeText(value: string) {
  return value.replace(/[\u007f-\uffff]/g, (char) =>
    `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`
  )
}

export function decodeUnicodeText(value: string) {
  return value.replace(/\\u([0-9a-fA-F]{4})/g, (_match, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16))
  )
}

export function updateNodeAtPath(root: unknown, path: string, newData: unknown): unknown {
  const parts = splitNodePath(path)
  if (parts.length === 0) return newData

  const apply = (node: unknown, depth: number): unknown => {
    const segment = parts[depth]

    if (Array.isArray(node)) {
      const index = Number(segment)
      const next = [...node]
      next[index] = depth === parts.length - 1 ? newData : apply(next[index], depth + 1)
      return next
    }

    const next = { ...(node as Record<string, unknown>) }
    next[segment] = depth === parts.length - 1 ? newData : apply(next[segment], depth + 1)
    return next
  }

  return apply(root, 0)
}

export function deleteNodeAtPath(root: unknown, path: string): unknown {
  const parts = splitNodePath(path)
  if (parts.length === 0) return root

  const remove = (node: unknown, depth: number): unknown => {
    const segment = parts[depth]

    if (depth === parts.length - 1) {
      if (Array.isArray(node)) {
        const next = [...node]
        next.splice(Number(segment), 1)
        return next
      }

      const next = { ...(node as Record<string, unknown>) }
      delete next[segment]
      return next
    }

    if (Array.isArray(node)) {
      const next = [...node]
      next[Number(segment)] = remove(next[Number(segment)], depth + 1)
      return next
    }

    const next = { ...(node as Record<string, unknown>) }
    next[segment] = remove(next[segment], depth + 1)
    return next
  }

  return remove(root, 0)
}

export function collectExpandablePaths(
  value: unknown,
  currentPath = 'root',
  result = new Set<string>(),
  currentDepth = 0,
  maxDepth = Number.POSITIVE_INFINITY,
) {
  if (value && typeof value === 'object') {
    result.add(currentPath)
    if (currentDepth >= maxDepth) return result

    const entries = Array.isArray(value)
      ? value.map((item, index) => [String(index), item] as const)
      : Object.entries(value as Record<string, unknown>)

    for (const [entryKey, entryValue] of entries) {
      collectExpandablePaths(
        entryValue,
        joinNodePath(currentPath, entryKey),
        result,
        currentDepth + 1,
        maxDepth
      )
    }
  }

  return result
}

export function getAutoExpandDepth(stats: JsonStats | null, mode: 'tree' | 'mindmap') {
  const isSmall = stats ? stats.keys <= AUTO_EXPAND_ALL_KEY_THRESHOLD : true
  if (isSmall) return Number.POSITIVE_INFINITY
  return mode === 'tree' ? 2 : 1
}

export async function writeClipboard(value: string) {
  await navigator.clipboard.writeText(value)
}

export function downloadTextFile(content: string, filename: string, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
