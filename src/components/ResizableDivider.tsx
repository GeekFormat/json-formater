import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

export default function ResizableDivider({
  onResize,
  height,
  className,
}: {
  height?: string
  className?: string
  onResize: (delta: number) => void
}) {
  const [isDragging, setIsDragging] = useState(false)

  useEffect(() => {
    if (!isDragging) return
    const handleMouseMove = (event: MouseEvent) => onResize(event.movementX)
    const handleMouseUp = () => setIsDragging(false)
    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    return () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [isDragging, onResize])

  return (
    <div
      className={cn('hidden cursor-col-resize items-center justify-center transition-colors md:flex', height, className)}
      onMouseDown={() => setIsDragging(true)}
    >
      <div className="h-8 w-0.5 rounded-full bg-slate-300" />
    </div>
  )
}
