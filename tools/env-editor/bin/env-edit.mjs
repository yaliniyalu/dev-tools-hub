#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const toolRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const sourceEntry = path.join(toolRoot, 'server', 'main.ts')
const fromSource = fs.existsSync(sourceEntry)

if (fromSource) {
  const installed = path.join(toolRoot, 'node_modules', '@dotenvx', 'primitives', 'package.json')
  if (!fs.existsSync(installed)) {
    console.error('Run pnpm install from the workspace root before launching the editor.')
    process.exit(1)
  }
  if (!args.includes('--help') && !args.includes('-h')) ensureBuilt()
}

if (fromSource) {
  const child = spawnSync(process.execPath, ['--experimental-strip-types', sourceEntry, ...args], { stdio: 'inherit' })
  process.exit(child.status ?? 1)
}

await import('../dist/server.js')

function ensureBuilt() {
  const distIndex = path.join(toolRoot, 'dist', 'index.html')
  const sources = [
    path.join(toolRoot, 'index.html'),
    path.join(toolRoot, 'vite.config.ts'),
    path.join(toolRoot, 'package.json'),
    path.join(toolRoot, 'src'),
  ]
  if (fs.existsSync(distIndex) && fs.statSync(distIndex).mtimeMs >= latestMtime(sources)) return
  const vite = path.join(toolRoot, 'node_modules', 'vite', 'bin', 'vite.js')
  const build = spawnSync(process.execPath, [vite, 'build'], { cwd: toolRoot, stdio: 'inherit' })
  if (build.status !== 0) process.exit(build.status ?? 1)
}

function latestMtime(targets) {
  let latest = 0
  const stack = [...targets]
  while (stack.length > 0) {
    const current = stack.pop()
    if (!current || !fs.existsSync(current)) continue
    const stat = fs.statSync(current)
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(current)) stack.push(path.join(current, name))
      continue
    }
    if (stat.mtimeMs > latest) latest = stat.mtimeMs
  }
  return latest
}
