import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { registerHttp, withinWorkspace } from '../../src/http.ts'

const CALCULUS_RAW = readFileSync(join(__dirname, '..', '..', 'docs', 'examples', 'calculus-curriculum.json'), 'utf8')

const createdDirs: string[] = []

async function makeWorkspace(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'checkpoint-http-'))
  createdDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(createdDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

interface Registered {
  readonly path: string
  readonly methods: readonly string[]
  readonly requestBody?: 'buffered' | 'streaming'
  readonly fetch: (request: Request) => Promise<Response>
}

function mount(workspace: string): Map<string, Registered> {
  const routes = new Map<string, Registered>()
  const ok = registerHttp({ workspace: () => workspace }, {
    fetch: { register: (route: Registered) => { routes.set(route.path, route) } },
  })
  expect(ok).toBe(true)
  return routes
}

async function getJson(routes: Map<string, Registered>, path: string): Promise<{ status: number; body: any }> {
  const route = routes.get(path)!
  const res = await route.fetch(new Request(`http://localhost${path}`))
  return { status: res.status, body: await res.json() }
}

async function postJson(routes: Map<string, Registered>, path: string, payload: unknown): Promise<{ status: number; body: any }> {
  const route = routes.get(path)!
  const res = await route.fetch(new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  }))
  return { status: res.status, body: await res.json() }
}

describe('withinWorkspace confinement', () => {
  it('allows workspace interior paths and normalizes macOS realpath', async () => {
    const ws = await makeWorkspace()
    const root = await realpath(ws)
    expect(await withinWorkspace(ws, 'checkpoint/store.json')).toBe(join(root, 'checkpoint', 'store.json'))
  })

  it('rejects empty, dot, parent traversal, and absolute outside paths', async () => {
    const ws = await makeWorkspace()
    expect(await withinWorkspace(ws, '')).toBeUndefined()
    expect(await withinWorkspace(ws, '.')).toBeUndefined()
    expect(await withinWorkspace(ws, '../escape.json')).toBeUndefined()
    expect(await withinWorkspace(ws, '/etc/passwd')).toBeUndefined()
  })

  it('rejects symlinks pointing outside, children beneath escaping symlinks, and dangling symlinks', async () => {
    const ws = await makeWorkspace()
    const outside = await makeWorkspace()
    await writeFile(join(outside, 'secret.json'), '{}')
    await symlink(outside, join(ws, 'escape-dir'))
    await symlink(join(outside, 'missing.json'), join(ws, 'dangling.json'))

    expect(await withinWorkspace(ws, 'escape-dir/secret.json')).toBeUndefined()
    expect(await withinWorkspace(ws, 'escape-dir/new.html')).toBeUndefined()
    expect(await withinWorkspace(ws, 'dangling.json')).toBeUndefined()
  })
})

describe('Checkpoint HTTP routes', () => {
  it('returns false when connection exposes no fetch table', () => {
    expect(registerHttp({ workspace: () => '/tmp' }, undefined)).toBe(false)
    expect(registerHttp({ workspace: () => '/tmp' }, {})).toBe(false)
  })

  it('registers all 7 /api/checkpoint/* routes with explicit buffered requestBody and returns 400 when no workspace exists', async () => {
    const routes = mount(await makeWorkspace())
    for (const p of [
      '/api/checkpoint/workspaces',
      '/api/checkpoint/state',
      '/api/checkpoint/load-curriculum',
      '/api/checkpoint/item',
      '/api/checkpoint/attempts',
      '/api/checkpoint/sheet',
      '/api/checkpoint/skills',
    ]) {
      const r = routes.get(p)
      expect(r, p).toBeDefined()
      expect(r?.requestBody).toBe('buffered')
    }

    const noWsRoutes = new Map<string, Registered>()
    registerHttp({ workspace: () => undefined, workspaces: () => [] }, {
      fetch: { register: (route: Registered) => { noWsRoutes.set(route.path, route) } },
    })
    expect((await getJson(noWsRoutes, '/api/checkpoint/state')).status).toBe(400)
    expect((await getJson(noWsRoutes, '/api/checkpoint/workspaces')).body.workspaces).toEqual([])
  })

  it('returns empty initial state and lists valid workspace curriculum JSONs', async () => {
    const ws = await makeWorkspace()
    await writeFile(join(ws, 'my-calculus-curriculum.json'), CALCULUS_RAW)
    const routes = mount(ws)

    const st = await getJson(routes, '/api/checkpoint/state')
    expect(st.status).toBe(200)
    expect(st.body.diagnosis.summary.totalTopics).toBe(0)
    expect(st.body.bundledExamples).toHaveLength(2)
    expect(st.body.workspaceCurricula).toHaveLength(1)
    expect(st.body.workspaceCurricula[0].path).toBe('my-calculus-curriculum.json')
  })

  it('loads bundled mechanics curriculum, upserts an item, records attempts, and diagnoses defect-priority weakness', async () => {
    const ws = await makeWorkspace()
    const routes = mount(ws)

    const loaded = await postJson(routes, '/api/checkpoint/load-curriculum', { source: 'mechanics-curriculum.json' })
    expect(loaded.status).toBe(200)
    expect(loaded.body.importedSeedItems).toBe(8)

    const upserted = await postJson(routes, '/api/checkpoint/item', {
      stem: '新增力学诊断题：求绳子断裂临界角度。',
      topicIds: ['mech.circular'],
      difficulty: 4,
    })
    expect(upserted.status).toBe(200)
    expect(upserted.body.action).toBe('added')

    const att = await postJson(routes, '/api/checkpoint/attempts', {
      attempts: [{
        itemId: 'mech-006',
        correct: false,
        defectTopicIds: ['mech.vec-decomp'],
        mistakeCause: 'concept',
        note: '投影角度混淆',
      }],
    })
    expect(att.status).toBe(200)
    expect(att.body.diagnosis.rankedRemediation[0].topicId).toBe('mech.vec-decomp')
  })

  it('generates and atomically writes printable Markdown and A4 HTML sheets inside workspace', async () => {
    const ws = await makeWorkspace()
    const routes = mount(ws)
    await postJson(routes, '/api/checkpoint/load-curriculum', { source: 'mechanics-curriculum.json' })

    const res = await postJson(routes, '/api/checkpoint/sheet', {
      mode: 'weak_first',
      topicIds: ['mech.vec-decomp'],
      outputBase: 'checkpoint/sheets/vec-review',
    })
    expect(res.status).toBe(200)
    expect(res.body.markdownPath).toBe('checkpoint/sheets/vec-review.md')
    expect(res.body.htmlPath).toBe('checkpoint/sheets/vec-review.html')
    expect(await readFile(join(ws, 'checkpoint/sheets/vec-review.html'), 'utf8')).toContain('@page { size: A4')
  })

  it('rejects escaping paths on load-curriculum and sheet generation with HTTP 400', async () => {
    const ws = await makeWorkspace()
    const routes = mount(ws)

    const badLoad = await postJson(routes, '/api/checkpoint/load-curriculum', { source: '../outside.json' })
    expect(badLoad.status).toBe(400)

    const badSheet = await postJson(routes, '/api/checkpoint/sheet', { outputBase: '../evil' })
    expect(badSheet.status).toBe(400)
  })

  it('rejects invalid JSON bodies and empty attempt batches cleanly with HTTP 400', async () => {
    const ws = await makeWorkspace()
    const routes = mount(ws)
    const route = routes.get('/api/checkpoint/attempts')!
    const badJson = await route.fetch(new Request('http://localhost/api/checkpoint/attempts', {
      method: 'POST',
      body: '{invalid',
    }))
    expect(badJson.status).toBe(400)

    const emptyBatch = await postJson(routes, '/api/checkpoint/attempts', { attempts: [] })
    expect(emptyBatch.status).toBe(400)
  })

  it('lists the bundled error-diagnosis skill via /api/checkpoint/skills', async () => {
    const routes = mount(await makeWorkspace())
    const res = await getJson(routes, '/api/checkpoint/skills')
    expect(res.status).toBe(200)
    expect(res.body.skills.map((s: { name: string }) => s.name)).toEqual(['error-diagnosis'])
  })

  it('serializes concurrent item upserts on the same store without dropping writes', async () => {
    const ws = await makeWorkspace()
    const routes = mount(ws)
    await postJson(routes, '/api/checkpoint/load-curriculum', { source: 'calculus-curriculum.json' })

    const [r1, r2] = await Promise.all([
      postJson(routes, '/api/checkpoint/item', { id: 'conc-1', stem: 'Q1', topicIds: ['calc.chain-rule'] }),
      postJson(routes, '/api/checkpoint/item', { id: 'conc-2', stem: 'Q2', topicIds: ['calc.by-parts'] }),
    ])
    expect(r1.status).toBe(200)
    expect(r2.status).toBe(200)

    const st = await getJson(routes, '/api/checkpoint/state')
    const ids = st.body.store.items.map((it: { id: string }) => it.id)
    expect(ids).toContain('conc-1')
    expect(ids).toContain('conc-2')
  })
})
