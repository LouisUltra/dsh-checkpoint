/**
 * Package resource path helpers and strict workspace confinement.
 *
 * Shared by the tool layer and HTTP panel routes to guarantee uniform symlink,
 * dangling-symlink, macOS `/var -> /private/var` realpath, and Windows
 * cross-drive containment checks.
 *
 * @module @louisultra/dsh-checkpoint/core
 */
import { lstat, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const moduleDir = dirname(fileURLToPath(import.meta.url))

export function bundledSkillsDir(): string {
  return normalize(join(moduleDir, '..', '..', 'skills'))
}

export function bundledExamplesDir(): string {
  return normalize(join(moduleDir, '..', '..', 'docs', 'examples'))
}

export function isStrictlyInsideWorkspace(root: string, target: string): boolean {
  const rel = relative(
    process.platform === 'win32' ? root.toLowerCase() : root,
    process.platform === 'win32' ? target.toLowerCase() : target,
  )
  return rel.length > 0 && rel !== '.' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/**
 * Resolve `candidate` inside `workspace`, refusing empty strings, `.`,
 * traversal (`..`), absolute outside paths, symlinks pointing outside,
 * non-existent children under outside symlinks, and dangling symlinks.
 */
export async function withinWorkspace(workspace: string, candidate: string): Promise<string | undefined> {
  if (candidate.trim().length === 0) return undefined
  const root = await realpath(resolve(workspace)).catch(() => resolve(workspace))
  const absolute = resolve(root, candidate)
  if (!isStrictlyInsideWorkspace(root, absolute)) return undefined

  const missing: string[] = []
  let probe = absolute
  for (;;) {
    const resolved = await realpath(probe).catch(() => undefined)
    if (resolved !== undefined) {
      const full = missing.length === 0 ? resolved : join(resolved, ...missing.reverse())
      if (!isStrictlyInsideWorkspace(root, full)) return undefined
      return full
    }
    const entry = await lstat(probe).catch(() => undefined)
    if (entry?.isSymbolicLink()) return undefined
    const parent = dirname(probe)
    if (parent === probe) return undefined
    missing.push(basename(probe))
    probe = parent
  }
}
