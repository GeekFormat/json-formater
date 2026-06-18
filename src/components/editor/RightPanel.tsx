'use client'

import { Children } from 'react'
import { LazyCodeMirrorEditor } from './LazyCodeMirrorEditor'
import type { CodeMirrorEditorProps } from './CodeMirrorEditor'
import { cn } from '@/lib/utils'
import EditorPane from './EditorPane'

export interface RightPanelProps {
  /** 编辑器内容 */
  value: string
  /** 内容变化回调（只读模式下不触发） */
  onChange?: (value: string) => void
  /** CodeMirror 扩展 */
  extensions?: any[]
  /** 占位符内容 */
  placeholder?: React.ReactNode
  /** 字体大小 */
  fontSize?: number
  /** 用于强制重新创建编辑器的 key */
  langKey?: string
  /** 是否只读 */
  readOnly?: boolean
  /** 顶部工具栏 */
  toolbar?: React.ReactNode
  /** 底部状态栏 */
  statusBar?: React.ReactNode
  /** 是否显示顶部工具栏 */
  showToolbar?: boolean
  /** 是否显示底部状态栏 */
  showStatusBar?: boolean
  /** 自定义类名 */
  className?: string
  /** 内联样式 */
  style?: React.CSSProperties
  /** 编辑器配置 */
  editorProps?: Omit<CodeMirrorEditorProps, 'value' | 'onChange' | 'extensions' | 'fontSize' | 'langKey' | 'readOnly'>
  /** 错误内容 */
  error?: React.ReactNode
  /** 是否显示错误 */
  showError?: boolean
  /** 空状态内容 */
  emptyState?: React.ReactNode
  /** 是否显示空状态 */
  showEmptyState?: boolean
  /** 子元素 - 自定义内容渲染（会覆盖默认编辑器） */
  children?: React.ReactNode
  /** 主体包裹类名 */
  bodyClassName?: string
  /** 内容区类名 */
  contentClassName?: string
}

export function RightPanel({
  value,
  onChange,
  extensions = [],
  placeholder,
  fontSize = 14,
  langKey = 'default',
  readOnly = true,
  toolbar,
  statusBar,
  showToolbar = true,
  showStatusBar = true,
  className,
  style,
  editorProps,
  error,
  showError = false,
  emptyState,
  showEmptyState = false,
  children,
  bodyClassName,
  contentClassName
}: RightPanelProps) {
  const hasRenderableChildren = Children.toArray(children).length > 0

  const renderContent = () => {
    if (showError && error) {
      return (
        <div className="h-full flex flex-col p-2">
          {error}
        </div>
      )
    }
    
    if (showEmptyState && emptyState) {
      return (
        <div className="h-full flex items-center justify-center">
          {emptyState}
        </div>
      )
    }
    
    // 如果有子元素，优先渲染子元素
    if (hasRenderableChildren) {
      return children
    }

    return (
      <LazyCodeMirrorEditor
        value={value}
        onChange={readOnly ? undefined : onChange}
        extensions={extensions}
        readOnly={readOnly}
        placeholder={placeholder}
        fontSize={fontSize}
        langKey={langKey}
        {...editorProps}
      />
    )
  }
  return (
    <EditorPane
      className={cn("flex-1", className)}
      style={style}
      header={toolbar}
      footer={statusBar}
      showHeader={showToolbar}
      showFooter={showStatusBar}
      bodyClassName={cn("min-h-0", bodyClassName)}
      contentClassName={cn("h-full overflow-auto p-2", contentClassName)}
      chromeTone="subtle"
    >
      {renderContent()}
    </EditorPane>
  )
}

export default RightPanel
