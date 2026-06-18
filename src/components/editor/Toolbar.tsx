'use client'

import { cn } from '@/lib/utils'
import { LucideIcon } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/Tooltip'

export interface ToolbarButtonProps {
  /** 点击回调 */
  onClick?: () => void
  /** 图标组件 */
  icon: LucideIcon
  /** 按钮文本 */
  children?: React.ReactNode
  /** 自定义类名 */
  className?: string
  /** 图标类名 */
  iconClassName?: string
  /** 是否显示文本（响应式） */
  showText?: boolean | 'xl' | 'lg' | 'md' | 'sm'
  /** 是否禁用 */
  disabled?: boolean
  /** 按钮标题 */
  title?: string
  /** 按钮变体 */
  variant?: 'default' | 'danger' | 'primary'
  /** 是否激活状态 */
  active?: boolean
  /** Tooltip 内容（小屏幕时显示） */
  tooltip?: string
}

export function ToolbarButton({
  onClick,
  icon: Icon,
  children,
  className,
  iconClassName,
  showText = 'md',
  disabled = false,
  title,
  variant = 'default',
  active = false,
  tooltip
}: ToolbarButtonProps) {
  const getTextClass = () => {
    if (showText === true) return ''
    if (showText === false) return 'hidden'
    if (showText === 'sm') return 'hidden sm:inline'
    if (showText === 'md') return 'hidden md:inline'
    if (showText === 'lg') return 'hidden lg:inline'
    return 'hidden xl:inline'
  }
  
  const getVariantClass = () => {
    switch (variant) {
      case 'danger':
        return 'text-red-600 hover:bg-red-50'
      case 'primary':
        return active 
          ? 'bg-primary text-white' 
          : 'text-primary hover:bg-primary-light'
      default:
        return active
          ? 'bg-primary text-white'
          : 'text-text-primary hover:bg-bg-secondary'
    }
  }

  const buttonContent = (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn(
        "flex items-center gap-0.5 px-1.5 py-1 text-xs font-medium rounded transition-all disabled:opacity-50 disabled:cursor-not-allowed",
        getVariantClass(),
        className
      )}
    >
      <Icon className={cn("w-3.5 h-3.5", iconClassName)} />
      {children && <span className={getTextClass()}>{children}</span>}
    </button>
  )

  // 如果有 tooltip，包裹 Tooltip 组件（只在文字隐藏时显示 tooltip）
  if (tooltip) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          {buttonContent}
        </TooltipTrigger>
        <TooltipContent className="block md:hidden">{tooltip}</TooltipContent>
      </Tooltip>
    )
  }

  return buttonContent
}

export interface ToolbarGroupProps {
  children: React.ReactNode
  className?: string
  showDivider?: boolean
}

export function ToolbarGroup({ children, className, showDivider = true }: ToolbarGroupProps) {
  return (
    <>
      {showDivider && <div className="w-px h-4 bg-brand-border mx-1" />}
      <div className={cn("flex items-center gap-0.5", className)}>
        {children}
      </div>
    </>
  )
}

export interface ToolbarDropdownProps {
  /** 触发按钮 */
  trigger: React.ReactNode
  /** 下拉内容 */
  children: React.ReactNode
  /** 是否打开 */
  open: boolean
  /** 位置 */
  position?: 'left' | 'right'
  /** 最小宽度 */
  minWidth?: number
  /** 自定义类名 */
  className?: string
}

export function ToolbarDropdown({
  trigger,
  children,
  open,
  position = 'left',
  minWidth = 120,
  className
}: ToolbarDropdownProps) {
  return (
    <div className="relative">
      {trigger}
      {open && (
        <div
          className={cn(
            "absolute top-full mt-1 bg-white border border-brand-border rounded shadow-lg py-1 z-[100]",
            position === 'left' ? 'left-0' : 'right-0',
            className
          )}
          style={{ minWidth }}
        >
          {children}
        </div>
      )}
    </div>
  )
}

export interface ToolbarDropdownItemProps {
  onClick: () => void
  children: React.ReactNode
  className?: string
  disabled?: boolean
}

export function ToolbarDropdownItem({
  onClick,
  children,
  className,
  disabled = false
}: ToolbarDropdownItemProps) {
  const doOnClick = () => {
    onClick?.()
  }
  return (
    <button
      onClick={doOnClick}
      disabled={disabled}
      className={cn(
        "w-full text-left px-3 py-1.5 text-xs text-text-primary hover:bg-bg-secondary transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
        className
      )}
    >
      {children}
    </button>
  )
}

export default ToolbarButton
