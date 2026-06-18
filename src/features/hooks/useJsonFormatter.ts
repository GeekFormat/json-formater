'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CODE_LANGUAGE_MAP, CODE_LANGUAGE_OPTIONS } from '../config'
import { useJsonWorker } from './useJsonWorker'
import {
  collectExpandablePaths,
  getAutoExpandDepth,
  parseJsonErrorDetails,
} from '../utils'
import type {
  CodeLanguageId,
  JsonSnapshot,
  JsonStats,
  ParsedDocumentState,
  ViewMode,
} from '../types'

const EMPTY_SNAPSHOT: JsonSnapshot = {
  rawValid: false,
  parsed: null,
  formatted: '',
  fixedText: null,
  fixKind: null,
  error: null,
}

export function useJsonFormatter() {
  // 这两个编辑器参数目前是固定值，集中放在 hook 里便于后续统一调整。
  const indentSize = 2
  const fontSize = 14

  // `editorValue` 绑定编辑器实时输入，`input` 绑定防抖后的计算输入。
  // 这样可以让输入保持丝滑，同时避免每个按键都触发 worker 计算。
  const [input, setInput] = useState('')
  const [editorValue, setEditorValue] = useState('')
  const [viewMode, setViewMode] = useState<ViewMode>('tree')
  const [selectedCodeLang, setSelectedCodeLang] = useState<CodeLanguageId>('typescript')
  const [snapshot, setSnapshot] = useState<JsonSnapshot>(EMPTY_SNAPSHOT)
  const [parsedDocument, setParsedDocument] = useState<ParsedDocumentState>({ version: null, data: null })
  const [stats, setStats] = useState<JsonStats | null>(null)
  const [snapshotLoading, setSnapshotLoading] = useState(false)
  const [treeExpandedNodes, setTreeExpandedNodes] = useState<Set<string>>(new Set(['root']))
  const [mindmapExpandedNodes, setMindmapExpandedNodes] = useState<Set<string>>(new Set(['root']))
  const [codePreview, setCodePreview] = useState('')
  const [codePreviewLoading, setCodePreviewLoading] = useState(false)
  const [codePreviewError, setCodePreviewError] = useState<string | null>(null)
  const [yamlPreview, setYamlPreview] = useState('')
  const [yamlPreviewLoading, setYamlPreviewLoading] = useState(false)
  const [yamlPreviewError, setYamlPreviewError] = useState<string | null>(null)
  const [xmlPreview, setXmlPreview] = useState('')
  const [xmlPreviewLoading, setXmlPreviewLoading] = useState(false)
  const [xmlPreviewError, setXmlPreviewError] = useState<string | null>(null)
  const [tomlPreview, setTomlPreview] = useState('')
  const [tomlPreviewLoading, setTomlPreviewLoading] = useState(false)
  const [tomlPreviewError, setTomlPreviewError] = useState<string | null>(null)

  const worker = useJsonWorker()
  const codePreviewCacheRef = useRef(new Map<string, string>())
  const derivedPreviewCacheRef = useRef(new Map<string, string>())
  const effectTokenRef = useRef(0)
  const lastAutoAppliedRef = useRef<{ input: string; fixedText: string } | null>(null)
  const liveEditorValueRef = useRef(editorValue)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    liveEditorValueRef.current = editorValue
  }, [editorValue])

  const selectedCodeTarget = useMemo(
    () => CODE_LANGUAGE_MAP[selectedCodeLang] ?? CODE_LANGUAGE_OPTIONS[0],
    [selectedCodeLang]
  )

  useEffect(() => {
    setEditorValue((current) => current || input)
  }, [input])

  const handleEditorValueChange = useCallback((value: string) => {
    liveEditorValueRef.current = value
    setEditorValue(value)
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
    }
    debounceTimerRef.current = setTimeout(() => {
      setInput(value)
    }, 1000)
  }, [])

  useEffect(() => () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
    }
  }, [])

  useEffect(() => {
    // 每轮异步计算都生成一个新的 token，后返回的旧响应会被直接丢弃，
    // 这样可以避免用户连续输入时出现结果回写顺序错乱的问题。
    const token = effectTokenRef.current + 1
    effectTokenRef.current = token

    if (!input.trim()) {
      setSnapshot(EMPTY_SNAPSHOT)
      setParsedDocument({ version: null, data: null })
      setStats(null)
      setSnapshotLoading(false)
      return
    }

    setSnapshotLoading(true)

    void worker.post({
      action: 'snapshot',
      jsonData: input,
      indentSize,
    }).then((response) => {
      if (effectTokenRef.current !== token) return

      const nextSnapshot = response.snapshot ?? EMPTY_SNAPSHOT
      setSnapshot({
        ...nextSnapshot,
        parsed: null,
        error: nextSnapshot.error ? parseJsonErrorDetails(nextSnapshot.error.raw, input) : null,
      })
      setParsedDocument({ version: response.version ?? null, data: null })
      setStats(response.stats ?? null)
      setSnapshotLoading(false)

      // 对“安全修复”的场景直接自动应用，保证左侧编辑器和右侧预览保持一致。
      // 如果修复会改变值类型，则交给页面层显式提示用户确认。
      const fixed = nextSnapshot.fixedText
      if (
        !nextSnapshot.rawValid
        && fixed
        && nextSnapshot.fixKind === 'safe'
        && liveEditorValueRef.current.trim() === input.trim()
        && lastAutoAppliedRef.current?.fixedText !== fixed
      ) {
        lastAutoAppliedRef.current = { input, fixedText: fixed }
        setEditorValue(fixed)
        setInput(fixed)
      }
    }).catch((error) => {
      if (effectTokenRef.current !== token) return
      setSnapshot({
        ...EMPTY_SNAPSHOT,
        error: {
          raw: error.message,
          summary: error.message,
          position: null,
          line: null,
          column: null,
        },
      })
      setParsedDocument({ version: null, data: null })
      setStats(null)
      setSnapshotLoading(false)
    })
  }, [indentSize, input, worker])

  useEffect(() => {
    if (!['tree', 'mindmap'].includes(viewMode)) return
    if (parsedDocument.data !== null) return
    if (parsedDocument.version === null) return

    // 只有树视图或脑图真正需要结构化数据时，才向 worker 请求 parsed 结果，
    // 避免在纯代码转换场景里做无意义的额外解析。
    void worker.post({
      action: 'getParsed',
      version: parsedDocument.version,
    }).then((response) => {
      setParsedDocument((current) => (
        current.version === (response.version ?? null)
          ? { version: current.version, data: response.parsed ?? null }
          : current
      ))
    }).catch(() => {})
  }, [parsedDocument.data, parsedDocument.version, viewMode, worker])

  useEffect(() => {
    if (parsedDocument.data === null) {
      setTreeExpandedNodes(new Set(['root']))
      setMindmapExpandedNodes(new Set(['root']))
      return
    }

    setTreeExpandedNodes(
      collectExpandablePaths(
        parsedDocument.data,
        'root',
        new Set<string>(),
        0,
        getAutoExpandDepth(stats, 'tree')
      )
    )
    setMindmapExpandedNodes(
      collectExpandablePaths(
        parsedDocument.data,
        'root',
        new Set<string>(),
        0,
        getAutoExpandDepth(stats, 'mindmap')
      )
    )
  }, [parsedDocument.data, parsedDocument.version, stats])

  const loadDerivedPreview = useCallback((
    mode: 'code' | 'yaml' | 'xml' | 'toml',
    lang: CodeLanguageId | 'yaml' | 'xml' | 'toml',
    onStart: () => void,
    onDone: (value: string) => void,
    onError: (message: string) => void,
  ) => {
    if (parsedDocument.version === null && !snapshot.formatted) {
      onDone('')
      onError('')
      return
    }

    const cacheStore = mode === 'code' ? codePreviewCacheRef.current : derivedPreviewCacheRef.current
    const cacheKey = `${mode}::${lang}::${parsedDocument.version ?? 'text'}::${snapshot.formatted}`
    const cached = cacheStore.get(cacheKey)
    if (cached !== undefined) {
      onDone(cached)
      onError('')
      return
    }

    // 代码/YAML/XML/TOML 都复用同一套加载逻辑，差异只保留在状态更新函数上。
    const token = effectTokenRef.current + 1
    effectTokenRef.current = token
    onStart()

    void worker.convert(lang, parsedDocument.version, snapshot.formatted || input)
      .then((response) => {
        if (effectTokenRef.current !== token) return
        const result = response.result || ''
        cacheStore.set(cacheKey, result)
        onDone(result)
        onError('')
      })
      .catch((error) => {
        if (effectTokenRef.current !== token) return
        onDone('')
        onError((error as Error).message)
      })
  }, [input, parsedDocument.version, snapshot.formatted, worker])

  useEffect(() => {
    if (viewMode !== 'code') return
    loadDerivedPreview(
      'code',
      selectedCodeLang,
      () => {
        setCodePreview('')
        setCodePreviewLoading(true)
        setCodePreviewError(null)
      },
      (value) => {
        setCodePreview(value)
        setCodePreviewLoading(false)
      },
      (message) => {
        setCodePreviewLoading(false)
        setCodePreviewError(message || null)
      }
    )
  }, [loadDerivedPreview, selectedCodeLang, viewMode])

  useEffect(() => {
    if (viewMode !== 'yaml') return
    loadDerivedPreview(
      'yaml',
      'yaml',
      () => {
        setYamlPreview('')
        setYamlPreviewLoading(true)
        setYamlPreviewError(null)
      },
      (value) => {
        setYamlPreview(value)
        setYamlPreviewLoading(false)
      },
      (message) => {
        setYamlPreviewLoading(false)
        setYamlPreviewError(message || null)
      }
    )
  }, [loadDerivedPreview, viewMode])

  useEffect(() => {
    if (viewMode !== 'xml') return
    loadDerivedPreview(
      'xml',
      'xml',
      () => {
        setXmlPreview('')
        setXmlPreviewLoading(true)
        setXmlPreviewError(null)
      },
      (value) => {
        setXmlPreview(value)
        setXmlPreviewLoading(false)
      },
      (message) => {
        setXmlPreviewLoading(false)
        setXmlPreviewError(message || null)
      }
    )
  }, [loadDerivedPreview, viewMode])

  useEffect(() => {
    if (viewMode !== 'toml') return
    loadDerivedPreview(
      'toml',
      'toml',
      () => {
        setTomlPreview('')
        setTomlPreviewLoading(true)
        setTomlPreviewError(null)
      },
      (value) => {
        setTomlPreview(value)
        setTomlPreviewLoading(false)
      },
      (message) => {
        setTomlPreviewLoading(false)
        setTomlPreviewError(message || null)
      }
    )
  }, [loadDerivedPreview, viewMode])

  const resetPreviews = useCallback(() => {
    setCodePreview('')
    setCodePreviewLoading(false)
    setCodePreviewError(null)
    setYamlPreview('')
    setYamlPreviewLoading(false)
    setYamlPreviewError(null)
    setXmlPreview('')
    setXmlPreviewLoading(false)
    setXmlPreviewError(null)
    setTomlPreview('')
    setTomlPreviewLoading(false)
    setTomlPreviewError(null)
  }, [])

  useEffect(() => {
    if (!input.trim()) {
      setViewMode('tree')
      resetPreviews()
    }
  }, [input, resetPreviews])

  return {
    input,
    setInput,
    editorValue,
    setEditorValue,
    handleEditorValueChange,
    indentSize,
    fontSize,
    viewMode,
    setViewMode,
    selectedCodeLang,
    setSelectedCodeLang,
    selectedCodeTarget,
    snapshot,
    parsedDocument,
    stats,
    snapshotLoading,
    treeExpandedNodes,
    setTreeExpandedNodes,
    mindmapExpandedNodes,
    setMindmapExpandedNodes,
    codePreview,
    codePreviewLoading,
    codePreviewError,
    yamlPreview,
    yamlPreviewLoading,
    yamlPreviewError,
    xmlPreview,
    xmlPreviewLoading,
    xmlPreviewError,
    tomlPreview,
    tomlPreviewLoading,
    tomlPreviewError,
    worker,
    resetPreviews,
  }
}
