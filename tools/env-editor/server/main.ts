import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { discoverEnvFiles } from './discover.ts'
import { startEditorServer } from './server.ts'

interface CliOptions {
  help: boolean
  open: boolean
  port: number
  idleMinutes: number
  file?: string
  root?: string
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = { help: false, open: true, port: 0, idleMinutes: 10 }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (!arg || !arg.startsWith('--') && arg !== '-h') continue
    if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--no-open') options.open = false
    else if (arg === '--port') options.port = readNumber(argv[++index], 'port')
    else if (arg.startsWith('--port=')) options.port = readNumber(arg.slice('--port='.length), 'port')
    else if (arg === '--file') options.file = requiredValue(argv[++index], '--file')
    else if (arg.startsWith('--file=')) options.file = arg.slice('--file='.length)
    else if (arg === '--idle-minutes') options.idleMinutes = readNumber(argv[++index], 'idle-minutes')
    else if (arg.startsWith('--idle-minutes=')) options.idleMinutes = readNumber(arg.slice('--idle-minutes='.length), 'idle-minutes')
    else if (arg === '--root') options.root = requiredValue(argv[++index], '--root')
    else if (arg.startsWith('--root=')) options.root = arg.slice('--root='.length)
  }
  return options
}

function readNumber(value: string | undefined, name: string): number {
  if (!value || !/^\d+$/.test(value)) {
    process.stderr.write(`Expected a number for --${name}.\n`)
    process.exit(1)
  }
  return Number(value)
}

function requiredValue(value: string | undefined, flag: string): string {
  if (!value || value.startsWith('--')) {
    process.stderr.write(`Missing value for ${flag}.\n`)
    process.exit(1)
  }
  return value
}

function findProjectRoot(start: string): string {
  let dir = path.resolve(start)
  while (true) {
    if (fs.existsSync(path.join(dir, '.git')) || fs.existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) return path.resolve(start)
    dir = parent
  }
}

function printHelp() {
  process.stdout.write(`Environment editor

Usage:
  env-edit [--root <directory>] [--file <relative-path>]
           [--port <port>] [--no-open] [--idle-minutes <minutes>]

From the dev-terminal-hub workspace, use pnpm env:edit with the same flags.

The editor binds to 127.0.0.1 and does not decrypt files until a private key is entered.
`)
}

function openBrowser(url: string) {
  const command = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open'
  const args = process.platform === 'win32' ? ['/d', '/c', 'start', '', url] : [url]
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true })
  child.on('error', () => {
    process.stderr.write(`Open ${url} in a browser.\n`)
  })
  child.unref()
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    printHelp()
    return
  }
  if (args.port < 0 || args.port > 65535) {
    process.stderr.write('Port must be between 0 and 65535.\n')
    process.exit(1)
  }
  if (args.idleMinutes < 1 || args.idleMinutes > 180) {
    process.stderr.write('Idle timeout must be between 1 and 180 minutes.\n')
    process.exit(1)
  }
  const root = path.resolve(args.root ?? findProjectRoot(process.cwd()))
  let initialFile: string | undefined
  if (args.file) {
    initialFile = args.file.replace(/\\/g, '/')
    const known = discoverEnvFiles(root).some((file) => file.path === initialFile)
    if (!known) {
      process.stderr.write(`Environment file was not found in this project: ${initialFile}\n`)
      process.exit(1)
    }
  }
  const running = await startEditorServer({
    root,
    port: args.port,
    idleMs: args.idleMinutes * 60 * 1000,
    initialFile,
    handleSignals: true,
    exitOnClose: true,
  })
  if (args.open) openBrowser(running.url)
  else process.stdout.write(`Open ${running.url} in a browser on this computer.\n`)
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'The environment editor could not start.'
  process.stderr.write(`${message}\n`)
  process.exit(1)
})
