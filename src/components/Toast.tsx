import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, Check, Info } from 'lucide-react'
import { cn } from '@/lib/utils'

export type ToastType = 'success' | 'error' | 'info'

export default function Toast({
  message,
  type,
  onClose,
  duration = 2000,
}: {
  message: string
  type: ToastType
  onClose: () => void
  duration?: number
}) {
  const [mounted, setMounted] = useState(false)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    let closeTimer: ReturnType<typeof setTimeout> | undefined
    const openFrame = requestAnimationFrame(() => setVisible(true))
    const hideTimer = setTimeout(() => {
      setVisible(false)
      closeTimer = setTimeout(onClose, 220)
    }, duration)

    return () => {
      cancelAnimationFrame(openFrame)
      clearTimeout(hideTimer)
      if (closeTimer) clearTimeout(closeTimer)
    }
  }, [duration, onClose])

  if (!mounted) return null

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[100] flex items-end justify-center px-3 pb-4 pt-4 md:items-start">
      <div
        className={cn(
          'pointer-events-auto flex w-full max-w-[560px] items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium shadow-lg ring-1 backdrop-blur transition-all duration-200 md:w-auto md:min-w-[280px]',
          visible ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0',
          type === 'success' && 'bg-emerald-500/95 text-white ring-emerald-400/30',
          type === 'error' && 'bg-rose-500/95 text-white ring-rose-400/30',
          type === 'info' && 'bg-slate-900/95 text-white ring-slate-700/40'
        )}
      >
        {type === 'success' ? <Check className="h-4 w-4 flex-shrink-0" /> : type === 'error' ? <AlertCircle className="h-4 w-4 flex-shrink-0" /> : <Info className="h-4 w-4 flex-shrink-0" />}
        <span className="min-w-0 flex-1 break-words">{message}</span>
      </div>
    </div>,
    document.body
  )
}
