'use client'

import { useCallback, useEffect, useMemo, useRef } from 'react'
import workerManifest from '../../../public/workers/manifest.json'
import type {
  CodeLanguageId,
  ConvertWorkerRequest,
  ConvertWorkerResponse,
  WorkerSuccessPayload,
} from '../types'

export function useJsonWorker() {
  // Worker 只创建一次，并在整个页面生命周期内复用。
  const workerRef = useRef<Worker | null>(null)
  const requestIdRef = useRef(0)
  const pendingRef = useRef(
    new Map<number, {
      resolve: (value: WorkerSuccessPayload) => void
      reject: (error: Error) => void
    }>()
  )

  const getWorker = useCallback(() => {
    if (workerRef.current || typeof window === 'undefined') {
      return workerRef.current
    }

    // 实际 worker 文件名由构建产物 hash 决定，因此运行时通过 manifest 取值。
    const worker = new Worker(workerManifest['jsonFormat.worker'])
    worker.onmessage = (event: MessageEvent<ConvertWorkerResponse>) => {
      const data = event.data
      const pending = pendingRef.current.get(data.id)
      if (!pending) return

      pendingRef.current.delete(data.id)

      if (data.ok) {
        pending.resolve({
          result: data.result,
          snapshot: data.snapshot,
          parsed: data.parsed,
          stats: data.stats,
          version: data.version ?? null,
        })
        return
      }

      pending.reject(new Error('error' in data ? data.error : 'Worker request failed'))
    }

    worker.onerror = () => {
      for (const pending of pendingRef.current.values()) {
        pending.reject(new Error('JSON worker crashed'))
      }
      pendingRef.current.clear()
      worker.terminate()
      workerRef.current = null
    }

    workerRef.current = worker
    return worker
  }, [])

  const post = useCallback((payload: Omit<ConvertWorkerRequest, 'id'>) => {
    const worker = getWorker()
    if (!worker) {
      return Promise.reject(new Error('JSON worker is unavailable'))
    }

    // 用 requestId 建立“请求 - 响应”一一对应关系，方便并发场景回填正确结果。
    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId

    return new Promise<WorkerSuccessPayload>((resolve, reject) => {
      pendingRef.current.set(requestId, { resolve, reject })
      worker.postMessage({ ...payload, id: requestId } satisfies ConvertWorkerRequest)
    })
  }, [getWorker])

  const convert = useCallback(
    (lang: CodeLanguageId | 'yaml' | 'xml' | 'toml', version: number | null, jsonData?: string) =>
      post({
        action: 'convert',
        lang,
        version,
        jsonData,
      }),
    [post]
  )

  useEffect(() => {
    const pending = pendingRef.current

    return () => {
      for (const item of pending.values()) {
        item.reject(new Error('JSON worker disposed'))
      }
      pending.clear()
      workerRef.current?.terminate()
      workerRef.current = null
    }
  }, [])

  return useMemo(() => ({
    post,
    convert,
  }), [convert, post])
}
