'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  ArrowDownAZ,
  Brain,
  Code2,
  Copy,
  Download,
  FileJson,
  Minimize2,
  Minus,
  Plus,
  Shrink,
  Trash2,
  TreePine,
  Upload,
  Wand2,
  Waypoints,
} from 'lucide-react'
import LZString from 'lz-string'
import { LeftPanel, RightPanel, ToolbarButton, createHistoryUtils } from '@/components/editor'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/DropdownMenu'
import ResizableDivider from '@/components/ResizableDivider'
import SharedToast from '@/components/Toast'
import { cn } from '@/lib/utils'
import { CODE_LANGUAGE_OPTIONS, HISTORY_KEY } from '../config'
import { useJsonFormatter } from '../hooks/useJsonFormatter'
import {
  decodeUnicodeText,
  deleteNodeAtPath,
  downloadTextFile,
  encodeUnicodeText,
  escapeInputText,
  joinNodePath,
  formatCopiedPath,
  formatParseErrorLocation,
  unescapeInputText,
  updateNodeAtPath,
  writeClipboard,
} from '../utils'

const { loadHistoryAsync } = createHistoryUtils(HISTORY_KEY)
const TOOL_URL_EN = 'https://geekformat.com/json/format/'
const TOOL_URL_ZH = 'https://geekformat.com/zh-CN/json/format/'
const GITHUB_URL = 'https://github.com/GeekFormat/json-formater'

type ToastState = {
  message: string
  type: 'success' | 'error' | 'info'
}

type MindMapNode = {
  key: string
  label: string
  value?: string
  type: 'object' | 'array' | 'leaf'
  path: string
  children: MindMapNode[]
  childCount: number
  depth: number
  width: number
  height: number
  collapsed: boolean
  visibleCount: number
  branchSpan: number
  x: number
  y: number
  textWidth: number
}

type MindMapEdge = {
  id: string
  from: string
  to: string
}

type MindMapLayout = {
  nodes: MindMapNode[]
  edges: MindMapEdge[]
  width: number
  height: number
}

const MINDMAP_NODE_HEIGHT = 28
const MINDMAP_DOT_RADIUS = 4
const MINDMAP_ROOT_DISTANCE = 124
const MINDMAP_DEPTH_DISTANCE = 138
const MINDMAP_ROW_GAP = 44
const MINDMAP_CANVAS_PADDING_X = 86
const MINDMAP_CANVAS_PADDING_Y = 72
const MINDMAP_LABEL_GAP = 10
const MINDMAP_GRID_SIZE = 24
const MINDMAP_FONT_SIZE = 13
const MINDMAP_FONT_FAMILY = "'JetBrains Mono', 'Fira Code', 'SF Mono', Consolas, monospace"
const MINDMAP_BG = '#f8fafc'
const MINDMAP_GRID_LINE = 'rgba(148, 163, 184, 0.18)'
const MINDMAP_EDGE = 'rgba(22, 163, 74, 0.42)'
const MINDMAP_EDGE_ACTIVE = 'rgba(59, 130, 246, 0.7)'
const MINDMAP_ROOT_DOT = '#16a34a'
const MINDMAP_BRANCH_DOT = '#22c55e'
const MINDMAP_LEAF_DOT = '#3b82f6'
const MINDMAP_KEY_TEXT = '#4c1d95'
const MINDMAP_VALUE_TEXT = '#2563eb'
const MINDMAP_ROOT_TEXT = '#14532d'
const MINDMAP_NODE_BADGE_BG = 'rgba(220, 252, 231, 0.92)'
const MINDMAP_NODE_BADGE_TEXT = '#15803d'
const MINDMAP_HINT_TEXT = '#64748b'
const MINDMAP_META_TEXT = '#64748b'

function formatMindMapValue(value: unknown) {
  if (value === null) return 'null'
  if (value === undefined) return 'undefined'
  if (typeof value === 'boolean' || typeof value === 'number') return String(value)
  if (typeof value === 'string') return value.length > 30 ? `"${value.slice(0, 27)}..."` : `"${value}"`
  return String(value)
}

function truncateMindMapText(value: string, maxLength: number) {
  if (value.length <= maxLength) return value
  return `${value.slice(0, Math.max(0, maxLength - 3))}...`
}

let cachedMindMapMeasureContext: CanvasRenderingContext2D | null | undefined

function getMindMapMeasureContext() {
  if (cachedMindMapMeasureContext !== undefined) return cachedMindMapMeasureContext
  if (typeof document === 'undefined') {
    cachedMindMapMeasureContext = null
    return cachedMindMapMeasureContext
  }
  cachedMindMapMeasureContext = document.createElement('canvas').getContext('2d')
  return cachedMindMapMeasureContext
}

function measureMindMapText(text: string, fontSize = MINDMAP_FONT_SIZE, weight = 600) {
  const context = getMindMapMeasureContext()
  if (!context) return text.length * fontSize * 0.62
  context.font = `${weight} ${fontSize}px ${MINDMAP_FONT_FAMILY}`
  return context.measureText(text).width
}

function getMindMapNodeLabel(key: string, value?: string) {
  const safeKey = truncateMindMapText(key, 28)
  if (value === undefined) return safeKey
  return `${safeKey}: ${truncateMindMapText(value, 26)}`
}

function computeMindMapNodeWidth(label: string, badgeText?: string) {
  const labelWidth = measureMindMapText(label, MINDMAP_FONT_SIZE, 600)
  const badgeWidth = badgeText ? measureMindMapText(badgeText, 11, 700) + 20 : 0
  return Math.max(52, Math.min(labelWidth + badgeWidth, 320))
}

function roundSvgCoordinate(value: number) {
  return Math.round(value * 2) / 2
}

function activeDotRing(color: string) {
  if (color.startsWith('#') && (color.length === 7 || color.length === 4)) {
    const normalized = color.length === 4
      ? `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}`
      : color
    const red = Number.parseInt(normalized.slice(1, 3), 16)
    const green = Number.parseInt(normalized.slice(3, 5), 16)
    const blue = Number.parseInt(normalized.slice(5, 7), 16)
    return `rgba(${red}, ${green}, ${blue}, 0.16)`
  }
  return 'rgba(59, 130, 246, 0.14)'
}

function buildMindMapTree(
  data: unknown,
  label: string,
  path: string,
  expandedPaths: Set<string>,
  depth = 0,
  maxDepth = 50
): MindMapNode {
  if (depth >= maxDepth) {
    const nodeLabel = getMindMapNodeLabel(label, '...')
    const textWidth = computeMindMapNodeWidth(nodeLabel)
    return { key: label, label: nodeLabel, value: '...', type: 'leaf', path, children: [], childCount: 0, depth, width: textWidth, height: MINDMAP_NODE_HEIGHT, collapsed: false, visibleCount: 1, branchSpan: 1, x: 0, y: 0, textWidth }
  }

  if (data === null || typeof data !== 'object') {
    const value = formatMindMapValue(data)
    const nodeLabel = getMindMapNodeLabel(label, value)
    const textWidth = computeMindMapNodeWidth(nodeLabel)
    return { key: label, label: nodeLabel, value, type: 'leaf', path, children: [], childCount: 0, depth, width: textWidth, height: MINDMAP_NODE_HEIGHT, collapsed: false, visibleCount: 1, branchSpan: 1, x: 0, y: 0, textWidth }
  }

  const isArray = Array.isArray(data)
  const entries = isArray
    ? data.map((item, index) => [String(index), item] as const)
    : Object.entries(data as Record<string, unknown>)
  const children = entries.map(([entryKey, entryValue]) =>
    buildMindMapTree(entryValue, isArray ? `[${entryKey}]` : entryKey, joinNodePath(path, entryKey), expandedPaths, depth + 1, maxDepth)
  )
  const collapsed = path !== 'root' && !expandedPaths.has(path)
  const visibleCount = 1 + (collapsed ? 0 : children.reduce((sum, child) => sum + child.visibleCount, 0))
  const branchSpan = Math.max(1, collapsed ? 1 : children.reduce((sum, child) => sum + child.branchSpan, 0))
  const badgeText = collapsed && children.length > 0 ? String(children.length) : undefined
  const nodeLabel = depth === 0 ? label : getMindMapNodeLabel(label)
  const textWidth = computeMindMapNodeWidth(nodeLabel, badgeText)

  return { key: label, label: nodeLabel, type: isArray ? 'array' : 'object', path, children, childCount: children.length, depth, width: textWidth, height: MINDMAP_NODE_HEIGHT, collapsed, visibleCount, branchSpan, x: 0, y: 0, textWidth }
}

function flattenMindMapLayout(node: MindMapNode, nodes: MindMapNode[], edges: MindMapEdge[]) {
  nodes.push(node)
  if (node.collapsed) return
  node.children.forEach((child) => {
    edges.push({ id: `${node.path}->${child.path}`, from: node.path, to: child.path })
    flattenMindMapLayout(child, nodes, edges)
  })
}

function positionMindMapRows(node: MindMapNode, leftEdgeX: number, startY: number): number {
  node.x = leftEdgeX
  if (node.collapsed || node.children.length === 0) {
    node.y = startY
    return startY + MINDMAP_ROW_GAP
  }

  const childLeft = leftEdgeX + (node.path === 'root' ? MINDMAP_ROOT_DISTANCE : MINDMAP_DEPTH_DISTANCE)
  let cursorY = startY
  node.children.forEach((child) => {
    cursorY = positionMindMapRows(child, childLeft, cursorY)
  })
  const firstChild = node.children[0]
  const lastChild = node.children[node.children.length - 1]
  node.y = (firstChild.y + lastChild.y) / 2
  return cursorY
}

function buildMindMapLayout(data: unknown, expandedPaths: Set<string>): MindMapLayout {
  const root = buildMindMapTree(data, 'ROOT', 'root', new Set(['root', ...expandedPaths]), 0)
  root.collapsed = false
  root.label = 'ROOT'
  root.textWidth = computeMindMapNodeWidth(root.label)
  root.width = root.textWidth
  positionMindMapRows(root, 0, 0)

  const nodes: MindMapNode[] = []
  const edges: MindMapEdge[] = []
  flattenMindMapLayout(root, nodes, edges)

  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY

  nodes.forEach((node) => {
    const badgeWidth = node.collapsed && node.childCount > 0 ? measureMindMapText(String(node.childCount), 11, 700) + 22 : 0
    minX = Math.min(minX, node.x - MINDMAP_DOT_RADIUS)
    minY = Math.min(minY, node.y - MINDMAP_NODE_HEIGHT / 2)
    maxX = Math.max(maxX, node.x + MINDMAP_LABEL_GAP + node.textWidth + badgeWidth)
    maxY = Math.max(maxY, node.y + MINDMAP_NODE_HEIGHT / 2)
  })

  nodes.forEach((node) => {
    node.x = node.x - minX + MINDMAP_CANVAS_PADDING_X
    node.y = node.y - minY + MINDMAP_CANVAS_PADDING_Y
  })

  return {
    nodes,
    edges,
    width: Math.max(280, maxX - minX + MINDMAP_CANVAS_PADDING_X * 2),
    height: Math.max(220, maxY - minY + MINDMAP_CANVAS_PADDING_Y * 2),
  }
}

function JsonMindMapViewer({
  data,
  expanded,
  onToggle,
}: {
  data: unknown
  expanded: Set<string>
  onToggle: (path: string) => void
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const graph = useMemo(() => buildMindMapLayout(data, expanded), [data, expanded])
  const [hoveredPath, setHoveredPath] = useState<string | null>(null)
  const [cameraState, setCameraState] = useState({ x: 0, y: 0, scale: 1 })
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 })
  const cameraRef = useRef(cameraState)
  const hasAutoFittedRef = useRef(false)
  const dragRef = useRef({ dragging: false, moved: false, startX: 0, startY: 0, startCamX: 0, startCamY: 0 })

  const setCamera = useCallback((updater: { x: number; y: number; scale: number } | ((current: { x: number; y: number; scale: number }) => { x: number; y: number; scale: number })) => {
    setCameraState((current) => {
      const next = typeof updater === 'function' ? updater(current) : updater
      cameraRef.current = next
      return next
    })
  }, [])

  const fitToScreen = useCallback(() => {
    const container = containerRef.current
    if (!container) return
    const rect = container.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    const scale = Math.min(rect.width / graph.width, rect.height / graph.height, 1.25)
    setCamera({
      x: (rect.width - graph.width * scale) / 2,
      y: (rect.height - graph.height * scale) / 2,
      scale,
    })
  }, [graph.height, graph.width, setCamera])

  useEffect(() => {
    cameraRef.current = cameraState
  }, [cameraState])

  useEffect(() => {
    const container = containerRef.current
    if (!container || typeof ResizeObserver === 'undefined') return
    const updateViewport = () => {
      const rect = container.getBoundingClientRect()
      setViewportSize({ width: rect.width, height: rect.height })
    }
    updateViewport()
    const observer = new ResizeObserver(() => {
      updateViewport()
      hasAutoFittedRef.current = false
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (!hasAutoFittedRef.current) {
        fitToScreen()
        hasAutoFittedRef.current = true
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [fitToScreen, graph])

  useEffect(() => {
    hasAutoFittedRef.current = false
  }, [data])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = container.getBoundingClientRect()
      const current = cameraRef.current
      const pointerX = event.clientX - rect.left
      const pointerY = event.clientY - rect.top
      const nextScale = Math.max(0.24, Math.min(2.4, event.deltaY > 0 ? current.scale * 0.92 : current.scale * 1.08))
      const worldX = (pointerX - current.x) / current.scale
      const worldY = (pointerY - current.y) / current.scale
      setCamera({
        x: pointerX - worldX * nextScale,
        y: pointerY - worldY * nextScale,
        scale: nextScale,
      })
    }
    container.addEventListener('wheel', handleWheel, { passive: false })
    return () => container.removeEventListener('wheel', handleWheel)
  }, [setCamera])

  const zoomByFactor = useCallback((factor: number) => {
    const container = containerRef.current
    if (!container) return
    const rect = container.getBoundingClientRect()
    const current = cameraRef.current
    const nextScale = Math.max(0.24, Math.min(2.4, current.scale * factor))
    const worldX = (rect.width / 2 - current.x) / current.scale
    const worldY = (rect.height / 2 - current.y) / current.scale
    setCamera({
      x: rect.width / 2 - worldX * nextScale,
      y: rect.height / 2 - worldY * nextScale,
      scale: nextScale,
    })
  }, [setCamera])

  const nodeMap = useMemo(() => new Map(graph.nodes.map((node) => [node.path, node])), [graph.nodes])
  const viewBox = useMemo(() => {
    const width = viewportSize.width > 0 ? viewportSize.width / cameraState.scale : graph.width
    const height = viewportSize.height > 0 ? viewportSize.height / cameraState.scale : graph.height
    return { minX: -cameraState.x / cameraState.scale, minY: -cameraState.y / cameraState.scale, width, height }
  }, [cameraState.scale, cameraState.x, cameraState.y, graph.height, graph.width, viewportSize.height, viewportSize.width])

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden bg-slate-50"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        setHoveredPath(null)
        dragRef.current = { dragging: true, moved: false, startX: event.clientX, startY: event.clientY, startCamX: cameraRef.current.x, startCamY: cameraRef.current.y }
      }}
      onPointerMove={(event) => {
        if (!dragRef.current.dragging) return
        const deltaX = event.clientX - dragRef.current.startX
        const deltaY = event.clientY - dragRef.current.startY
        if (Math.abs(deltaX) > 2 || Math.abs(deltaY) > 2) dragRef.current.moved = true
        setCamera((current) => ({ ...current, x: dragRef.current.startCamX + deltaX, y: dragRef.current.startCamY + deltaY }))
      }}
      onPointerUp={() => {
        dragRef.current.dragging = false
      }}
      onPointerCancel={() => {
        dragRef.current.dragging = false
      }}
      style={{
        touchAction: 'none',
        backgroundColor: MINDMAP_BG,
        backgroundImage: `linear-gradient(${MINDMAP_GRID_LINE} 1px, transparent 1px), linear-gradient(90deg, ${MINDMAP_GRID_LINE} 1px, transparent 1px)`,
        backgroundSize: `${MINDMAP_GRID_SIZE}px ${MINDMAP_GRID_SIZE}px`,
      }}
    >
      <svg className="absolute inset-0 h-full w-full" viewBox={`${viewBox.minX} ${viewBox.minY} ${viewBox.width} ${viewBox.height}`} preserveAspectRatio="xMinYMin meet">
        {graph.edges.map((edge) => {
          const from = nodeMap.get(edge.from)
          const to = nodeMap.get(edge.to)
          if (!from || !to) return null
          const startX = roundSvgCoordinate(from.x)
          const startY = roundSvgCoordinate(from.y)
          const endX = roundSvgCoordinate(to.x)
          const endY = roundSvgCoordinate(to.y)
          const deltaX = Math.max(24, (endX - startX) * 0.46)
          const active = hoveredPath === from.path || hoveredPath === to.path
          return (
            <path
              key={edge.id}
              d={`M ${startX} ${startY} C ${roundSvgCoordinate(startX + deltaX)} ${startY}, ${roundSvgCoordinate(endX - deltaX)} ${endY}, ${endX} ${endY}`}
              fill="none"
              stroke={active ? MINDMAP_EDGE_ACTIVE : MINDMAP_EDGE}
              strokeWidth={active ? 1.8 : 1.2}
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          )
        })}

        {graph.nodes.map((node) => {
          const isRoot = node.path === 'root'
          const isHovered = hoveredPath === node.path
          const badgeText = node.collapsed && node.childCount > 0 ? String(node.childCount) : null
          const badgeWidth = badgeText ? measureMindMapText(badgeText, 11, 700) + 20 : 0
          const dotColor = isRoot ? MINDMAP_ROOT_DOT : node.childCount > 0 ? MINDMAP_BRANCH_DOT : MINDMAP_LEAF_DOT
          const keyText = isRoot ? 'ROOT' : node.key
          const valueText = !isRoot && node.value !== undefined ? `: ${node.value}` : ''
          const keyWidth = measureMindMapText(keyText, MINDMAP_FONT_SIZE, 600)
          return (
            <g
              key={node.path}
              style={{ cursor: node.childCount > 0 ? 'pointer' : 'default', opacity: isHovered || hoveredPath === null ? 1 : 0.74 }}
              onMouseEnter={() => setHoveredPath(node.path)}
              onMouseLeave={() => setHoveredPath((current) => (current === node.path ? null : current))}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation()
                if (dragRef.current.moved) {
                  dragRef.current.moved = false
                  return
                }
                if (node.childCount > 0) onToggle(node.path)
              }}
            >
              {isHovered ? <circle cx={roundSvgCoordinate(node.x)} cy={roundSvgCoordinate(node.y)} r={roundSvgCoordinate(MINDMAP_DOT_RADIUS + 5)} fill={activeDotRing(dotColor)} /> : null}
              <circle cx={roundSvgCoordinate(node.x)} cy={roundSvgCoordinate(node.y)} r={MINDMAP_DOT_RADIUS} fill={dotColor} />
              <text x={roundSvgCoordinate(node.x + MINDMAP_LABEL_GAP)} y={roundSvgCoordinate(node.y + 4.5)} fontSize={MINDMAP_FONT_SIZE} fontWeight={600} fill={isRoot ? MINDMAP_ROOT_TEXT : MINDMAP_KEY_TEXT}>
                {keyText}
                {valueText ? <tspan fill={MINDMAP_VALUE_TEXT}>{valueText}</tspan> : null}
              </text>
              {badgeText ? (
                <g>
                  <rect x={roundSvgCoordinate(node.x + MINDMAP_LABEL_GAP + node.textWidth + 10)} y={roundSvgCoordinate(node.y - 9)} width={roundSvgCoordinate(badgeWidth)} height={18} rx={9} fill={MINDMAP_NODE_BADGE_BG} />
                  <text x={roundSvgCoordinate(node.x + MINDMAP_LABEL_GAP + node.textWidth + 10 + badgeWidth / 2)} y={roundSvgCoordinate(node.y + 4)} textAnchor="middle" fontSize={11} fontWeight={700} fill={MINDMAP_NODE_BADGE_TEXT}>
                    {badgeText}
                  </text>
                </g>
              ) : null}
              {!isRoot && node.childCount > 0 ? (
                <text x={roundSvgCoordinate(node.x - 16)} y={roundSvgCoordinate(node.y + 4)} fontSize={11} fill="#64748b">
                  {node.collapsed ? '+' : '−'}
                </text>
              ) : null}
            </g>
          )
        })}
      </svg>

      <div className="pointer-events-none absolute left-3 top-3 text-[10px] font-medium" style={{ color: MINDMAP_HINT_TEXT }}>
        拖拽平移，滚轮缩放，点击节点展开/折叠
      </div>

      <div className="pointer-events-none absolute bottom-3 right-3 rounded-full border border-white/80 bg-white/90 px-3 py-1 text-[10px] shadow-sm backdrop-blur" style={{ color: MINDMAP_META_TEXT }}>
        {graph.nodes.length} nodes · {Math.round(cameraState.scale * 100)}%
      </div>

      <div className="absolute bottom-12 right-3 flex flex-col gap-2">
        <button
          type="button"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => zoomByFactor(1.16)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/80 bg-white/90 text-slate-600 shadow-sm backdrop-blur transition-colors hover:bg-white"
          aria-label="Zoom in"
          title="Zoom in"
        >
          <Plus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => zoomByFactor(0.86)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/80 bg-white/90 text-slate-600 shadow-sm backdrop-blur transition-colors hover:bg-white"
          aria-label="Zoom out"
          title="Zoom out"
        >
          <Minus className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}

// 这个轻量包装只是为了把 toast 判空逻辑留在页面顶部，避免 JSX 主体里反复判断。
function Toast({ toast, onClose }: { toast: ToastState | null; onClose: () => void }) {
  if (!toast) return null
  return <SharedToast message={toast.message} type={toast.type} onClose={onClose} />
}

function ErrorState({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action?: React.ReactNode
}) {
  return (
    <div className="m-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
      <p className="font-medium">{title}</p>
      <p className="mt-1 break-words text-xs text-rose-600">{description}</p>
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  )
}

function ViewButton({
  active,
  label,
  onClick,
  icon,
}: {
  active: boolean
  label: string
  onClick: () => void
  icon?: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-all',
        active ? 'bg-primary text-white' : 'text-gray-600 hover:bg-gray-50'
      )}
    >
      {icon}
      <span>{label}</span>
    </button>
  )
}

function JsonTreeNode({
  label,
  value,
  depth = 0,
}: {
  label?: string
  value: unknown
  depth?: number
}) {
  const [expanded, setExpanded] = useState(depth < 1)
  const isObject = value !== null && typeof value === 'object'

  // 基础树视图优先保证可读和可维护，先不把编辑、路径复制等复杂交互混进来。
  if (!isObject) {
    return (
      <div className="font-mono text-sm leading-6" style={{ paddingLeft: `${depth * 18}px` }}>
        {label ? <span className="text-fuchsia-700">"{label}"</span> : null}
        {label ? <span className="text-slate-400">: </span> : null}
        <span className="break-all text-slate-700">{JSON.stringify(value)}</span>
      </div>
    )
  }

  const entries = Array.isArray(value)
    ? value.map((item, index) => [String(index), item] as const)
    : Object.entries(value as Record<string, unknown>)

  return (
    <div style={{ paddingLeft: `${depth * 18}px` }}>
      <button
        type="button"
        onClick={() => setExpanded((current) => !current)}
        className="flex items-center gap-2 font-mono text-sm leading-6 text-slate-700"
      >
        <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-slate-200 text-xs">
          {expanded ? '−' : '+'}
        </span>
        {label ? <span className="text-fuchsia-700">"{label}"</span> : <span className="text-emerald-700">ROOT</span>}
        <span className="text-slate-400">{Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`}</span>
      </button>
      {expanded ? (
        <div className="mt-1 space-y-0.5">
          {entries.map(([childKey, childValue]) => (
            <JsonTreeNode key={`${depth}-${childKey}`} label={childKey} value={childValue} depth={depth + 1} />
          ))}
        </div>
      ) : null}
    </div>
  )
}

export default function JsonFormatPage() {
  const {
    input,
    setInput,
    editorValue,
    setEditorValue,
    handleEditorValueChange,
    indentSize,
    fontSize,
    viewMode,
    setViewMode,
    selectedCodeLang,
    setSelectedCodeLang,
    selectedCodeTarget,
    snapshot,
    parsedDocument,
    stats,
    snapshotLoading,
    mindmapExpandedNodes,
    setMindmapExpandedNodes,
    codePreview,
    codePreviewLoading,
    codePreviewError,
    yamlPreview,
    yamlPreviewLoading,
    yamlPreviewError,
    xmlPreview,
    xmlPreviewLoading,
    xmlPreviewError,
    tomlPreview,
    tomlPreviewLoading,
    tomlPreviewError,
    worker,
    resetPreviews,
  } = useJsonFormatter()

  const [toast, setToast] = useState<ToastState | null>(null)
  const [fullscreenEditor, setFullscreenEditor] = useState(false)
  const [sortDescending, setSortDescending] = useState(false)

  const showToast = useCallback((message: string, type: ToastState['type']) => {
    setToast({ message, type })
  }, [])

  useEffect(() => {
    // 页面首次加载时优先从分享 hash 恢复内容，没有 hash 再尝试历史记录。
    const hash = window.location.hash
    if (hash.startsWith('#d=')) {
      const decoded = LZString.decompressFromEncodedURIComponent(hash.slice(3))
      if (decoded) {
        setEditorValue(decoded)
        setInput(decoded)
        return
      }
    }

    void loadHistoryAsync().then((history) => {
      if (history[0]?.content) {
        setEditorValue(history[0].content)
        setInput(history[0].content)
      }
    })
  }, [setEditorValue, setInput])

  const parseErrorLocation = useMemo(() => formatParseErrorLocation(snapshot.error), [snapshot.error])
  const canFix = !!snapshot.fixedText

  const rightValue = useMemo(() => {
    if (viewMode === 'code') return codePreview
    if (viewMode === 'yaml') return yamlPreview
    if (viewMode === 'xml') return xmlPreview
    if (viewMode === 'toml') return tomlPreview
    return snapshot.formatted || input
  }, [codePreview, input, snapshot.formatted, tomlPreview, viewMode, xmlPreview, yamlPreview])

  const rightLangKey = useMemo(() => {
    if (viewMode === 'code') return selectedCodeTarget.langKey
    if (viewMode === 'yaml') return 'yaml'
    if (viewMode === 'xml') return 'xml'
    if (viewMode === 'toml') return 'toml'
    return 'json'
  }, [selectedCodeTarget.langKey, viewMode])

  const rightFileName = useMemo(() => {
    if (viewMode === 'code') return selectedCodeTarget.filename
    if (viewMode === 'yaml') return 'config.yaml'
    if (viewMode === 'xml') return 'output.xml'
    if (viewMode === 'toml') return 'config.toml'
    return 'preview.json'
  }, [selectedCodeTarget.filename, viewMode])

  const activePreviewError = codePreviewError || yamlPreviewError || xmlPreviewError || tomlPreviewError
  const activePreviewLoading = codePreviewLoading || yamlPreviewLoading || xmlPreviewLoading || tomlPreviewLoading

  const handleResize = useCallback((delta: number) => {
    const container = document.querySelector('[data-split="json-format"]') as HTMLElement | null
    const leftPane = document.getElementById('json-format-left') as HTMLElement | null
    if (!container || !leftPane) return

    const containerWidth = container.getBoundingClientRect().width
    const leftWidthPx = leftPane.getBoundingClientRect().width
    const nextWidthPx = Math.min(Math.max(leftWidthPx + delta, containerWidth * 0.3), containerWidth * 0.8)
    leftPane.style.width = `${nextWidthPx}px`
  }, [])

  const formatJson = useCallback(() => {
    if (!input.trim()) return

    if (snapshot.rawValid) {
      setEditorValue(snapshot.formatted)
      setInput(snapshot.formatted)
      showToast('格式化完成', 'success')
      return
    }

    if (snapshot.fixedText) {
      setEditorValue(snapshot.fixedText)
      setInput(snapshot.fixedText)
      showToast('容错格式化完成', 'success')
      return
    }

    showToast('无法格式化：JSON 格式错误', 'error')
  }, [input, setEditorValue, setInput, showToast, snapshot.fixedText, snapshot.formatted, snapshot.rawValid])

  const compressJson = useCallback(() => {
    void worker.post({
      action: 'compress',
      version: parsedDocument.version,
      jsonData: snapshot.formatted || input,
    }).then((response) => {
      const nextValue = response.result || ''
      setEditorValue(nextValue)
      setInput(nextValue)
      showToast('压缩完成', 'success')
    }).catch(() => {
      showToast('无法压缩：JSON 格式错误', 'error')
    })
  }, [input, parsedDocument.version, setEditorValue, setInput, showToast, snapshot.formatted, worker])

  const sortKeysJson = useCallback(() => {
    const nextDescending = !sortDescending
    void worker.post({
      action: 'sort',
      version: parsedDocument.version,
      jsonData: snapshot.formatted || input,
      indentSize,
      descending: nextDescending,
    }).then((response) => {
      const nextValue = response.result || ''
      setEditorValue(nextValue)
      setInput(nextValue)
      setSortDescending(nextDescending)
      showToast(nextDescending ? '键名已反向排序（Z-A）' : '键名已正向排序（A-Z）', 'success')
    }).catch(() => {
      showToast('无法格式化：JSON 格式错误', 'error')
    })
  }, [indentSize, input, parsedDocument.version, setEditorValue, setInput, showToast, snapshot.formatted, sortDescending, worker])

  const fixJson = useCallback(() => {
    if (!snapshot.fixedText) {
      showToast(`无法修复：${snapshot.error?.raw || '未知错误'}`, 'error')
      return
    }

    setEditorValue(snapshot.fixedText)
    setInput(snapshot.fixedText)
    showToast(
      snapshot.fixKind === 'lossy'
        ? '自动修复改变了值的类型，请检查结果。'
        : '自动修复成功',
      snapshot.fixKind === 'lossy' ? 'info' : 'success'
    )
  }, [setEditorValue, setInput, showToast, snapshot.error?.raw, snapshot.fixKind, snapshot.fixedText])

  const loadSample = useCallback(() => {
    const sample = {
      name: 'JSON 格式化工具',
      description: '一款简洁的在线 JSON 格式化工具',
      features: ['格式化', '压缩', '树形预览', '代码转换'],
      version: '2.0.0',
      author: {
        name: 'GeekFormat',
        url: 'https://geekformat.com',
      },
      stats: {
        users: 10000,
        rating: 4.8,
      },
      supported: true,
    }

    const nextValue = JSON.stringify(sample, null, 2)
    setEditorValue(nextValue)
    setInput(nextValue)
    showToast('示例已加载', 'success')
  }, [setEditorValue, setInput, showToast])

  const clearAll = useCallback(() => {
    setEditorValue('')
    setInput('')
    resetPreviews()
    setViewMode('tree')
    setSortDescending(false)
  }, [resetPreviews, setEditorValue, setInput, setViewMode])

  const copyEditorContent = useCallback(async () => {
    try {
      await writeClipboard(snapshot.formatted || input)
      showToast('复制成功', 'success')
    } catch {
      showToast('复制失败', 'error')
    }
  }, [input, showToast, snapshot.formatted])

  const copyShareUrl = useCallback(async () => {
    try {
      const nextHash = input ? `#d=${LZString.compressToEncodedURIComponent(input)}` : ''
      const url = `${window.location.pathname}${window.location.search}${nextHash}`
      window.history.replaceState(null, '', url)
      await writeClipboard(window.location.href)
      showToast('复制成功', 'success')
    } catch {
      showToast('复制失败', 'error')
    }
  }, [input, showToast])

  const handleUpload = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    const reader = new FileReader()
    reader.onload = () => {
      const nextValue = String(reader.result || '')
      setEditorValue(nextValue)
      setInput(nextValue)
      showToast('上传成功', 'success')
    }
    reader.onerror = () => {
      showToast('文件读取失败', 'error')
    }
    reader.readAsText(file)
    event.target.value = ''
  }, [setEditorValue, setInput, showToast])

  const transformEditorValue = useCallback((transformer: (value: string) => string, successText: string) => {
    if (!editorValue) return
    const nextValue = transformer(editorValue)
    setEditorValue(nextValue)
    setInput(nextValue)
    showToast(successText, 'success')
  }, [editorValue, setEditorValue, setInput, showToast])

  const downloadPreview = useCallback(() => {
    if (!rightValue) {
      showToast('没有内容可下载', 'error')
      return
    }

    let mimeType = 'application/json;charset=utf-8'
    if (viewMode === 'code') mimeType = selectedCodeTarget.mimeType
    if (viewMode === 'yaml') mimeType = 'application/x-yaml;charset=utf-8'
    if (viewMode === 'xml') mimeType = 'application/xml;charset=utf-8'
    if (viewMode === 'toml') mimeType = 'application/toml;charset=utf-8'

    downloadTextFile(rightValue, rightFileName, mimeType)
    showToast('下载成功', 'success')
  }, [rightFileName, rightValue, selectedCodeTarget.mimeType, showToast, viewMode])

  const copyPreviewContent = useCallback(async () => {
    if (!rightValue) {
      showToast('没有内容可复制', 'error')
      return
    }

    try {
      await writeClipboard(rightValue)
      showToast('复制成功', 'success')
    } catch {
      showToast('复制失败', 'error')
    }
  }, [rightValue, showToast])

  const toggleMindmapNode = useCallback((path: string) => {
    if (path === 'root') return
    setMindmapExpandedNodes((current) => {
      const next = new Set(current)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [setMindmapExpandedNodes])

  const treeContent = parsedDocument.data !== null
    ? viewMode === 'mindmap'
      ? <JsonMindMapViewer data={parsedDocument.data} expanded={mindmapExpandedNodes} onToggle={toggleMindmapNode} />
      : <JsonTreeNode value={parsedDocument.data} />
    : null

  const rightChildren = (viewMode === 'tree' || viewMode === 'mindmap')
    ? (
      snapshotLoading ? (
        <div className="flex h-full items-center justify-center text-sm text-slate-400">正在解析 JSON…</div>
      ) : treeContent
    )
    : undefined

  const errorNode = activePreviewError
    ? (
      <ErrorState
        title="代码转换失败"
        description={activePreviewError}
      />
    )
    : snapshot.error && viewMode === 'tree'
      ? (
        <ErrorState
          title="解析失败"
          description={`${snapshot.error.raw}${parseErrorLocation ? ` · ${parseErrorLocation}` : ''}`}
          action={canFix ? (
            <button
              type="button"
              onClick={fixJson}
              className="rounded bg-rose-500 px-3 py-1.5 text-xs font-medium text-white"
            >
              尝试修复
            </button>
          ) : undefined}
        />
      )
      : null

  return (
    <>
      <Toast toast={toast} onClose={() => setToast(null)} />
      <div className="mx-auto flex h-screen min-h-0 flex-col overflow-hidden bg-stone-100">
        <div className="relative overflow-hidden border-b border-stone-300 bg-[linear-gradient(135deg,_#fffdf8_0%,_#f6f0e1_100%)] px-4 py-3 shadow-[inset_0_-1px_0_rgba(120,113,108,0.08)]">
          <div className="flex flex-wrap items-center gap-3 pr-20">
            <h1 className="text-sm font-semibold tracking-[0.08em] text-white">GeekFormat</h1>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={TOOL_URL_EN}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center rounded-full border border-stone-300 bg-white/90 px-3 py-1 text-xs font-medium text-stone-700 shadow-sm transition-colors hover:border-emerald-500 hover:bg-white hover:text-emerald-700"
              >
                Live Demo EN
              </a>
              <a
                href={TOOL_URL_ZH}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center rounded-full border border-stone-300 bg-white/90 px-3 py-1 text-xs font-medium text-stone-700 shadow-sm transition-colors hover:border-emerald-500 hover:bg-white hover:text-emerald-700"
              >
                Live Demo ZH
              </a>
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center rounded-full border border-stone-300 bg-white/90 px-3 py-1 text-xs font-medium text-stone-700 shadow-sm transition-colors hover:border-emerald-500 hover:bg-white hover:text-emerald-700"
              >
                GitHub Repo
              </a>
            </div>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row" data-split="json-format">
          <div
            id="json-format-left"
            className={cn(
              'h-[50svh] min-h-0 w-full md:h-full',
              fullscreenEditor ? 'md:w-full' : 'md:w-[42%]'
            )}
          >
            <LeftPanel
              storageKey={HISTORY_KEY}
              value={editorValue}
              onChange={handleEditorValueChange}
              fontSize={fontSize}
              langKey="json"
              className="h-full"
              toolbar={
                <div className="flex w-full items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <ToolbarButton onClick={formatJson} icon={Wand2} tooltip="格式化">
                      格式化
                    </ToolbarButton>
                    <ToolbarButton onClick={compressJson} icon={Shrink} tooltip="压缩">
                      压缩
                    </ToolbarButton>
                    <ToolbarButton onClick={sortKeysJson} icon={ArrowDownAZ} tooltip="排序">
                      排序
                    </ToolbarButton>
                    <ToolbarButton onClick={loadSample} icon={FileJson} tooltip="示例">
                      示例
                    </ToolbarButton>
                    <ToolbarButton onClick={clearAll} icon={Trash2} tooltip="清空">
                      清空
                    </ToolbarButton>
                  </div>

                  <div className="flex items-center gap-1">
                    <ToolbarButton onClick={copyEditorContent} icon={Copy} tooltip="复制" showText={false}>
                      复制
                    </ToolbarButton>
                    <ToolbarButton
                      onClick={() => document.getElementById('json-format-file-upload')?.click()}
                      icon={Upload}
                      tooltip="上传"
                      showText={false}
                    >
                      上传
                    </ToolbarButton>
                    <ToolbarButton
                      onClick={() => setFullscreenEditor((current) => !current)}
                      icon={fullscreenEditor ? Minimize2 : Waypoints}
                      tooltip={fullscreenEditor ? '退出全屏' : '编辑区全屏'}
                      showText={false}
                    >
                      {fullscreenEditor ? '退出全屏' : '全屏'}
                    </ToolbarButton>
                    <input
                      id="json-format-file-upload"
                      type="file"
                      accept=".json,.txt,.geojson,.jsonl"
                      onChange={handleUpload}
                      className="hidden"
                    />
                  </div>
                </div>
              }
              bottomToolbar={
                <div className="flex w-full items-center gap-1 text-xs">
                  <button type="button" className="rounded px-2 py-1 hover:bg-gray-100" onClick={() => transformEditorValue(encodeUnicodeText, 'Unicode 转换完成')}>
                    中文转 Unicode
                  </button>
                  <button type="button" className="rounded px-2 py-1 hover:bg-gray-100" onClick={() => transformEditorValue(decodeUnicodeText, 'Unicode 还原完成')}>
                    Unicode 转中文
                  </button>
                  <button type="button" className="rounded px-2 py-1 hover:bg-gray-100" onClick={() => transformEditorValue(escapeInputText, '转义完成')}>
                    添加转义
                  </button>
                  <button
                    type="button"
                    className="rounded px-2 py-1 hover:bg-gray-100"
                    onClick={() => {
                      const nextValue = unescapeInputText(editorValue)
                      if (nextValue === editorValue) {
                        showToast('未检测到可移除的转义内容', 'info')
                        return
                      }
                      setEditorValue(nextValue)
                      setInput(nextValue)
                      showToast('反转义完成', 'success')
                    }}
                  >
                    移除转义
                  </button>
                </div>
              }
              placeholder={
                <div className="text-center text-gray-300">
                  <FileJson className="mx-auto mb-2 h-12 w-12" />
                  <p className="text-sm">在此输入 JSON...</p>
                </div>
              }
            />
          </div>

          {!fullscreenEditor ? <ResizableDivider onResize={handleResize} height="h-full" /> : null}

          <RightPanel
            className={cn('mt-2 min-h-0 min-h-[50svh] md:mt-0 md:h-full', fullscreenEditor ? 'hidden' : 'flex-1')}
            value={rightValue}
            readOnly
            fontSize={fontSize}
            langKey={rightLangKey}
            showError={!!errorNode}
            error={errorNode}
            showEmptyState={!editorValue.trim()}
            emptyState={<p className="text-sm text-gray-300">暂无内容</p>}
            contentClassName={viewMode === 'tree' ? 'h-full overflow-auto p-4' : 'h-full overflow-hidden p-0'}
            toolbar={
              <div className="flex w-full items-center justify-between gap-2">
                <div className="flex items-center rounded border border-gray-200 bg-white p-0.5">
                  <ViewButton
                    active={viewMode === 'tree'}
                    onClick={() => setViewMode('tree')}
                    label="树形视图"
                    icon={<TreePine className="h-3.5 w-3.5" />}
                  />
                  <ViewButton
                    active={viewMode === 'mindmap'}
                    onClick={() => setViewMode('mindmap')}
                    label="脑图"
                    icon={<Brain className="h-3.5 w-3.5" />}
                  />
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className={cn(
                          'flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-all',
                          viewMode === 'code' ? 'bg-primary text-white' : 'text-gray-600 hover:bg-gray-50'
                        )}
                      >
                        <Code2 className="h-3.5 w-3.5" />
                        <span>{selectedCodeTarget.shortLabel}</span>
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="min-w-[220px]">
                      <DropdownMenuLabel className="text-xs text-slate-500">代码转换</DropdownMenuLabel>
                      <DropdownMenuRadioGroup
                        value={selectedCodeLang}
                        onValueChange={(value) => {
                          setSelectedCodeLang(value as typeof selectedCodeLang)
                          setViewMode('code')
                        }}
                      >
                        {CODE_LANGUAGE_OPTIONS.map((option) => (
                          <DropdownMenuRadioItem key={option.id} value={option.id}>
                            {option.label}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <ViewButton active={viewMode === 'yaml'} onClick={() => setViewMode('yaml')} label="YAML" />
                  <ViewButton active={viewMode === 'xml'} onClick={() => setViewMode('xml')} label="XML" />
                  <ViewButton active={viewMode === 'toml'} onClick={() => setViewMode('toml')} label="TOML" />
                </div>

                <div className="flex items-center gap-1">
                  <ToolbarButton onClick={copyPreviewContent} icon={Copy} tooltip="复制" showText={false}>
                    复制
                  </ToolbarButton>
                  <ToolbarButton onClick={downloadPreview} icon={Download} tooltip="下载" showText={false}>
                    下载
                  </ToolbarButton>
                </div>
              </div>
            }
            statusBar={
              <div className="flex w-full items-center justify-between gap-2 overflow-hidden">
                <span className="truncate text-xs text-gray-400">{rightFileName}</span>
                <span className="shrink-0 text-xs text-gray-500">
                  {activePreviewLoading
                    ? '生成中...'
                    : stats
                      ? `${stats.keys} keys · depth ${stats.depth} · ${stats.size}`
                      : '就绪'}
                </span>
              </div>
            }
          >
            {rightChildren}
          </RightPanel>
        </div>
      </div>
    </>
  )
}
