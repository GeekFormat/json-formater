export type VisibleViewMode = 'tree' | 'mindmap' | 'code' | 'yaml' | 'xml' | 'toml'

export type ViewMode = VisibleViewMode

export type CodeLanguageId =
  | 'typescript'
  | 'java'
  | 'python'
  | 'go'
  | 'rust'
  | 'swift'
  | 'kotlin'
  | 'csharp'
  | 'cpp'
  | 'php'
  | 'mysql'

export type CodeLanguageOption = {
  id: CodeLanguageId
  label: string
  shortLabel: string
  langKey: string
  filename: string
  mimeType: string
}

export type ConvertWorkerRequest = {
  id: number
  action: 'convert' | 'snapshot' | 'getParsed' | 'compress' | 'sort'
  jsonData?: string
  version?: number | null
  lang?: CodeLanguageId | 'yaml' | 'xml' | 'toml'
  indentSize?: number
  descending?: boolean
}

export type ParseErrorDetails = {
  raw: string
  summary: string
  position: number | null
  line: number | null
  column: number | null
}

export type FixKind = 'safe' | 'lossy'

export type JsonSnapshot = {
  rawValid: boolean
  parsed: unknown | null
  formatted: string
  fixedText: string | null
  fixKind: FixKind | null
  error: ParseErrorDetails | null
}

export type JsonStats = {
  keys: number
  depth: number
  size: string
}

export type ToastState = {
  message: string
  type: 'success' | 'error' | 'info'
}

export type ParsedDocumentState = {
  version: number | null
  data: unknown | null
}

export type ConvertWorkerResponse =
  | {
      id: number
      ok: true
      version?: number | null
      result?: string
      snapshot?: JsonSnapshot
      parsed?: unknown
      stats?: JsonStats | null
    }
  | {
      id: number
      ok: false
      error: string
    }

export type WorkerSuccessPayload = {
  result?: string
  snapshot?: JsonSnapshot
  parsed?: unknown
  stats?: JsonStats | null
  version?: number | null
}
