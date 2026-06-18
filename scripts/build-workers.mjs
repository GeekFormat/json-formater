import { build, context } from 'esbuild'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs/promises'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
const outdir = path.join(root, 'public', 'workers')

const isWatch = process.argv.includes('--watch')
const stubManifest = path.join(outdir, 'manifest.json')

const entries = [
  { in: 'src/workers/jsonFormat.worker.ts', out: 'jsonFormat.worker' },
]

await fs.mkdir(outdir, { recursive: true })
if (!isWatch) {
  await fs.writeFile(stubManifest, '{}\n')
}

const config = {
  entryPoints: entries.map((entry) => path.join(root, entry.in)),
  outdir,
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  platform: 'browser',
  conditions: ['worker', 'browser'],
  mainFields: ['browser', 'module', 'main'],
  sourcemap: true,
  alias: {
    '@': path.join(root, 'src'),
    url: path.join(root, 'scripts/url-shim.cjs'),
  },
  banner: { js: '/// <reference lib="webworker" />' },
  logLevel: 'info',
  metafile: true,
  entryNames: '[name]-[hash]',
  chunkNames: 'chunks/[name]-[hash]',
  plugins: [
    {
      name: 'worker-manifest-stub',
      setup(buildApi) {
        buildApi.onResolve({ filter: /public[\\/]workers[\\/]manifest\.json$/ }, () => ({
          path: stubManifest,
        }))
      },
    },
  ],
}

async function writeManifest(result) {
  const manifest = {}
  for (const [outputPath, output] of Object.entries(result.metafile.outputs)) {
    if (!output.entryPoint) continue
    const baseName = path.basename(output.entryPoint, path.extname(output.entryPoint))
    const publicPath = '/' + path.relative(path.join(root, 'public'), outputPath).replace(/\\/g, '/')
    manifest[baseName] = publicPath
  }

  await fs.writeFile(path.join(outdir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  return manifest
}

if (isWatch) {
  const ctx = await context(config)
  await ctx.watch()
  console.log('[build-workers] watching...')
} else {
  const result = await build(config)
  const manifest = await writeManifest(result)
  console.log('[build-workers] manifest:', manifest)
}
