'use client'

import { Children } from 'react'
import { cn } from '@/lib/utils'

export interface EditorPaneProps {
  className?: string
  style?: React.CSSProperties
  header?: React.ReactNode
  footer?: React.ReactNode
  children?: React.ReactNode
  overlay?: React.ReactNode
  showHeader?: boolean
  showFooter?: boolean
  bodyClassName?: string
  contentClassName?: string
  chromeTone?: 'default' | 'subtle'
}

export function EditorPane({
  className,
  style,
  header,
  footer,
  children,
  overlay,
  showHeader = true,
  showFooter = true,
  bodyClassName,
  contentClassName,
  chromeTone = 'default',
}: EditorPaneProps) {
  const hasHeader = showHeader && Children.toArray(header).length > 0
  const hasFooter = showFooter && Children.toArray(footer).length > 0

  return (
    <div
      className={cn(
        'flex h-full w-full flex-col overflow-hidden rounded-lg border',
        chromeTone === 'subtle'
          ? 'border-slate-200 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)]'
          : 'border-gray-200 bg-white',
        className
      )}
      style={style}
    >
      {hasHeader ? (
        <div className="flex h-8 flex-shrink-0 items-center justify-between overflow-x-auto border-b border-slate-200 bg-slate-50/80 px-2 backdrop-blur">
          {header}
        </div>
      ) : null}

      <div className={cn('relative flex-1 min-h-0', bodyClassName)}>
        <div className={cn('h-full', contentClassName)}>
          {children}
        </div>
        {overlay}
      </div>

      {hasFooter ? (
        <div className="flex h-8 flex-shrink-0 items-center justify-between overflow-x-auto border-t border-slate-200 bg-slate-50/80 px-3 backdrop-blur">
          {footer}
        </div>
      ) : null}
    </div>
  )
}

export default EditorPane
