/// <reference lib="webworker" />

import JSON5 from 'json5'
import { JSONParser, TokenType } from '@streamparser/json'
import { tryStructuralFix } from '@/lib/jsonStructuralFix'

/**
 * 这个 worker 是整个 JSON 工具的“重活处理中心”。
 *
 * 主线程只负责：
 * 1. 接收用户输入
 * 2. 维护页面状态
 * 3. 展示转换结果
 *
 * worker 负责：
 * 1. JSON 解析、格式化、压缩
 * 2. 容错修复和快照生成
 * 3. 结构统计
 * 4. 多语言代码和 YAML/XML/TOML 转换
 *
 * 这样做的目的很简单：把耗时计算挪出主线程，避免页面输入和切换视图时卡顿。
 */
type WorkerRequest = {
  id: number
  jsonData?: string
  version?: number
  lang?: string
  action: 'convert' | 'format' | 'compress' | 'parse' | 'snapshot' | 'getParsed' | 'sort'
  indentSize?: number
  path?: string
  parentPath?: string
  newData?: unknown
  fromIndex?: number
  toIndex?: number
  descending?: boolean
}

type WorkerParseErrorDetails = {
  raw: string
}

type WorkerFixKind = 'safe' | 'lossy'

type WorkerJsonSnapshot = {
  rawValid: boolean
  parsed: unknown | null
  formatted: string
  fixedText: string | null
  fixKind: WorkerFixKind | null
  error: WorkerParseErrorDetails | null
}

type WorkerJsonStats = {
  keys: number
  depth: number
  size: string
}

type WorkerResponse =
  | {
      id: number
      ok: true
      version?: number | null
      result?: string
      parsed?: unknown
      snapshot?: WorkerJsonSnapshot
      stats?: WorkerJsonStats | null
    }
  | {
      id: number
      ok: false
      error: string
    }

type StoredDocument = {
  version: number
  source: string
  parsed: unknown
  formatted: string
  stats: WorkerJsonStats
}

// worker 内维护一个递增版本号，用来标识“这一版解析结果”。
// 主线程只要拿到 version，后续就可以继续请求 parsed / formatted / convert，
// 不必每次都把完整 JSON 文本重新传一遍。
let documentVersionCounter = 0
const documentStore = new Map<number, StoredDocument>()

function createDocumentVersion() {
  documentVersionCounter += 1
  return documentVersionCounter
}

// 根据 version 取回上一次已经解析好的文档。
// 如果版本不存在，说明主线程传来的 version 已经过期或根本没建立成功。
function getStoredDocument(version: number | undefined) {
  if (version === undefined || version === null) {
    throw new Error('Missing document version')
  }

  const doc = documentStore.get(version)
  if (!doc) {
    throw new Error('Document version not found')
  }

  return doc
}

function estimateJsonSizeFromSource(source: string) {
  const byteLength = new TextEncoder().encode(source).length
  return byteLength < 1024 ? `${byteLength} B` : `${(byteLength / 1024).toFixed(1)} KB`
}

/**
 * 根据 JSON 内容推导一个尽量可用的 MySQL 建表语句。
 *
 * 这里不是做“绝对准确”的数据库建模，而是做一个偏实用的快速推断：
 * 1. 数字尽量映射为 BIGINT / DECIMAL
 * 2. 字符串根据内容和枚举数量做区分
 * 3. 混合类型或复杂结构直接退回 JSON 字段
 */
function generateAdvancedMySQLSchema(input: string, tableName = 'root_table') {
  const now = new Date().toISOString()

  // 某些值可能本身是字符串化 JSON，这里尝试先解一层，
  // 这样类型分析时不会把它们一律当成普通字符串。
  function safeParse(value: unknown): unknown {
    if (typeof value !== 'string') return value
    try {
      return JSON.parse(value)
    } catch {
      return value
    }
  }

  // 从一组样本值里推断一个最合适的字段类型。
  // 这一步是整个 MySQL 生成逻辑里最“猜类型”的部分。
  function analyzeValues(values: unknown[]) {
    const types = new Set<string>()
    let maxLength = 0
    let isNullable = false
    const enumSet = new Set<string>()
    let decimalPrecision = 0
    let decimalScale = 0

    for (const v of values) {
      if (v === null || v === undefined) {
        isNullable = true
        continue
      }

      const parsed = safeParse(v)

      if (typeof parsed === 'number') {
        types.add('number')
        if (!Number.isInteger(parsed)) {
          const parts = parsed.toString().split('.')
          decimalScale = Math.max(decimalScale, parts[1]?.length || 0)
          decimalPrecision = Math.max(decimalPrecision, parsed.toString().length)
        }
      } else if (typeof parsed === 'boolean') {
        types.add('boolean')
      } else if (typeof parsed === 'string') {
        if (/^-?\d+$/.test(parsed)) {
          types.add('bigint-string')
        } else if (/^-?\d+\.\d+$/.test(parsed)) {
          types.add('decimal-string')
        } else {
          types.add('string')
          maxLength = Math.max(maxLength, parsed.length)
          enumSet.add(parsed)
        }
      } else if (Array.isArray(parsed)) {
        types.add('array')
      } else if (typeof parsed === 'object') {
        types.add('object')
      }
    }

    if (types.size > 1) return { type: 'JSON', nullable: isNullable }

    const type = Array.from(types)[0]

    if (type === 'number') {
      if (decimalScale > 0) {
        return { type: `DECIMAL(${decimalPrecision},${decimalScale})`, nullable: isNullable }
      }
      return { type: 'BIGINT', nullable: isNullable }
    }
    if (type === 'boolean') return { type: 'BOOLEAN', nullable: isNullable }
    if (type === 'bigint-string') return { type: 'BIGINT', nullable: isNullable }
    if (type === 'decimal-string') return { type: 'DOUBLE', nullable: isNullable }

    if (type === 'string') {
      if (enumSet.size > 0 && enumSet.size <= 10) {
        const enumValues = Array.from(enumSet)
          .map((v) => `'${v}'`)
          .join(',')
        return { type: `ENUM(${enumValues})`, nullable: isNullable }
      }
      return { type: `VARCHAR(${Math.max(255, maxLength)})`, nullable: isNullable }
    }

    return { type: 'JSON', nullable: isNullable }
  }

  const data = safeParse(input)
  const columns: string[] = []

  // 对对象数组这种最常见的“表格型 JSON”场景，按字段聚合后统一推断列类型。
  function buildColumnsFromObject(objArray: Record<string, unknown>[]) {
    const fieldMap: Record<string, unknown[]> = {}
    for (const obj of objArray) {
      for (const [key, value] of Object.entries(obj)) {
        if (!fieldMap[key]) fieldMap[key] = []
        fieldMap[key].push(value)
      }
    }
    for (const [key, values] of Object.entries(fieldMap)) {
      const { type, nullable } = analyzeValues(values)
      columns.push(`  \`${key}\` ${type} ${nullable ? '' : 'NOT NULL'} COMMENT 'Field: ${key}'`)
    }
  }

  if (Array.isArray(data)) {
    if (data.length === 0) {
      columns.push('  `data` JSON')
    } else if (data.every((v) => typeof safeParse(v) === 'object' && !Array.isArray(safeParse(v)))) {
      buildColumnsFromObject(data.map((v) => safeParse(v) as Record<string, unknown>))
    } else {
      const { type, nullable } = analyzeValues(data)
      columns.push(`  \`value\` ${type} ${nullable ? '' : 'NOT NULL'} COMMENT 'Array item'`)
    }
  } else if (typeof data === 'object' && data !== null) {
    buildColumnsFromObject([data as Record<string, unknown>])
  } else {
    const { type, nullable } = analyzeValues([data])
    columns.push(`  \`value\` ${type} ${nullable ? '' : 'NOT NULL'}`)
  }

  return `
-- Generated MySQL Schema
-- Generated at: ${now}

SET FOREIGN_KEY_CHECKS = 0;
START TRANSACTION;

DROP TABLE IF EXISTS \`${tableName}\`;
CREATE TABLE \`${tableName}\` (
  \`id\` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
${columns.join(',\n')}
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET FOREIGN_KEY_CHECKS = 1;
COMMIT;
`.trim()
}

// 已经是合法 JSON 时，仅负责做标准化格式化；
// 如果本身不合法，这里不尝试修复，直接把原文返回给上层处理。
function prettyJson(text: string, indentSize = 2) {
  const trimmed = text.trim()
  if (!trimmed) return text

  try {
    return JSON.stringify(JSON.parse(trimmed), null, indentSize)
  } catch {
    return text
  }
}

/**
 * 容错修复入口。
 *
 * 修复策略按“保守 -> 激进”逐层升级：
 * 1. 如果只是格式问题，直接 pretty print
 * 2. 用一些低风险正则修复常见错误
 * 3. 用结构修复器补齐括号、引号、分隔符
 * 4. 最后退回 JSON5，接纳注释、尾逗号、单引号等宽松写法
 *
 * `safe` 表示修复后语义基本不变；
 * `lossy` 表示为了让 JSON 能落地，可能改动了原值类型或结构，需要主线程提示用户确认。
 */
function tryFixJSONInWorker(
  input: string,
  indentSize = 2
): { fixed: string | null; error: string | null; fixKind: 'safe' | 'lossy' | null } {
  const trimmed = input.trim()
  if (!trimmed) {
    return { fixed: null, error: null, fixKind: null }
  }

  const formatted = prettyJson(trimmed, indentSize)
  if (formatted !== trimmed) {
    try {
      JSON.parse(trimmed)
      return { fixed: formatted, error: null, fixKind: null }
    } catch {
      // 输入本身不是合法 JSON，继续往下走容错修复分支。
    }
  }

  let repaired = trimmed

  // 这批修复规则主要针对最常见的“接近合法 JSON”的输入，
  // 比如单引号、尾逗号、缺少 key 引号、换行导致的缺逗号等。
  repaired = repaired.replace(/'/g, '"')
  repaired = repaired.replace(/,\s*([\]}])/g, '$1')
  repaired = repaired.replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":')
  repaired = repaired.replace(/}\s*\n\s*{/g, '},\n{')
  repaired = repaired.replace(/]\s*\n\s*\[/g, '],\n[')
  repaired = repaired.replace(/"\s*\n\s*"/g, '",\n"')
  repaired = repaired.replace(/(\d)\s*\n\s*"/g, '$1,\n"')
  repaired = repaired.replace(/"\s*\n\s*(\d)/g, '",\n$1')
  repaired = repaired.replace(/(true|false|null)\s*\n\s*"/g, '$1,\n"')
  repaired = repaired.replace(/"\s*\n\s*(true|false|null)/g, '",\n$1')
  repaired = repaired.replace(/([\]}])\s*\n\s*"/g, '$1,\n"')
  repaired = repaired.replace(/"\s*\n\s*([\[{])/g, '",\n$1')

  try {
    const parsed = JSON.parse(repaired)
    return { fixed: JSON.stringify(parsed, null, indentSize), error: null, fixKind: 'safe' }
  } catch (error) {
    // 正则修补仍然失败时，再交给结构修复器做更重的处理：
    // 例如补齐未闭合的引号、括号，或者插入丢失的分隔符。
    const structural = tryStructuralFix(repaired)
    if (structural) {
      try {
        JSON.parse(structural.fixed)
        return {
          fixed: structural.fixed,
          error: null,
          fixKind: structural.lossy ? 'lossy' : 'safe',
        }
      } catch {
        // 结构修复产物仍然不合法，继续尝试更宽松的 JSON5 解析。
      }
    }
    try {
      const parsed = JSON5.parse(trimmed)
      return { fixed: JSON.stringify(parsed, null, indentSize), error: null, fixKind: 'safe' }
    } catch {
      return { fixed: null, error: (error as Error).message, fixKind: null }
    }
  }
}

// 从已经解析好的 JS 值中统计 key 数量、最大深度和体积。
// 这是最可靠的统计方式，但前提是 JSON 已经成功 parse。
function collectJsonStats(value: unknown): WorkerJsonStats {
  let keys = 0
  let depth = 0

  const visit = (node: unknown, level: number) => {
    depth = Math.max(depth, level)

    if (Array.isArray(node)) {
      keys += node.length
      node.forEach((child) => visit(child, level + 1))
      return
    }

    if (node && typeof node === 'object') {
      const entries = Object.entries(node as Record<string, unknown>)
      keys += entries.length
      entries.forEach(([, child]) => visit(child, level + 1))
    }
  }

  visit(value, 1)
  const size = new Blob([JSON.stringify(value)]).size

  return {
    keys,
    depth,
    size: size < 1024 ? `${size} B` : `${(size / 1024).toFixed(1)} KB`,
  }
}

// 对合法原始 JSON 文本做一次流式扫描，尽量在不完整 materialize 的前提下拿到统计信息。
// 这一步比完整遍历对象更轻一些，适合在已经有 source 文本时复用。
function collectJsonStatsFromSource(source: string): WorkerJsonStats | null {
  let keys = 0
  let depth = 0
  let maxDepth = 0
  let failed = false

  const parser = new JSONParser({ keepStack: false })
  parser.onToken = ({ token }) => {
    if (token === TokenType.STRING) keys += 1
  }
  parser.onValue = ({ stack }) => {
    depth = Math.max(depth, stack.length + 1)
    maxDepth = Math.max(maxDepth, depth)
  }
  parser.onError = () => {
    failed = true
  }

  try {
    parser.write(source)
    parser.end()
  } catch {
    failed = true
  }

  if (failed) return null

  return {
    keys,
    depth: maxDepth || 1,
    size: estimateJsonSizeFromSource(source),
  }
}

// 把“原始文本 + 解析结果 + 格式化结果 + 统计信息”缓存起来，返回一个新的版本号。
// 后续 getParsed / convert / compress 等动作都会优先复用这份缓存。
function storeDocument(source: string, parsed: unknown, indentSize: number) {
  const formatted = JSON.stringify(parsed, null, indentSize)
  const version = createDocumentVersion()
  const stats = collectJsonStatsFromSource(source) ?? collectJsonStats(parsed)

  documentStore.set(version, {
    version,
    source,
    parsed,
    formatted,
    stats,
  })

  return {
    version,
    formatted,
    stats,
  }
}

/**
 * 把请求里的 `jsonData` / `version` 统一转换成一份可用文档。
 *
 * 优先级说明：
 * 1. 只要本次请求显式带了 jsonData，就以它为准
 * 2. 否则再退回已有 version
 *
 * 这么做是为了防止“主线程视图切换比 snapshot 更新更快”时，错误复用旧版本数据。
 */
function materializeDocumentFromRequest(jsonData: string | undefined, version: number | undefined, indentSize: number) {
  const nextInput = jsonData?.trim()

  if (nextInput) {
    const parsed = JSON.parse(nextInput)
    const stored = storeDocument(nextInput, parsed, indentSize)
    return getStoredDocument(stored.version)
  }

  if (version !== undefined && version !== null) {
    return getStoredDocument(version)
  }

  if (!jsonData) {
    throw new Error('Missing JSON input')
  }

  const parsed = JSON.parse(jsonData)
  const stored = storeDocument(jsonData, parsed, indentSize)
  return getStoredDocument(stored.version)
}

// 生成主线程预览所需的快照：
// 1. 是否原始合法
// 2. 格式化结果
// 3. 是否存在可自动修复文本
// 4. 错误信息和统计信息
function createJsonSnapshotInWorker(input: string, indentSize: number): { snapshot: WorkerJsonSnapshot; stats: WorkerJsonStats | null; version: number | null } {
  const trimmed = input.trim()
  if (!trimmed) {
    return {
      snapshot: {
        rawValid: false,
        parsed: null,
        formatted: '',
        fixedText: null,
        fixKind: null,
        error: null,
      },
      stats: null,
      version: null,
    }
  }

  try {
    const parsed = JSON.parse(input)
    const stored = storeDocument(input, parsed, indentSize)
    return {
      snapshot: {
        rawValid: true,
        parsed: null,
        formatted: stored.formatted,
        fixedText: null,
        fixKind: null,
        error: null,
      },
      stats: stored.stats,
      version: stored.version,
    }
  } catch (error) {
    const { fixed, fixKind } = tryFixJSONInWorker(input, indentSize)
    const raw = error instanceof Error ? error.message : String(error)

    if (fixed) {
      try {
        const parsed = JSON.parse(fixed)
        const stored = storeDocument(fixed, parsed, indentSize)
        return {
          snapshot: {
            rawValid: false,
            parsed: null,
            formatted: fixed,
            fixedText: fixed,
            fixKind,
            error: { raw },
          },
          stats: stored.stats,
          version: stored.version,
        }
      } catch {
        // Fall through to invalid snapshot below.
      }
    }

    return {
      snapshot: {
        rawValid: false,
        parsed: null,
        formatted: '',
        fixedText: null,
        fixKind: null,
        error: { raw },
      },
      stats: null,
      version: null,
    }
  }
}

// 以下几个命名/类型生成工具，主要服务于 TypeScript 类型导出。
function toPascalCase(input: string): string {
  return (
    input
      .replace(/[^a-zA-Z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join('') || 'Root'
  )
}

function toSafeTsPropertyName(name: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : JSON.stringify(name)
}

function uniqueInterfaceName(base: string, used: Set<string>): string {
  let candidate = toPascalCase(base)
  if (!used.has(candidate)) {
    used.add(candidate)
    return candidate
  }
  let i = 2
  while (used.has(`${candidate}${i}`)) i += 1
  const named = `${candidate}${i}`
  used.add(named)
  return named
}

/**
 * 手写 TypeScript 类型生成器。
 *
 * 之所以单独保留这套逻辑，而不是所有语言都走 quicktype，
 * 是因为 TypeScript 场景更高频，而且我们希望输出更轻、更可控。
 */
function generateTypeScriptTypes(input: string): string {
  const usedNames = new Set<string>()
  const interfaces: string[] = []

  // 递归推断任意值的 TypeScript 类型。
  // 对对象会同步生成 interface，对数组会根据样本项推断元素类型。
  const infer = (value: unknown, hint: string): string => {
    if (value === null) return 'null'
    const valueType = typeof value
    if (valueType === 'string') return 'string'
    if (valueType === 'number') return 'number'
    if (valueType === 'boolean') return 'boolean'

    if (Array.isArray(value)) {
      if (value.length === 0) return 'unknown[]'
      const nonNull = value.find((v) => v !== null && v !== undefined)
      const sample = nonNull === undefined ? value[0] : nonNull
      const sampleType = infer(sample, `${hint}Item`)
      const hasNull = value.some((v) => v === null)
      const itemType = hasNull ? `${sampleType} | null` : sampleType
      return itemType.includes('|') ? `(${itemType})[]` : `${itemType}[]`
    }

    if (valueType === 'object' && value) {
      const obj = value as Record<string, unknown>
      const interfaceName = uniqueInterfaceName(hint, usedNames)
      const lines = Object.entries(obj).map(([key, val]) => {
        const propName = toSafeTsPropertyName(key)
        const optional = val === null ? '?' : ''
        const propType = infer(val, `${interfaceName}${toPascalCase(key)}`)
        return `  ${propName}${optional}: ${propType};`
      })
      interfaces.push(`export interface ${interfaceName} {\n${lines.join('\n')}\n}`)
      return interfaceName
    }

    return 'unknown'
  }

  const data = JSON.parse(input)
  const rootType = infer(data, 'Root')
  if (rootType === 'Root') {
    return interfaces.join('\n\n')
  }
  const body = interfaces.join('\n\n')
  return body ? `${body}\n\nexport type Root = ${rootType};` : `export type Root = ${rootType};`
}

// 以下几个 JSON 节点工具函数原本用于树形编辑类动作。
// 即使当前主界面没有完全暴露这些动作，worker 侧仍保留它们，方便后续继续扩展。
function getPathParts(path: string | undefined): string[] {
  return (path || '')
    .split('.')
    .filter((part) => part && part !== 'root')
}

function getNodeAtPath(root: unknown, path: string[]): unknown {
  let current = root
  for (const part of path) {
    if (typeof current !== 'object' || current === null) {
      throw new Error('Invalid JSON path')
    }
    current = (current as Record<string, unknown>)[part]
  }
  return current
}

function updateNodeInJson(jsonData: string, path: string | undefined, newData: unknown, indentSize: number) {
  const parsed = JSON.parse(jsonData) as unknown
  const pathParts = getPathParts(path)

  if (pathParts.length === 0) {
    return {
      parsed: newData,
      result: JSON.stringify(newData, null, indentSize),
    }
  }

  const parentPath = pathParts.slice(0, -1)
  const lastKey = pathParts[pathParts.length - 1]
  const parentNode = getNodeAtPath(parsed, parentPath)

  if (typeof parentNode !== 'object' || parentNode === null) {
    throw new Error('Invalid parent path')
  }

  ;(parentNode as Record<string, unknown>)[lastKey] = newData

  return {
    parsed,
    result: JSON.stringify(parsed, null, indentSize),
  }
}

function deleteNodeInJson(jsonData: string, path: string | undefined, indentSize: number) {
  const parsed = JSON.parse(jsonData) as unknown
  const pathParts = getPathParts(path)

  if (pathParts.length === 0) {
    throw new Error('Cannot delete root')
  }

  const parentPath = pathParts.slice(0, -1)
  const lastKey = pathParts[pathParts.length - 1]
  const parentNode = getNodeAtPath(parsed, parentPath)

  if (Array.isArray(parentNode)) {
    parentNode.splice(Number(lastKey), 1)
  } else if (typeof parentNode === 'object' && parentNode !== null) {
    delete (parentNode as Record<string, unknown>)[lastKey]
  } else {
    throw new Error('Invalid parent path')
  }

  return {
    parsed,
    result: JSON.stringify(parsed, null, indentSize),
  }
}

// 在数组内部调整元素顺序时，只允许目标节点是数组。
function reorderArrayInJson(
  jsonData: string,
  parentPath: string | undefined,
  fromIndex: number | undefined,
  toIndex: number | undefined,
  indentSize: number,
) {
  if (fromIndex === undefined || toIndex === undefined) {
    throw new Error('Missing array indexes')
  }

  const parsed = JSON.parse(jsonData) as unknown
  const targetNode = getNodeAtPath(parsed, getPathParts(parentPath))

  if (!Array.isArray(targetNode)) {
    throw new Error('Sort only supported for arrays')
  }

  const item = targetNode.splice(fromIndex, 1)[0]
  targetNode.splice(toIndex, 0, item)

  return {
    parsed,
    result: JSON.stringify(parsed, null, indentSize),
  }
}

/**
 * 代码和跨格式转换入口。
 *
 * 规则很简单：
 * 1. TypeScript / MySQL 走本地定制生成器
 * 2. YAML / XML / TOML 按需动态 import 对应库
 * 3. 其他语言统一走 quicktype
 */
async function convertInWorker(jsonData: string, lang: string): Promise<{ result: string }> {
  // quicktype 体积比较大，只在真正需要时动态加载。
  const getQuicktype = async (input: string, language: string) => {
    const [{ quicktype }, { InputData, jsonInputForTargetLanguage }] = await Promise.all([
      import('quicktype-core/dist/Run'),
      import('quicktype-core/dist/input/Inputs'),
    ])

    const jsonInput = jsonInputForTargetLanguage(language as any)
    await jsonInput.addSource({ name: 'User', samples: [input] })

    const inputData = new InputData()
    inputData.addInput(jsonInput)

    const result = await quicktype({
      inputData,
      lang: language as any,
      rendererOptions: { 'just-types': 'true', 'no-comments': 'true' },
    })

    return result.lines
      .filter((line) => !line.startsWith('package '))
      .filter((line) => !line.includes('This file was generated from JSON '))
      .join('\n')
  }

  switch (lang) {
    case 'typescript':
      return { result: generateTypeScriptTypes(jsonData) }
    case 'mysql':
      return { result: generateAdvancedMySQLSchema(jsonData) }
    case 'yaml': {
      const { default: jsYAML } = await import('js-yaml')
      return { result: jsYAML.dump(JSON.parse(jsonData)) }
    }
    case 'xml': {
      const { create } = await import('xmlbuilder2')
      const data = JSON.parse(jsonData)
      const wrapped = Array.isArray(data) ? { root: { item: data } } : { root: data }
      return { result: create().ele(wrapped).end({ prettyPrint: true }) }
    }
    case 'toml': {
      const { default: stringifyToml } = await import('@iarna/toml/stringify.js')
      return { result: stringifyToml(JSON.parse(jsonData)) }
    }
    default:
      return { result: await getQuicktype(jsonData, lang) }
  }
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, jsonData, version, lang, action, indentSize, descending } = event.data
  try {
    let res: WorkerResponse
    const safeIndent = indentSize ?? 2

    // 这里是 worker 的统一分发入口。
    // 所有动作都要求最终返回同一套 WorkerResponse 结构，方便主线程复用处理逻辑。
    switch (action) {
      case 'format': {
        const doc = materializeDocumentFromRequest(jsonData, version, safeIndent)
        res = {
          id,
          ok: true,
          version: doc.version,
          result: doc.formatted,
        }
        break
      }
      case 'compress': {
        const doc = materializeDocumentFromRequest(jsonData, version, safeIndent)
        res = {
          id,
          ok: true,
          version: doc.version,
          result: JSON.stringify(doc.parsed),
        }
        break
      }
      case 'parse': {
        const doc = materializeDocumentFromRequest(jsonData, version, safeIndent)
        res = {
          id,
          ok: true,
          version: doc.version,
          parsed: doc.parsed,
        }
        break
      }
      case 'snapshot': {
        const snapshotResult = createJsonSnapshotInWorker(jsonData || '', safeIndent)
        res = {
          id,
          ok: true,
          version: snapshotResult.version,
          snapshot: snapshotResult.snapshot,
          stats: snapshotResult.stats,
        }
        break
      }
      case 'getParsed': {
        const doc = getStoredDocument(version)
        res = {
          id,
          ok: true,
          version: doc.version,
          parsed: doc.parsed,
          stats: doc.stats,
        }
        break
      }
      case 'sort': {
        const doc = getStoredDocument(version)

        // 深度排序对象 key，数组顺序保持不变，只递归处理其内部对象。
        const sortObjectKeysDeep = (value: unknown): unknown => {
          if (Array.isArray(value)) return value.map((item) => sortObjectKeysDeep(item))
          if (value && typeof value === 'object') {
            const entries = Object.entries(value as Record<string, unknown>)
              .sort(([a], [b]) => (descending ? b.localeCompare(a) : a.localeCompare(b)))
              .map(([key, child]) => [key, sortObjectKeysDeep(child)])

            return Object.fromEntries(entries)
          }
          return value
        }

        const sorted = sortObjectKeysDeep(doc.parsed)
        res = {
          id,
          ok: true,
          result: JSON.stringify(sorted, null, safeIndent),
        }
        break
      }
      case 'convert': {
        if (!lang) {
          throw new Error('Missing target language')
        }
        const doc = materializeDocumentFromRequest(jsonData, version, safeIndent)
        const converted = await convertInWorker(JSON.stringify(doc.parsed), lang)
        res = { id, ok: true, result: converted.result || '' }
        break
      }
      default:
        throw new Error('Unsupported worker action')
    }

    self.postMessage(res)
  } catch (error) {
    // worker 内部所有异常都统一转成字符串返回给主线程，
    // 避免未捕获错误直接把通信链路打断。
    const message = error instanceof Error ? error.message : String(error)
    const res: WorkerResponse = { id, ok: false, error: message }
    self.postMessage(res)
  }
}

export {}
