import type { CodeLanguageId, CodeLanguageOption } from './types'

export const HISTORY_KEY = 'json-format-history'
export const PATH_SEPARATOR = '\u001f'
export const AUTO_EXPAND_ALL_KEY_THRESHOLD = 180

export const CODE_LANGUAGE_OPTIONS: CodeLanguageOption[] = [
  {
    id: 'typescript',
    label: 'TypeScript',
    shortLabel: 'TS',
    langKey: 'typescript',
    filename: 'types.ts',
    mimeType: 'text/typescript;charset=utf-8',
  },
  {
    id: 'java',
    label: 'Java',
    shortLabel: 'Java',
    langKey: 'java',
    filename: 'Model.java',
    mimeType: 'text/x-java-source;charset=utf-8',
  },
  {
    id: 'python',
    label: 'Python',
    shortLabel: 'Py',
    langKey: 'python',
    filename: 'model.py',
    mimeType: 'text/x-python;charset=utf-8',
  },
  {
    id: 'go',
    label: 'Go',
    shortLabel: 'Go',
    langKey: 'go',
    filename: 'model.go',
    mimeType: 'text/x-go;charset=utf-8',
  },
  {
    id: 'rust',
    label: 'Rust',
    shortLabel: 'Rust',
    langKey: 'rust',
    filename: 'model.rs',
    mimeType: 'text/rust;charset=utf-8',
  },
  {
    id: 'swift',
    label: 'Swift',
    shortLabel: 'Swift',
    langKey: 'swift',
    filename: 'model.swift',
    mimeType: 'text/plain;charset=utf-8',
  },
  {
    id: 'kotlin',
    label: 'Kotlin',
    shortLabel: 'Kt',
    langKey: 'kotlin',
    filename: 'Model.kt',
    mimeType: 'text/plain;charset=utf-8',
  },
  {
    id: 'csharp',
    label: 'C#',
    shortLabel: 'C#',
    langKey: 'csharp',
    filename: 'Model.cs',
    mimeType: 'text/plain;charset=utf-8',
  },
  {
    id: 'cpp',
    label: 'C++',
    shortLabel: 'C++',
    langKey: 'cpp',
    filename: 'model.cpp',
    mimeType: 'text/x-c++src;charset=utf-8',
  },
  {
    id: 'php',
    label: 'PHP',
    shortLabel: 'PHP',
    langKey: 'php',
    filename: 'model.php',
    mimeType: 'application/x-httpd-php;charset=utf-8',
  },
  {
    id: 'mysql',
    label: 'MySQL',
    shortLabel: 'SQL',
    langKey: 'mysql',
    filename: 'schema.sql',
    mimeType: 'application/sql;charset=utf-8',
  },
]

export const CODE_LANGUAGE_MAP = Object.fromEntries(
  CODE_LANGUAGE_OPTIONS.map((option) => [option.id, option])
) as Record<CodeLanguageId, CodeLanguageOption>
