'use client'

import { cn } from '@/lib/utils'
import { LazyCodeMirrorEditor } from './LazyCodeMirrorEditor'
import type { CodeMirrorEditorProps } from './CodeMirrorEditor'
import HistoryPanel from './HistoryPanel'
import EditorPane from './EditorPane'

export interface LeftPanelProps {
  /** 历史记录存储键 */
  storageKey?: string
  /** 编辑器内容 */
  value: string
  /** 内容变化回调 */
  onChange?: (value: string) => void
  /** CodeMirror 扩展 */
  extensions?: any[]
  /** 字体大小 */
  fontSize?: number
  /** 用于强制重新创建编辑器的 key */
  langKey?: string
  /** 顶部工具栏 */
  toolbar?: React.ReactNode
  /** 底部工具栏 */
  bottomToolbar?: React.ReactNode
  /** 是否显示顶部工具栏 */
  showToolbar?: boolean
  /** 是否显示底部工具栏 */
  showBottomToolbar?: boolean
  /** 自定义类名 */
  className?: string
  /** 内联样式 */
  style?: React.CSSProperties
  /** 编辑器占位符 */
  placeholder?: React.ReactNode
  /** 编辑器配置 */
  editorProps?: Omit<CodeMirrorEditorProps, 'value' | 'onChange' | 'extensions' | 'fontSize' | 'langKey' | 'placeholder'>
  /** 编辑器主体类名 */
  editorBodyClassName?: string
  /** 焦点变化回调 */
  onFocusChange?: (focused: boolean) => void
}

const HISTORY_OVERLAY_SAFE_WIDTH = 30

export function LeftPanel({
  storageKey,
  value,
  onChange,
  extensions = [],
  fontSize = 14,
  langKey = 'json',
  toolbar,
  bottomToolbar,
  showToolbar = true,
  showBottomToolbar = true,
  className,
  style,
  placeholder,
  editorProps,
  editorBodyClassName,
  onFocusChange
}: LeftPanelProps) {
  const panelWidth = style?.width
  const mergedStyle = style ? { ...style } : {}
  if (mergedStyle && 'width' in mergedStyle) {
    delete (mergedStyle as React.CSSProperties).width
  }
  const panelStyle = {
    ...mergedStyle,
    ...(panelWidth ? ({ '--panel-width': panelWidth } as React.CSSProperties) : {})
  } as React.CSSProperties

  return (
    <EditorPane
      className={cn("md:[width:var(--panel-width)]", className)}
      style={panelStyle}
      header={toolbar}
      footer={bottomToolbar}
      showHeader={showToolbar}
      showFooter={showBottomToolbar && !!bottomToolbar}
      bodyClassName={cn("min-h-0", editorBodyClassName)}
      chromeTone="subtle"
      overlay={
        storageKey ? (
          <HistoryPanel
            className="absolute top-0 right-0 hidden md:block"
            storageKey={storageKey}
            currentContent={value}
            onSelect={(content) => {
              onChange?.(content)
            }}
            width={200}
            collapsedWidth={30}
          />
        ) : null
      }
    >
      <div
        className="h-full w-full box-border"
        style={storageKey ? { paddingRight: `${HISTORY_OVERLAY_SAFE_WIDTH}px` } : undefined}
      >
        <LazyCodeMirrorEditor
          value={value}
          onChange={(e) => {
            onChange?.(e)
          }}
          extensions={extensions}
          fontSize={fontSize}
          langKey={langKey}
          placeholder={placeholder}
          onFocusChange={onFocusChange}
          {...editorProps}
          rightGutterOffset={0}
        />
      </div>
    </EditorPane>
  )
}

export default LeftPanel
