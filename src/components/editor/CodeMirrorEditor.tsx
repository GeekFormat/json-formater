'use client'

import { useRef, useEffect } from 'react'
import { EditorView } from '@codemirror/view'
import { EditorState, EditorSelection, Compartment } from '@codemirror/state'
import { keymap } from '@codemirror/view'
import { indentWithTab } from '@codemirror/commands'
import { cn } from '@/lib/utils'
import { oneDarkTheme, oneDarkHighlightStyle } from '@codemirror/theme-one-dark'
import { foldGutter, foldKeymap, bracketMatching, syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language'
import { lineNumbers, highlightActiveLine, highlightActiveLineGutter } from '@codemirror/view'
import { loadCodeMirrorLanguageExtension } from '@/lib/codemirror/languageLoader'

export interface CodeMirrorEditorProps {
  /** 编辑器内容 */
  value: string
  /** 内容变化回调 */
  onChange?: (value: string) => void
  /** CodeMirror 扩展 */
  extensions?: any[]
  /** 是否只读 */
  readOnly?: boolean
  /** 字体大小 */
  fontSize?: number
  /** 主题 */
  theme?: 'light' | 'dark'
  /** 用于强制重新创建编辑器的 key */
  langKey?: string
  /** 自定义类名 */
  className?: string
  /** 占位符 */
  placeholder?: React.ReactNode
  /** 是否自动换行 */
  lineWrapping?: boolean
  /** 内容内边距 */
  contentPadding?: number
  /** 是否显示行号 */
  showLineNumbers?: boolean
  /** 只读时的视觉模式 */
  readOnlyTone?: 'default' | 'soft'
  /** 右侧安全留白，避免被 overlay 遮挡滚动条 */
  rightGutterOffset?: number
  /** 焦点变化回调 */
  onFocusChange?: (focused: boolean) => void
}

const flattenExtensions = (arr: unknown): any[] => {
  if (!Array.isArray(arr)) return []
  return arr.reduce<any[]>((acc, item) => {
    if (item == null) return acc
    if (Array.isArray(item)) return acc.concat(flattenExtensions(item))
    if (typeof item === 'object' || typeof item === 'function') acc.push(item)
    return acc
  }, [])
}

function isLikelyCodeMirrorExtension(value: unknown): boolean {
  if (value == null) return false
  if (Array.isArray(value)) return value.every((item) => isLikelyCodeMirrorExtension(item))
  const valueType = typeof value
  if (valueType === 'function') return true
  if (valueType !== 'object') return false

  const record = value as Record<string, unknown>
  return (
    'extension' in record
    || 'create' in record
    || 'active' in record
    || 'match' in record
    || 'parser' in record
    || 'languageData' in record
  )
}

function sanitizeExtensions(arr: unknown): any[] {
  return flattenExtensions(arr).filter((item) => isLikelyCodeMirrorExtension(item))
}

function getLineColumn(state: EditorState, position: number) {
  const line = state.doc.lineAt(position)
  return {
    lineNumber: line.number,
    column: position - line.from,
  }
}

function getPositionFromLineColumn(state: EditorState, lineNumber: number, column: number) {
  const safeLineNumber = Math.max(1, Math.min(lineNumber, state.doc.lines))
  const line = state.doc.line(safeLineNumber)
  return Math.min(line.from + Math.max(0, column), line.to)
}

function buildContentAttributes(langKey: string) {
  return {
    spellcheck: 'false',
    autocorrect: 'off',
    autocapitalize: 'off',
    writingsuggestions: 'false',
    translate: 'no',
    'data-language': langKey || 'text',
    style: 'tab-size: 4;',
    class: 'gf-cm-content',
  }
}

function buildEditorAttributes(readOnly: boolean) {
  return {
    class: readOnly ? 'gf-cm-editor gf-cm-editor-readonly' : 'gf-cm-editor',
    'data-readonly': readOnly ? 'true' : 'false',
  }
}

function createSafeHighlighter<T extends { style?: (tags: unknown) => string | null }>(highlighter: T): T {
  if (!highlighter || typeof highlighter.style !== 'function') return highlighter
  if ((highlighter as { __gfSafeHighlighter?: boolean }).__gfSafeHighlighter) return highlighter

  const wrapped = Object.create(highlighter) as T & { __gfSafeHighlighter?: boolean }
  const originalStyle = highlighter.style.bind(highlighter)

  wrapped.style = ((value: unknown) => {
    const normalized = Array.isArray(value) ? value : value == null ? [] : [value]
    return originalStyle(normalized)
  }) as T['style']
  wrapped.__gfSafeHighlighter = true

  return wrapped
}

const safeDefaultHighlightStyle = createSafeHighlighter(defaultHighlightStyle)
const safeOneDarkHighlightStyle = createSafeHighlighter(oneDarkHighlightStyle)

export function CodeMirrorEditor({
  value,
  onChange,
  extensions = [],
  readOnly = false,
  fontSize = 14,
  theme = 'light',
  langKey = 'default',
  className,
  placeholder,
  lineWrapping = true,
  contentPadding = 12,
  showLineNumbers = true,
  readOnlyTone = 'default',
  rightGutterOffset = 0,
  onFocusChange,
}: CodeMirrorEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  // 使用 ref 存储 onChange，避免依赖变化导致重新创建编辑器
  const onChangeRef = useRef(onChange)
  const latestValueRef = useRef(value ?? '')
  const themeCompartmentRef = useRef(new Compartment())
  const wrapCompartmentRef = useRef(new Compartment())
  const editableCompartmentRef = useRef(new Compartment())
  const extCompartmentRef = useRef(new Compartment())
  const contentAttrCompartmentRef = useRef(new Compartment())
  const editorAttrCompartmentRef = useRef(new Compartment())
  const onFocusChangeRef = useRef(onFocusChange)
  
  // 同步 onChange ref
  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    onFocusChangeRef.current = onFocusChange
  }, [onFocusChange])

  useEffect(() => {
    latestValueRef.current = value ?? ''
  }, [value])

  // 初始化编辑器 - 只在 langKey 变化时重新创建
  useEffect(() => {
    if (!editorRef.current) return

    const buildBaseTheme = () =>
      EditorView.theme(
        {
          '&': {
            fontSize: `${fontSize}px`,
            height: '100%',
            minHeight: '0',
            backgroundColor: readOnly && readOnlyTone === 'soft' ? '#fcfcfd' : '#ffffff',
          },
          '.cm-editor': {
            height: '100%',
            minHeight: '0',
            overflow: 'hidden',
          },
          '.cm-scroller': {
            height: '100%',
            minHeight: '0',
            overflow: 'auto',
            fontFamily: 'inherit',
            paddingRight: rightGutterOffset ? `${rightGutterOffset}px` : '0',
          },
          '.cm-content': {
            minHeight: '100%',
            fontFamily: "'Geist Mono', 'JetBrains Mono', Menlo, Monaco, Consolas, monospace",
            padding: `${contentPadding}px 0`,
            caretColor: readOnly ? 'transparent' : undefined,
          },
          '.cm-line': {
            padding: `0 ${contentPadding}px`,
          },
          '&.cm-focused': {
            outline: 'none',
          },
          '.cm-activeLine': {
            backgroundColor: theme === 'dark' ? 'oklch(0.13 0.007 265)' : 'oklch(0.97 0.003 255)',
          },
          '.cm-cursor': {
            borderLeftColor: theme === 'dark' ? 'oklch(0.72 0.18 155)' : 'oklch(0.52 0.20 155)',
          },
          '.cm-selectionBackground': {
            background:
              theme === 'dark'
                ? 'oklch(0.72 0.18 155 / 25%) !important'
                : 'oklch(0.52 0.20 155 / 25%) !important',
          },
          '.cm-focused .cm-selectionBackground': {
            background:
              theme === 'dark'
                ? 'oklch(0.72 0.18 155 / 35%) !important'
                : 'oklch(0.52 0.20 155 / 35%) !important',
          },
          '.cm-selectionLayer': {
            zIndex: '1 !important',
          },
          '.cm-gutters': {
            backgroundColor: theme === 'dark' ? 'oklch(0.10 0.008 265)' : 'oklch(0.975 0.003 255)',
            color: theme === 'dark' ? 'oklch(0.40 0.008 265)' : 'oklch(0.62 0.01 255)',
            border: 'none',
            borderRight: theme === 'dark' ? '1px solid oklch(1 0 0 / 6%)' : '1px solid oklch(0.90 0.006 255)',
            paddingRight: '4px',
          },
          '.cm-gutter': {
            display: 'flex',
            flexDirection: 'column',
            flexShrink: '0',
            boxSizing: 'border-box',
            minHeight: '100%',
            overflow: 'hidden',
          },
          '.cm-lineNumbers .cm-gutterElement': {
            color: theme === 'dark' ? 'oklch(0.40 0.008 265)' : 'oklch(0.62 0.01 255)',
            fontSize: '12px',
            minWidth: '20px',
            padding: '0 3px 0 5px',
            textAlign: 'right',
            whiteSpace: 'nowrap',
          },
          '.cm-activeLineGutter': {
            backgroundColor: theme === 'dark' ? 'oklch(0.14 0.007 265)' : 'oklch(0.96 0.004 255)',
          },
          '.cm-foldGutter .cm-gutterElement': {
            color: theme === 'dark' ? 'oklch(0.40 0.008 265)' : 'oklch(0.62 0.01 255)',
          },
          '.cm-placeholder': {
            color: '#94a3b8',
          },
        },
        { dark: theme === 'dark' }
      )

    const themeExt = [
      buildBaseTheme(),
      theme === 'dark'
        ? oneDarkTheme
        : syntaxHighlighting(safeDefaultHighlightStyle, { fallback: true }),
      theme === 'dark'
        ? syntaxHighlighting(safeOneDarkHighlightStyle)
        : null,
    ].filter(Boolean)

    const wrappingExt = lineWrapping ? EditorView.lineWrapping : []
    const editableExt = readOnly ? EditorView.editable.of(false) : []
    const extraExt = sanitizeExtensions(extensions || [])

    const allExtensions = [
      ...(showLineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : []),
      highlightActiveLine(),
      bracketMatching(),
      foldGutter(),
      keymap.of([indentWithTab, ...foldKeymap]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && onChangeRef.current && !readOnly) {
          onChangeRef.current(update.state.doc.toString())
        }
        if (update.focusChanged && onFocusChangeRef.current) {
          onFocusChangeRef.current(update.view.hasFocus)
        }
      }),
      themeCompartmentRef.current.of(themeExt),
      wrapCompartmentRef.current.of(wrappingExt),
      editableCompartmentRef.current.of(editableExt),
      extCompartmentRef.current.of([]),
      contentAttrCompartmentRef.current.of(EditorView.contentAttributes.of(buildContentAttributes(langKey))),
      editorAttrCompartmentRef.current.of(EditorView.editorAttributes.of(buildEditorAttributes(readOnly))),
    ]

    const createView = (allExt: any[]) => {
      const startState = EditorState.create({
        doc: latestValueRef.current,
        extensions: allExt,
      })
      return new EditorView({
        state: startState,
        parent: editorRef.current!,
      })
    }

    let view: EditorView | null = null
    try {
      if (typeof window !== 'undefined') view = createView(allExtensions)
    } catch (err) {
      console.error('CodeMirror init failed, fallback to minimal editor:', err)
      try {
        if (typeof window !== 'undefined') {
          view = createView([
            themeCompartmentRef.current.of(themeExt),
            wrapCompartmentRef.current.of(wrappingExt),
            editableCompartmentRef.current.of(editableExt),
          ])
        }
      } catch (fallbackErr) {
        console.error('CodeMirror minimal init failed:', fallbackErr)
      }
    }

    if (!view) return
    viewRef.current = view
    let cancelled = false
    const applyFallbackLanguage = async () => {
      if (extraExt.length > 0) {
        try {
          view.dispatch({
            effects: extCompartmentRef.current.reconfigure(extraExt),
          })
          return
        } catch (err) {
          console.error('Failed to apply initial CodeMirror extensions, fallback to langKey loader:', err)
        }
      }
      const languageExt = await loadCodeMirrorLanguageExtension(langKey)
      if (cancelled || !viewRef.current || viewRef.current !== view) return
      try {
        view.dispatch({
          effects: extCompartmentRef.current.reconfigure(languageExt ? [languageExt] : []),
        })
      } catch (err) {
        console.error('Failed to apply fallback language extension:', err)
        view.dispatch({
          effects: extCompartmentRef.current.reconfigure([]),
        })
      }
    }
    void applyFallbackLanguage()

    return () => {
      cancelled = true
      view?.destroy()
      viewRef.current = null
    }
  }, [
    contentPadding,
    extensions,
    fontSize,
    langKey,
    lineWrapping,
    readOnly,
    readOnlyTone,
    rightGutterOffset,
    showLineNumbers,
    theme,
  ])

  // 动态更新主题与字体
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const buildBaseTheme = () =>
      EditorView.theme(
        {
          '&': {
            fontSize: `${fontSize}px`,
            height: '100%',
            minHeight: '0',
            backgroundColor: readOnly && readOnlyTone === 'soft' ? '#fcfcfd' : '#ffffff',
          },
          '.cm-editor': {
            height: '100%',
            minHeight: '0',
            overflow: 'hidden',
          },
          '.cm-scroller': {
            height: '100%',
            minHeight: '0',
            overflow: 'auto',
            fontFamily: 'inherit',
          },
          '.cm-content': {
            minHeight: '100%',
            fontFamily: "'Geist Mono', 'JetBrains Mono', Menlo, Monaco, Consolas, monospace",
            padding: `${contentPadding}px 0`,
            caretColor: readOnly ? 'transparent' : undefined,
          },
          '.cm-line': {
            padding: `0 ${contentPadding}px`,
          },
          '&.cm-focused': {
            outline: 'none',
          },
          '.cm-activeLine': {
            backgroundColor: theme === 'dark' ? 'oklch(0.13 0.007 265)' : 'oklch(0.97 0.003 255)',
          },
          '.cm-cursor': {
            borderLeftColor: theme === 'dark' ? 'oklch(0.72 0.18 155)' : 'oklch(0.52 0.20 155)',
          },
          '.cm-selectionBackground': {
            background:
              theme === 'dark'
                ? 'oklch(0.72 0.18 155 / 25%) !important'
                : 'oklch(0.52 0.20 155 / 25%) !important',
          },
          '.cm-focused .cm-selectionBackground': {
            background:
              theme === 'dark'
                ? 'oklch(0.72 0.18 155 / 35%) !important'
                : 'oklch(0.52 0.20 155 / 35%) !important',
          },
          '.cm-selectionLayer': {
            zIndex: '1 !important',
          },
          '.cm-gutters': {
            backgroundColor: theme === 'dark' ? 'oklch(0.10 0.008 265)' : 'oklch(0.975 0.003 255)',
            color: theme === 'dark' ? 'oklch(0.40 0.008 265)' : 'oklch(0.62 0.01 255)',
            border: 'none',
            borderRight: theme === 'dark' ? '1px solid oklch(1 0 0 / 6%)' : '1px solid oklch(0.90 0.006 255)',
            paddingRight: '4px',
          },
          '.cm-gutter': {
            display: 'flex',
            flexDirection: 'column',
            flexShrink: '0',
            boxSizing: 'border-box',
            minHeight: '100%',
            overflow: 'hidden',
          },
          '.cm-lineNumbers .cm-gutterElement': {
            color: theme === 'dark' ? 'oklch(0.40 0.008 265)' : 'oklch(0.62 0.01 255)',
            fontSize: '12px',
            minWidth: '20px',
            padding: '0 3px 0 5px',
            textAlign: 'right',
            whiteSpace: 'nowrap',
          },
          '.cm-activeLineGutter': {
            backgroundColor: theme === 'dark' ? 'oklch(0.14 0.007 265)' : 'oklch(0.96 0.004 255)',
          },
          '.cm-foldGutter .cm-gutterElement': {
            color: theme === 'dark' ? 'oklch(0.40 0.008 265)' : 'oklch(0.62 0.01 255)',
          },
          '.cm-placeholder': {
            color: '#94a3b8',
          },
        },
        { dark: theme === 'dark' }
      )
    const themeExt = [
      buildBaseTheme(),
      theme === 'dark'
        ? oneDarkTheme
        : syntaxHighlighting(safeDefaultHighlightStyle, { fallback: true }),
      theme === 'dark'
        ? syntaxHighlighting(safeOneDarkHighlightStyle)
        : null,
    ].filter(Boolean)
    view?.dispatch({
      effects: themeCompartmentRef.current.reconfigure(themeExt),
    })
  }, [fontSize, theme, contentPadding, readOnly, readOnlyTone])

  // 动态更新换行
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view?.dispatch({
      effects: wrapCompartmentRef.current.reconfigure(lineWrapping ? EditorView.lineWrapping : []),
    })
  }, [lineWrapping])

  // 动态更新只读
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view?.dispatch({
      effects: editableCompartmentRef.current.reconfigure(readOnly ? EditorView.editable.of(false) : []),
    })
  }, [readOnly])

  // 动态更新 content / editor attributes，确保最终 DOM 与目标工程对齐
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: [
        contentAttrCompartmentRef.current.reconfigure(
          EditorView.contentAttributes.of(buildContentAttributes(langKey))
        ),
        editorAttrCompartmentRef.current.reconfigure(
          EditorView.editorAttributes.of(buildEditorAttributes(readOnly))
        ),
      ],
    })
  }, [langKey, readOnly])

  // 动态更新扩展
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const extraExt = sanitizeExtensions(extensions || [])
    let cancelled = false

    const applyExtensions = async () => {
      if (extraExt.length > 0) {
        try {
          view?.dispatch({
            effects: extCompartmentRef.current.reconfigure(extraExt),
          })
        } catch (err) {
          console.error('Failed to apply CodeMirror extensions, fallback to empty:', err)
          view?.dispatch({
            effects: extCompartmentRef.current.reconfigure([]),
          })
        }
        return
      }

      const languageExt = await loadCodeMirrorLanguageExtension(langKey)
      if (cancelled || !viewRef.current || viewRef.current !== view) return
      try {
        view?.dispatch({
          effects: extCompartmentRef.current.reconfigure(languageExt ? [languageExt] : []),
        })
      } catch (err) {
        console.error('Failed to apply language extension, fallback to empty:', err)
        view?.dispatch({
          effects: extCompartmentRef.current.reconfigure([]),
        })
      }
    }

    void applyExtensions()
    return () => {
      cancelled = true
    }
  }, [extensions, langKey])

  // 当外部 value 变化时更新编辑器内容
  useEffect(() => {
    const view = viewRef.current
    const safeValue = value ?? ''
    if (view && view.state && view.state.doc) {
      const currentContent = view.state.doc.toString()
      // 只有内容真正变化时才更新，避免光标跳跃
      if (currentContent !== safeValue) {
        try {
          const previousState = view.state
          const previousSelection = previousState.selection.main
          const previousAnchor = getLineColumn(previousState, previousSelection.anchor)
          const previousHead = getLineColumn(previousState, previousSelection.head)
          const wasFocused = view.hasFocus

          view.dispatch({
            changes: {
              from: 0,
              to: view.state.doc.length,
              insert: safeValue,
            },
            selection: EditorSelection.range(
              getPositionFromLineColumn(view.state, previousAnchor.lineNumber, previousAnchor.column),
              getPositionFromLineColumn(view.state, previousHead.lineNumber, previousHead.column)
            ),
          })

          if (wasFocused) {
            view.focus()
          }
        } catch (error) {
          console.error('Error updating editor content:', error)
        }
      }
    }
  }, [value])

  return (
    <div className={cn("relative h-full min-h-0 w-full overflow-hidden", className)}>
      {/* 占位符 */}
      {!value && placeholder && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
          {placeholder}
        </div>
      )}
      <div ref={editorRef} className="h-full min-h-0 w-full overflow-hidden" />
    </div>
  )
}

export default CodeMirrorEditor
