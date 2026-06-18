'use client'

import { useState, useEffect, useCallback } from 'react'
import { ChevronRight, History, Trash2, Save, Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface HistoryItem {
  id: string
  content: string
  timestamp: number
  size: number
}

const IDB_NAME = 'geek-format-history-db'
const IDB_VERSION = 1
const IDB_STORE = 'history'

class HistoryStorage {
  private db: IDBDatabase | null = null
  private ready = false
  private initPromise: Promise<void> | null = null
  private cache: Map<string, HistoryItem[]> = new Map()

  constructor() {
    if (typeof window !== 'undefined') {
      this.initPromise = this.init()
    }
  }

  // 初始化 IndexedDB，并在可用时接管历史记录存储。
  private async init(): Promise<void> {
    if (typeof indexedDB === 'undefined') return

    try {
      this.db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(IDB_NAME, IDB_VERSION)
        req.onerror = () => reject(req.error)
        req.onsuccess = () => resolve(req.result)
        req.onupgradeneeded = () => {
          const db = req.result
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE)
          }
        }
      })
      this.ready = true

      // 后台迁移 localStorage 数据到 IndexedDB
      this.migrateFromLocalStorage()
    } catch (err) {
      console.warn('[HistoryStorage] IndexedDB 不可用，降级到 localStorage:', err)
    }
  }

  // 同步读取优先走内存缓存，兜底退回 localStorage。
  getSync(key: string): HistoryItem[] {
    if (this.cache.has(key)) return this.cache.get(key)!
    try {
      const raw = localStorage.getItem(key)
      const items: HistoryItem[] = raw ? JSON.parse(raw) : []
      this.cache.set(key, items)
      return items
    } catch {
      return []
    }
  }

  // 异步读取优先命中 IndexedDB，拿不到再降级到同步存储。
  async getAsync(key: string): Promise<HistoryItem[]> {
    if (this.initPromise) await this.initPromise

    if (this.ready && this.db) {
      try {
        const items = await this.idbGet(key)
        if (items && items.length > 0) {
          this.cache.set(key, items)
          return items
        }
      } catch { /* 降级 */ }
    }

    return this.getSync(key)
  }

  // 写入时先更新缓存，再异步落盘，避免 UI 等待存储完成。
  set(key: string, items: HistoryItem[]): void {
    this.cache.set(key, items)

    if (this.ready && this.db) {
      this.idbPut(key, items).catch(() => this.lsPut(key, items))
    } else {
      this.lsPut(key, items)
    }
  }

  // 删除时同时清理缓存、IndexedDB 和 localStorage 残留。
  remove(key: string): void {
    this.cache.delete(key)

    if (this.ready && this.db) {
      this.idbDelete(key).catch(() => { try { localStorage.removeItem(key) } catch {} })
    } else {
      try { localStorage.removeItem(key) } catch {}
    }

    // 同时清理 localStorage 的残留
    try { localStorage.removeItem(key) } catch {}
  }

  private idbGet(key: string): Promise<HistoryItem[] | undefined> {
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(IDB_STORE, 'readonly')
      const req = tx.objectStore(IDB_STORE).get(key)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }

  private idbPut(key: string, items: HistoryItem[]): Promise<void> {
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(IDB_STORE, 'readwrite')
      const req = tx.objectStore(IDB_STORE).put(items, key)
      req.onsuccess = () => resolve()
      req.onerror = () => reject(req.error)
    })
  }

  private idbDelete(key: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(IDB_STORE, 'readwrite')
      const req = tx.objectStore(IDB_STORE).delete(key)
      req.onsuccess = () => resolve()
      req.onerror = () => reject(req.error)
    })
  }

  private lsPut(key: string, items: HistoryItem[]): void {
    try { localStorage.setItem(key, JSON.stringify(items)) } catch {}
  }

  // 初始化成功后把旧 localStorage 数据迁移到 IndexedDB，保证历史数据连续。
  private async migrateFromLocalStorage(): Promise<void> {
    if (!this.db) return
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (!key || !key.includes('history')) continue
        const raw = localStorage.getItem(key)
        if (!raw) continue
        try {
          const items = JSON.parse(raw)
          if (Array.isArray(items) && items.length > 0 && items[0]?.content !== undefined) {
            // 检查 IndexedDB 中是否已有数据
            const existing = await this.idbGet(key)
            if (!existing || existing.length === 0) {
              await this.idbPut(key, items)
            }
            // 迁移成功后删除 localStorage 中的数据
            localStorage.removeItem(key)
            i-- // 下标回退，因为 removeItem 后长度变了
          }
        } catch { /* 不是有效的 history 数据 */ }
      }
    } catch (err) {
      console.warn('[HistoryStorage] 迁移失败:', err)
    }
  }
}

let storage: HistoryStorage | null = null

function getStorage(): HistoryStorage {
  if (!storage) storage = new HistoryStorage()
  return storage
}

export function createHistoryUtils(storageKey: string, maxHistory: number = 400) {
  const db = getStorage()

  function saveToHistory(content: string) {
    if (!content.trim()) return
    try {
      const history = db.getSync(storageKey)
      const newItem: HistoryItem = {
        id: Date.now().toString(),
        content,
        timestamp: Date.now(),
        size: new Blob([content]).size,
      }

      // 相同内容只保留一份，新的记录始终插到最前面。
      const idx = history.findIndex(item => item.content === content)
      if (idx !== -1) history.splice(idx, 1)

      history.unshift(newItem)
      if (history.length > maxHistory) history.splice(maxHistory)

      db.set(storageKey, history)
    } catch (e) {
      console.error('[History] 保存失败:', e)
    }
  }

  function loadHistory(): HistoryItem[] {
    return db.getSync(storageKey)
  }

  async function loadHistoryAsync(): Promise<HistoryItem[]> {
    return db.getAsync(storageKey)
  }

  function deleteHistoryItem(id: string) {
    try {
      const history = db.getSync(storageKey)
      const filtered = history.filter(item => item.id !== id)
      db.set(storageKey, filtered)
    } catch (e) {
      console.error('[History] 删除失败:', e)
    }
  }

  function clearAllHistory() {
    db.remove(storageKey)
  }

  return { saveToHistory, loadHistory, loadHistoryAsync, deleteHistoryItem, clearAllHistory }
}

export function formatTimeAgo(timestamp: number): string {
  const now = Date.now()
  const diff = now - timestamp
  const seconds = Math.floor(diff / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)
  if (seconds < 60) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  if (hours < 24) return `${hours} 小时前`
  return `${days} 天前`
}

export function createFormatTimeAgo(
  formatters: {
    justNow: string
    minutesAgo: (count: number) => string
    hoursAgo: (count: number) => string
    daysAgo: (count: number) => string
  }
) {
  return (timestamp: number): string => {
    const now = Date.now()
    const diff = now - timestamp
    const seconds = Math.floor(diff / 1000)
    const minutes = Math.floor(seconds / 60)
    const hours = Math.floor(minutes / 60)
    const days = Math.floor(hours / 24)
    if (seconds < 60) return formatters.justNow
    if (minutes < 60) return formatters.minutesAgo(minutes)
    if (hours < 24) return formatters.hoursAgo(hours)
    return formatters.daysAgo(days)
  }
}

export function formatDateTime(timestamp: number): string {
  const date = new Date(timestamp)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hour = String(date.getHours()).padStart(2, '0')
  const minute = String(date.getMinutes()).padStart(2, '0')
  const second = String(date.getSeconds()).padStart(2, '0')
  return `${year}/${month}/${day} ${hour}:${minute}:${second}`
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`
}

export interface HistoryPanelProps {
  storageKey: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onSelect?: (content: string) => void
  currentContent?: string
  maxHistory?: number
  className?: string
  width?: number
  collapsedWidth?: number
  showDelete?: boolean
  showSize?: boolean
  showTime?: boolean
  emptyText?: string
  title?: string
  onSave?: () => void
}

export function HistoryPanel({
  storageKey,
  open: controlledOpen,
  onOpenChange,
  onSelect,
  currentContent,
  maxHistory = 200,
  className,
  width = 200,
  collapsedWidth = 30,
  showDelete = true,
  showSize = true,
  showTime = true,
  emptyText,
  title,
  onSave,
}: HistoryPanelProps) {
  const displayEmptyText = emptyText ?? '还没有浏览记录'
  const displayTitle = title ?? '浏览记录'
  const formatTimeAgoI18n = useCallback(createFormatTimeAgo({
    justNow: '刚刚',
    minutesAgo: (count) => `${count} 分钟前`,
    hoursAgo: (count) => `${count} 小时前`,
    daysAgo: (count) => `${count} 天前`,
  }), [])
  const [internalOpen, setInternalOpen] = useState(false)
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [justSaved, setJustSaved] = useState(false)

  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen
  const setIsOpen = (value: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(value)
    onOpenChange?.(value)
  }

  const { saveToHistory, loadHistoryAsync, deleteHistoryItem, clearAllHistory } = useCallback(
    () => createHistoryUtils(storageKey, maxHistory),
    [storageKey, maxHistory]
  )()

  // 面板打开前就把历史数据准备好，这样展开时不会出现空白闪动。
  useEffect(() => {
    let cancelled = false
    loadHistoryAsync().then(items => {
      if (!cancelled) setHistory(items)
    })
    return () => { cancelled = true }
  }, [storageKey, loadHistoryAsync])

  const handleSave = useCallback(() => {
    if (!currentContent?.trim()) return
    if (onSave) {
      onSave()
    } else {
      saveToHistory(currentContent)
    }
    setJustSaved(true)
    setTimeout(() => setJustSaved(false), 1500)
    loadHistoryAsync().then(setHistory)
  }, [currentContent, onSave, saveToHistory, loadHistoryAsync])

  const handleSelect = (item: HistoryItem) => {
    onSelect?.(item.content)
  }

  const handleDelete = (e: React.MouseEvent, id: string) => {
    e.stopPropagation()
    deleteHistoryItem(id)
    loadHistoryAsync().then(setHistory)
  }

  const handleClearAll = () => {
    clearAllHistory()
    setHistory([])
  }

  return (
    <div
      className={cn(
        "bg-white border-r border-gray-200 border border-gray-200 border-top-0 bg-white  overflow-hidden transition-all duration-300 z-49 flex flex-col flex-shrink-0 h-full",
        className
      )}
      style={{ width: isOpen ? width : collapsedWidth }}
    >
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full h-8 flex bg-gray-50 items-center justify-center text-gray-600 hover:bg-gray-50 border-b border-gray-200"
        title={isOpen ? '收起' : '展开'}
      >
        {isOpen ? <ChevronRight className="w-4 h-4" /> : <History className="w-4 h-4" />}
      </button>

      {!isOpen && (
        <button
          onClick={handleSave}
          disabled={justSaved}
          className="w-full h-8 flex items-center justify-center text-gray-600 hover:bg-gray-50 border-b border-gray-200 disabled:cursor-default"
          title="保存"
        >
          {justSaved ? <Check className="w-4 h-4 text-green-500" /> : <Save className="w-4 h-4" />}
        </button>
      )}

      {isOpen && (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="px-3 py-2 border-b border-gray-100 flex items-center justify-between">
            <span className="text-xs font-medium text-gray-600">{displayTitle}</span>
            <div className="flex items-center gap-2">
              <button
                onClick={handleSave}
                disabled={justSaved || !currentContent?.trim()}
                className="text-xs flex items-center gap-0.5 text-primary hover:text-primary-dark disabled:text-gray-400 disabled:cursor-default transition-colors"
              >
                {justSaved ? <Check className="w-3 h-3" /> : <Save className="w-3 h-3" />}
                {justSaved ? '已保存' : '保存'}
              </button>
              {history.length > 0 && (
                <button
                  onClick={handleClearAll}
                  className="text-xs text-red-500 hover:text-red-600 hover:underline"
                >
                  清除全部
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {history.length === 0 ? (
              <div className="p-4 text-center text-gray-400 text-xs">
                {displayEmptyText}
              </div>
            ) : (
              history.map((item) => (
                <div
                  key={item.id}
                  className="border-b border-gray-100 hover:bg-gray-50 cursor-pointer group"
                  onClick={() => handleSelect(item)}
                >
                  <div className="p-2">
                    <div className="flex items-start justify-between mb-1">
                      <span className="text-xs text-gray-600">{formatTimeAgoI18n(item.timestamp)}</span>
                      {showDelete && (
                        <button
                          onClick={(e) => handleDelete(e, item.id)}
                          className="opacity-0 group-hover:opacity-100 p-0.5 hover:bg-red-50 rounded transition-opacity"
                        >
                          <Trash2 className="w-3 h-3 text-red-600" />
                        </button>
                      )}
                    </div>
                    {(showTime || showSize) && (
                      <div className="text-xs text-gray-500">
                        {showTime && formatDateTime(item.timestamp)}
                        {showTime && showSize && ' · '}
                        {showSize && formatSize(item.size)}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default HistoryPanel
