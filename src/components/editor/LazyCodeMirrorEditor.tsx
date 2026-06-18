'use client'

import { useEffect, useState, type ComponentType } from 'react'
import type { CodeMirrorEditorProps } from './CodeMirrorEditor'

function EditorSkeleton() {
  return (
    <div className="h-full min-h-[220px] w-full bg-gray-50 border border-gray-200 rounded-md animate-pulse">
      <div className="h-full w-full bg-gradient-to-r from-gray-50 via-gray-100 to-gray-50" />
    </div>
  )
}

export function LazyCodeMirrorEditor(props: CodeMirrorEditorProps) {
  const [EditorComponent, setEditorComponent] = useState<ComponentType<CodeMirrorEditorProps> | null>(null)

  useEffect(() => {
    let cancelled = false

    void import('./CodeMirrorEditor').then((mod) => {
      if (!cancelled) {
        setEditorComponent(() => mod.CodeMirrorEditor)
      }
    })

    return () => {
      cancelled = true
    }
  }, [])

  if (!EditorComponent) {
    return <EditorSkeleton />
  }

  return <EditorComponent {...props} />
}

export default LazyCodeMirrorEditor
