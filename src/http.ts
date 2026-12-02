/**
 * Workspace-confined HTTP routes backing the Checkpoint 4-tab sidebar panel.
 *
 * Every route uses `requestBody: 'buffered'`, enforces `withinWorkspace`
 * (symlink + dangling-symlink + macOS `realpath` confinement), and shares the
 * runtime's per-file write lock so panel edits and chat tools cannot race.
 *
 * @module @louisultra/dsh-checkpoint/http
 */
import { mkdir, readdir, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  applyCurriculumToStore,
  bundledExamplesDir,
  CheckpointError,
  createEmptyStore,
  diagnoseMastery,
  generateReviewSheet,
  isErrnoCode,
  parseStore,
  recordAttemptsBatch,
  requireValidCurriculum,
  upsertProblemItem,
  validateCurriculumScheme,
  withinWorkspace,
  type AttemptInput,
  type CheckpointStore,
  type SheetSelectionMode,
} from './core/index.ts'

export interface WorkspaceEntry {
  readonly id: string
  readonly path: string
  readonly name: string
}

export interface ConnectionLike {
  readonly fetch?: {
    readonly register?: (route: {
      readonly path: string
      readonly methods: readonly string[]
      readonly requestBody?: 'buffered' | 'streaming'
      readonly fetch: (request: Request) => Promise<Response>
    }) => unknown
  }
}

export interface HttpContext {
  readonly workspace: (request?: Request) => string | undefined
  readonly workspaces?: () => readonly WorkspaceEntry[]
  readonly storePath?: () => string
  readonly log?: (message: string) => void
  readonly withWrite?: <T>(path: string, task: () => Promise<T>) => Promise<T>
}

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' } as const
const SKIP_DIRS = new Set(['node_modules', '.git', 'lib', 'dist', 'build', '.venv', '__pycache__'])
const BUNDLED_EXAMPLES = [
  { id: 'mechanics-curriculum.json', label: '基础物理力学示例大纲（10 知识点 / 8 题）' },
  { id: 'calculus-curriculum.json', label: '一元微积分基础示例大纲（8 知识点 / 6 题）' },
] as const

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })
}

async function writeTextAtomic(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temp = `${path}.checkpoint-tmp-${process.pid}-${Date.now()}`
  try {
    await writeFile(temp, text, 'utf8')
    await rename(temp, path)
  } catch (error) {
    await unlink(temp).catch(() => undefined)
    throw error
  }
}

async function readStoreFile(absolutePath: string): Promise<CheckpointStore> {
  let raw: string
  try {
    raw = await readFile(absolutePath, 'utf8')
  } catch (error) {
    if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR')) {
      return createEmptyStore()
    }
    throw error
  }
  return parseStore(JSON.parse(raw))
}

async function findWorkspaceCurricula(workspaceRaw: string): Promise<Array<{ path: string; title: string; topics: number }>> {
  const root = await realpath(resolve(workspaceRaw)).catch(() => resolve(workspaceRaw))
  const found: Array<{ path: string; title: string; topics: number }> = []

  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 3 || found.length >= 30) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (found.length >= 30) return
      if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full, depth + 1)
        continue
      }
      if (!entry.isFile() || extname(entry.name).toLowerCase() !== '.json') continue
      if (!/curriculum|syllabus|scheme|大纲/i.test(entry.name)) continue
      try {
        const parsed = JSON.parse(await readFile(full, 'utf8'))
        const report = validateCurriculumScheme(parsed)
        if (report.valid && report.scheme !== undefined) {
          found.push({
            path: relative(root, full).split(sep).join('/'),
            title: report.scheme.title,
            topics: report.stats.topics,
          })
        }
      } catch {
        // Skip invalid curriculum candidates.
      }
    }
  }

  await walk(root, 0)
  return found.sort((a, b) => a.path.localeCompare(b.path))
}

export function registerHttp(ctx: HttpContext, connection: ConnectionLike | undefined): boolean {
  const register = connection?.fetch?.register
  if (typeof register !== 'function') return false

  const storeRelPath = () => ctx.storePath?.() ?? 'checkpoint/store.json'
  const writeChains = new Map<string, Promise<unknown>>()
  const localLock = async <T>(key: string, task: () => Promise<T>): Promise<T> => {
    const prev = writeChains.get(key) ?? Promise.resolve()
    const run = prev.then(task, task)
    const chained = run.then(() => undefined, () => undefined)
    writeChains.set(key, chained)
    try {
      return await run
    } finally {
      if (writeChains.get(key) === chained) writeChains.delete(key)
    }
  }
  const writeLock = <T>(key: string, task: () => Promise<T>): Promise<T> =>
    ctx.withWrite !== undefined ? ctx.withWrite(key, task) : localLock(key, task)

  const guard = (handler: (request: Request) => Promise<Response>) => async (request: Request): Promise<Response> => {
    try {
      return await handler(request)
    } catch (error) {
      const message = error instanceof CheckpointError
        ? `${error.code}: ${error.message}`
        : error instanceof Error ? error.message : String(error)
      ctx.log?.(`checkpoint panel route failed: ${message}`)
      return json({ error: message }, 500)
    }
  }

  const requireWorkspace = (request: Request): { readonly ws: string } | { readonly response: Response } => {
    const ws = ctx.workspace(request)
    if (typeof ws !== 'string' || ws.trim().length === 0) {
      return { response: json({ error: '未检测到可用工作区，请先在左侧栏打开或选择工作区' }, 400) }
    }
    return { ws }
  }

  const readJsonBody = async (request: Request): Promise<{ body: Record<string, unknown> } | { error: string }> => {
    try {
      const parsed: unknown = await request.json()
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return { error: 'request body must be a JSON object' }
      }
      return { body: parsed as Record<string, unknown> }
    } catch (error) {
      return { error: `invalid JSON body: ${error instanceof Error ? error.message : String(error)}` }
    }
  }

  // 0. Registered workspaces list
  register({
    path: '/api/checkpoint/workspaces',
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: guard(async (request) => {
      const list = ctx.workspaces?.()
      if (list !== undefined) {
        return json({ workspaces: list })
      }
      const single = ctx.workspace(request)
      return json({
        workspaces: typeof single === 'string' && single.length > 0
          ? [{ id: 'default', path: single, name: basename(single) || single }]
          : [],
      })
    }),
  })

  // 1. State + full diagnosis + available curricula
  register({
    path: '/api/checkpoint/state',
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: guard(async (request) => {
      const resolved = requireWorkspace(request)
      if ('response' in resolved) return resolved.response
      const ws = resolved.ws
      const rel = storeRelPath()
      const storeAbs = await withinWorkspace(ws, rel)
      if (storeAbs === undefined) return json({ error: 'configured storePath escapes the workspace' }, 400)
      let store: CheckpointStore
      try {
        store = await readStoreFile(storeAbs)
      } catch (error) {
        return json({ error: `invalid checkpoint store: ${error instanceof Error ? error.message : String(error)}` }, 400)
      }
      const diagnosis = diagnoseMastery(store)
      const workspaceCurricula = await findWorkspaceCurricula(ws)
      return json({
        workspace: ws,
        storePath: rel,
        store,
        diagnosis,
        workspaceCurricula,
        bundledExamples: BUNDLED_EXAMPLES,
      })
    }),
  })

  // 2. Load curriculum (workspace JSON or bundled example)
  register({
    path: '/api/checkpoint/load-curriculum',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: guard(async (request) => {
      const resolved = requireWorkspace(request)
      if ('response' in resolved) return resolved.response
      const parsed = await readJsonBody(request)
      if ('error' in parsed) return json({ error: parsed.error }, 400)
      const source = typeof parsed.body.source === 'string' ? parsed.body.source.trim() : ''
      if (source.length === 0) return json({ error: 'source is required' }, 400)

      const ws = resolved.ws
      const storeAbs = await withinWorkspace(ws, storeRelPath())
      if (storeAbs === undefined) return json({ error: 'store path escapes workspace' }, 400)

      let rawText: string
      const bundled = BUNDLED_EXAMPLES.find(ex => ex.id === source)
      if (bundled !== undefined) {
        rawText = await readFile(join(bundledExamplesDir(), bundled.id), 'utf8')
      } else {
        const currAbs = await withinWorkspace(ws, source)
        if (currAbs === undefined) return json({ error: 'curriculum path escapes the workspace' }, 400)
        try {
          rawText = await readFile(currAbs, 'utf8')
        } catch (error) {
          return json({ error: `cannot read curriculum: ${error instanceof Error ? error.message : String(error)}` }, 404)
        }
      }

      let scheme
      try {
        scheme = requireValidCurriculum(JSON.parse(rawText))
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : String(error) }, 400)
      }

      return await writeLock(storeAbs, async () => {
        const current = await readStoreFile(storeAbs)
        const { store: next, importedSeedItems } = applyCurriculumToStore(current, scheme, {
          importSeedItems: parsed.body.importSeedItems !== false,
        })
        await writeTextAtomic(storeAbs, JSON.stringify(next, null, 2) + '\n')
        return json({
          importedSeedItems,
          store: next,
          diagnosis: diagnoseMastery(next),
        })
      })
    }),
  })

  // 3. Upsert a problem item
  register({
    path: '/api/checkpoint/item',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: guard(async (request) => {
      const resolved = requireWorkspace(request)
      if ('response' in resolved) return resolved.response
      const parsed = await readJsonBody(request)
      if ('error' in parsed) return json({ error: parsed.error }, 400)
      const ws = resolved.ws
      const storeAbs = await withinWorkspace(ws, storeRelPath())
      if (storeAbs === undefined) return json({ error: 'store path escapes workspace' }, 400)
      const body = parsed.body

      return await writeLock(storeAbs, async () => {
        const current = await readStoreFile(storeAbs)
        let result
        try {
          result = upsertProblemItem(current, {
            ...(typeof body.id === 'string' && body.id.trim().length > 0 ? { id: body.id } : {}),
            stem: typeof body.stem === 'string' ? body.stem : '',
            topicIds: Array.isArray(body.topicIds) ? body.topicIds.filter((t): t is string => typeof t === 'string') : [],
            ...(typeof body.difficulty === 'number' ? { difficulty: body.difficulty } : {}),
            ...(typeof body.answer === 'string' ? { answer: body.answer } : {}),
            ...(typeof body.solutionHint === 'string' ? { solutionHint: body.solutionHint } : {}),
            ...(typeof body.source === 'string' ? { source: body.source } : {}),
            ...(Array.isArray(body.tags) ? { tags: body.tags.filter((t): t is string => typeof t === 'string') } : {}),
          })
        } catch (error) {
          return json({ error: error instanceof Error ? error.message : String(error) }, 400)
        }
        await writeTextAtomic(storeAbs, JSON.stringify(result.store, null, 2) + '\n')
        return json({
          action: result.action,
          item: result.item,
          store: result.store,
          diagnosis: diagnoseMastery(result.store),
        })
      })
    }),
  })

  // 4. Record one or batch attempts
  register({
    path: '/api/checkpoint/attempts',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: guard(async (request) => {
      const resolved = requireWorkspace(request)
      if ('response' in resolved) return resolved.response
      const parsed = await readJsonBody(request)
      if ('error' in parsed) return json({ error: parsed.error }, 400)
      const rawList = Array.isArray(parsed.body.attempts) ? parsed.body.attempts : []
      if (rawList.length === 0) return json({ error: 'attempts must be a non-empty array' }, 400)

      const ws = resolved.ws
      const storeAbs = await withinWorkspace(ws, storeRelPath())
      if (storeAbs === undefined) return json({ error: 'store path escapes workspace' }, 400)

      const inputs: AttemptInput[] = rawList.map((entry) => {
        const obj = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>
        return {
          itemId: typeof obj.itemId === 'string' ? obj.itemId : '',
          correct: Boolean(obj.correct),
          ...(typeof obj.date === 'string' ? { date: obj.date } : {}),
          ...(Array.isArray(obj.testedTopicIds) ? { testedTopicIds: obj.testedTopicIds.filter((t): t is string => typeof t === 'string') } : {}),
          ...(Array.isArray(obj.defectTopicIds) ? { defectTopicIds: obj.defectTopicIds.filter((t): t is string => typeof t === 'string') } : {}),
          ...(typeof obj.mistakeCause === 'string' ? { mistakeCause: obj.mistakeCause } : {}),
          ...(typeof obj.note === 'string' ? { note: obj.note } : {}),
        }
      })

      return await writeLock(storeAbs, async () => {
        const current = await readStoreFile(storeAbs)
        let result
        try {
          result = recordAttemptsBatch(current, inputs)
        } catch (error) {
          return json({ error: error instanceof Error ? error.message : String(error) }, 400)
        }
        await writeTextAtomic(storeAbs, JSON.stringify(result.store, null, 2) + '\n')
        return json({
          recorded: result.recorded,
          store: result.store,
          diagnosis: diagnoseMastery(result.store),
        })
      })
    }),
  })

  // 5. Generate and save printable Markdown + A4 HTML review sheet
  register({
    path: '/api/checkpoint/sheet',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: guard(async (request) => {
      const resolved = requireWorkspace(request)
      if ('response' in resolved) return resolved.response
      const parsed = await readJsonBody(request)
      if ('error' in parsed) return json({ error: parsed.error }, 400)
      const body = parsed.body
      const ws = resolved.ws
      const storeAbs = await withinWorkspace(ws, storeRelPath())
      if (storeAbs === undefined) return json({ error: 'store path escapes workspace' }, 400)

      const store = await readStoreFile(storeAbs)
      const diagnosis = diagnoseMastery(store)
      const mode: SheetSelectionMode =
        body.mode === 'mistakes_only' || body.mode === 'unpracticed' || body.mode === 'all'
          ? body.mode
          : 'weak_first'

      let sheet
      try {
        sheet = generateReviewSheet(store, diagnosis, {
          ...(typeof body.title === 'string' && body.title.trim().length > 0 ? { title: body.title } : {}),
          mode,
          ...(Array.isArray(body.topicIds) ? { topicIds: body.topicIds.filter((t): t is string => typeof t === 'string') } : {}),
          ...(typeof body.reviewUnitId === 'string' && body.reviewUnitId.trim().length > 0 ? { reviewUnitId: body.reviewUnitId } : {}),
          ...(typeof body.limit === 'number' ? { limit: body.limit } : {}),
          includeAnswers: body.includeAnswers !== false,
        })
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : String(error) }, 400)
      }

      const rawBase = typeof body.outputBase === 'string' && body.outputBase.trim().length > 0
        ? body.outputBase.trim().replace(/\.(md|html)$/i, '')
        : 'checkpoint/sheets/review-sheet'
      const mdRel = `${rawBase}.md`
      const htmlRel = `${rawBase}.html`
      const mdAbs = await withinWorkspace(ws, mdRel)
      const htmlAbs = await withinWorkspace(ws, htmlRel)
      if (mdAbs === undefined || htmlAbs === undefined) {
        return json({ error: 'sheet output path escapes the workspace' }, 400)
      }

      await writeLock(mdAbs, () => writeTextAtomic(mdAbs, sheet.markdown))
      await writeLock(htmlAbs, () => writeTextAtomic(htmlAbs, sheet.html))

      return json({
        title: sheet.title,
        mode: sheet.mode,
        itemCount: sheet.items.length,
        markdownPath: mdRel,
        htmlPath: htmlRel,
        markdown: sheet.markdown,
        html: sheet.html,
      })
    }),
  })

  // 6. Bundled skill catalog
  register({
    path: '/api/checkpoint/skills',
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: guard(async () => {
      const moduleDir = fileURLToPath(new URL('.', import.meta.url))
      const skillsDir = resolve(moduleDir, '..', 'skills')
      const result: Array<{ name: string; description: string; whenToUse?: string; files: number }> = []
      let entries
      try {
        entries = await readdir(skillsDir, { withFileTypes: true })
      } catch {
        return json({ skills: [], error: 'skills directory not found in package' })
      }
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue
        try {
          const raw = await readFile(join(skillsDir, entry.name, 'SKILL.md'), 'utf8')
          const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)
          const front = match?.[1] ?? ''
          const name = /^name:\s*(.+)$/m.exec(front)?.[1]?.trim().replace(/^["']|["']$/g, '') ?? entry.name
          const description = /^description:\s*(.+)$/m.exec(front)?.[1]?.trim().replace(/^["']|["']$/g, '') ?? ''
          const whenToUse = /^whenToUse:\s*(.+)$/m.exec(front)?.[1]?.trim().replace(/^["']|["']$/g, '')
          const files = (await readdir(join(skillsDir, entry.name), { withFileTypes: true })).length
          result.push({
            name,
            description,
            ...(whenToUse !== undefined && whenToUse.length > 0 ? { whenToUse } : {}),
            files,
          })
        } catch {
          // Ignore non-skill directories.
        }
      }
      result.sort((a, b) => a.name.localeCompare(b.name))
      return json({ skills: result })
    }),
  })

  return true
}

export { withinWorkspace }
