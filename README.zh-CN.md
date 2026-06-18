# JSON-Formater

[English](./README.md)

基于 Web Worker 的高性能 JSON 格式化、纠错、可视化与代码生成工具。

在线体验：https://geekformat.com/zh-CN/json/format/

源码仓库：https://github.com/GeekFormat/json-formater

这个仓库对应的是 GeekFormat 工具站中的 JSON 页面，核心目标是把 JSON 的格式化、校验、修复、树形浏览、思维导图查看、代码生成和格式转换放到一个纯前端页面里完成。

## 核心特性

- 基于 Web Worker 处理解析、格式化、压缩、转换等耗时任务，减少主线程卡顿
- 支持 JSON 语法纠错与自动修复，覆盖尾逗号、单引号、注释、缺少 key 引号等常见问题
- 支持树形视图、思维导图视图、代码视图切换，方便查看复杂嵌套结构
- 支持生成 11 种语言代码：TypeScript、Java、Python、Go、Rust、Swift、Kotlin、C#、C++、PHP、MySQL
- 支持 JSON 转 YAML、XML、TOML 预览
- 所有处理都在浏览器本地完成，适合敏感数据和离线场景
- 内置历史记录、示例数据、排序、压缩等常用辅助能力

## 快速开始

### 在线使用

直接访问：

https://geekformat.com/zh-CN/json/format/

### 本地运行

```bash
git clone https://github.com/GeekFormat/json-formater
cd json-formater
npm install
npm run dev
```

默认开发端口：

```bash
http://localhost:3030
```

### 生产构建

```bash
npm run build
npm run start
```

## 技术实现

### Worker 构建方式

- 使用 `scripts/build-workers.mjs` 通过 esbuild 独立构建 Worker
- 构建产物输出到 `public/workers/`
- 通过 `public/workers/manifest.json` 在运行时加载带 hash 的 Worker 文件

### 当前 Worker 职责

- JSON 解析、格式化、压缩、排序
- 快照生成与结构统计
- 自动修复与宽松解析兜底
- 多语言代码生成
- YAML、XML、TOML 转换

### 纠错策略

当前实现采用分层修复思路：

1. 先尝试标准 JSON 解析与格式化
2. 再做一批低风险规则修复
3. 再做结构修复
4. 最后使用 JSON5 做宽松解析兜底

## 项目结构

```text
src/
  app/                     Next.js 页面入口
  components/              通用组件
  features/
    components/            JSON 页面主组件
    hooks/                 Worker、格式化、状态管理
    config.ts              语言配置
  lib/                     修复逻辑与工具函数
  workers/
    jsonFormat.worker.ts   Worker 核心实现
scripts/
  build-workers.mjs        Worker 构建脚本
public/
  workers/                 Worker 构建产物与 manifest
```

## 开发说明

- `npm run dev`：启动 Next.js 开发环境，执行 `predev` 先构建 Worker
- `npm run build`：生产构建，执行 `prebuild` 先构建 Worker
- `npm run build:workers`：单独构建 Worker
- `npm run build:workers:watch`：监听模式构建 Worker

## 参与贡献

欢迎提交 Issue 或 Pull Request，一起把这个 JSON 工具页打磨得更稳定、更好用。

