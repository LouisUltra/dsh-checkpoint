#!/usr/bin/env node
// Copy client/checkpoint.js to lib/client.js after verifying its loader id
// matches package.json.name and syntax passes `node --check`.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const source = join(root, 'client', 'checkpoint.js')
const target = join(root, 'lib', 'client.js')

let pkg
let code
try {
  pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  code = await readFile(source, 'utf8')
} catch (error) {
  console.error(`build-client cannot read input: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}

const declared = /__ModuleLoader__\.load\(\{\s*id:\s*'([^']+)'/.exec(code)?.[1]
if (declared !== pkg.name) {
  console.error(`client bundle id (${declared ?? 'missing'}) does not match package.json name (${pkg.name})`)
  process.exit(1)
}

const checked = await new Promise((resolvePromise) => {
  const child = spawn(process.execPath, ['--check', source], { stdio: ['ignore', 'pipe', 'pipe'] })
  const stderr = []
  child.stderr.on('data', (chunk) => stderr.push(chunk))
  child.on('close', (code_) => resolvePromise({ code: code_ ?? -1, stderr: Buffer.concat(stderr).toString() }))
})
if (checked.code !== 0) {
  console.error(`client bundle syntax check failed: ${checked.stderr.slice(0, 400)}`)
  process.exit(1)
}

await mkdir(dirname(target), { recursive: true })
await writeFile(target, code)
console.log(`client bundle -> lib/client.js (${(code.length / 1024).toFixed(1)} KB, id=${declared})`)
