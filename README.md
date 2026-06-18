# JSON-Formater

[中文版](./README.zh-CN.md)

A high-performance JSON formatting, repair, visualization, and code generation tool powered by Web Worker.

Live demo: https://geekformat.com/json/format/

Source repository: https://github.com/GeekFormat/json-formater

This repository contains the JSON page from the GeekFormat tool site. The goal is to keep JSON formatting, validation, repair, tree browsing, mind map viewing, code generation, and format conversion in a single pure frontend experience.

## Features

- Uses Web Worker to handle parsing, formatting, compression, and conversion tasks, reducing main-thread blocking
- Supports JSON syntax repair for common issues such as trailing commas, single quotes, comments, and missing key quotes
- Supports tree view, mind map view, and code view for complex nested structures
- Generates code in 11 target languages: TypeScript, Java, Python, Go, Rust, Swift, Kotlin, C#, C++, PHP, and MySQL
- Supports JSON to YAML, XML, and TOML preview
- Runs fully in the browser, which works well for sensitive data and offline use
- Includes practical helpers such as history, sample data, sorting, and compression

## Quick Start

### Online

Visit:

https://geekformat.com/json/format/

### Run locally

```bash
git clone https://github.com/GeekFormat/json-formater
cd json-formater
npm install
npm run dev
```

Default development URL:

```bash
http://localhost:3030
```

### Production build

```bash
npm run build
npm run start
```

## Technical Notes

### Worker build flow

- Uses `scripts/build-workers.mjs` to build the Worker separately with esbuild
- Outputs Worker assets to `public/workers/`
- Loads the hashed Worker file at runtime through `public/workers/manifest.json`

### Current Worker responsibilities

- JSON parsing, formatting, compression, and sorting
- Snapshot generation and structural statistics
- Automatic repair with permissive fallback parsing
- Multi-language code generation
- YAML, XML, and TOML conversion

### Repair strategy

The current implementation uses a layered repair flow:

1. Try standard JSON parsing and formatting first
2. Apply a set of low-risk rule-based fixes
3. Apply structural repair
4. Fall back to JSON5 permissive parsing

## Project Structure

```text
src/
  app/                     Next.js app entry
  components/              Shared UI components
  features/
    components/            Main JSON page component
    hooks/                 Worker, formatter, and state hooks
    config.ts              Language configuration
  lib/                     Repair logic and utilities
  workers/
    jsonFormat.worker.ts   Core Worker implementation
scripts/
  build-workers.mjs        Worker build script
public/
  workers/                 Worker output files and manifest
```

## Development Notes

- `npm run dev`: starts the Next.js dev server and builds the Worker via `predev`
- `npm run build`: creates a production build and builds the Worker via `prebuild`
- `npm run build:workers`: builds the Worker only
- `npm run build:workers:watch`: rebuilds the Worker in watch mode

## Contributing

Issues and pull requests are welcome. Contributions that make this JSON tool page more stable and more useful are appreciated.
