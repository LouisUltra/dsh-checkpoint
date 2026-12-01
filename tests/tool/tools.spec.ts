import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import dshSystemPrompt from '@deepseek-ai/dsh-system-prompt'
import dshTools from '@deepseek-ai/dsh-tools'
import * as toolExecutor from '@deepseek-ai/dsh-tool-executor-native'
import dshFsLocal from '@deepseek-ai/dsh-fs-local'
import { SkillRegistry } from '@deepseek-ai/dsh-skill'
import CheckpointRuntime from '../../src/core/index.ts'
import * as checkpointTool from '../../src/tool/index.ts'

const tempDirs: string[] = []

async function createHarness() {
  const workspace = await mkdtemp(join(tmpdir(), 'checkpoint-tool-test-'))
  tempDirs.push(workspace)
  const ctx = new Context()
  await ctx.plugin(dshSystemPrompt)
  await ctx.plugin(dshTools)
  await ctx.plugin({ apply: toolExecutor.apply, inject: toolExecutor.inject, name: toolExecutor.name })
  await ctx.plugin(dshFsLocal, { cwd: workspace })
  new SkillRegistry(ctx)
  await ctx.plugin(CheckpointRuntime)
  await ctx.plugin({
    apply: checkpointTool.apply,
    inject: checkpointTool.inject,
    Config: checkpointTool.Config,
    name: checkpointTool.name,
  })

  const agent = {
    id: 'test-agent',
    ctx: new Context(),
    status: 'running',
    session: { header: { cwd: workspace } },
  }

  const execute = async (name: string, args: Record<string, unknown> = {}) => {
    const batch = await ctx.tools.execute({
      calls: [{ id: name, name, arguments: JSON.stringify(args) }],
      signal: new AbortController().signal,
      agent: agent as never,
    })
    return batch.results[0]!.result
  }

  return { ctx, workspace, execute }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

describe('Checkpoint model-facing tools (DSH runtime)', () => {
  it('checkpoint_validate_curriculum validates bundled examples and flags cycles in workspace JSON', async () => {
    const { workspace, execute } = await createHarness()
    const ok = await execute('checkpoint_validate_curriculum', { path: 'mechanics-curriculum.json' })
    expect(ok.isError).toBe(false)
    expect((ok.value as { valid: boolean }).valid).toBe(true)

    await writeFile(join(workspace, 'cyclic.json'), JSON.stringify({
      id: 'cyc',
      title: 'Cycle',
      subject: 'Math',
      chapters: [{
        id: 'c1',
        title: 'C1',
        sections: [{
          id: 's1',
          title: 'S1',
          topics: [
            { id: 'a', title: 'A', prerequisites: ['b'] },
            { id: 'b', title: 'B', prerequisites: ['a'] },
          ],
        }],
      }],
    }))
    const bad = await execute('checkpoint_validate_curriculum', { path: 'cyclic.json' })
    expect(bad.isError).toBe(false)
    const val = bad.value as { valid: boolean; errors: Array<{ kind: string }> }
    expect(val.valid).toBe(false)
    expect(val.errors.some(e => e.kind === 'cycle')).toBe(true)
  })

  it('checkpoint_load_curriculum initializes store and imports seed items atomically via ctx.fs', async () => {
    const { workspace, execute } = await createHarness()
    const loaded = await execute('checkpoint_load_curriculum', { path: 'calculus-curriculum.json' })
    expect(loaded.isError).toBe(false)
    const val = loaded.value as { topics: number; importedSeedItems: number }
    expect(val.topics).toBe(8)
    expect(val.importedSeedItems).toBe(6)

    const disk = JSON.parse(await readFile(join(workspace, 'checkpoint/store.json'), 'utf8'))
    expect(disk.scheme.id).toBe('calculus-basics-v1')
    expect(disk.items).toHaveLength(6)
  })

  it('checkpoint_upsert_item adds and updates items while rejecting unknown curriculum topics', async () => {
    const { execute } = await createHarness()
    await execute('checkpoint_load_curriculum', { path: 'calculus-curriculum.json' })

    const added = await execute('checkpoint_upsert_item', {
      id: 'custom-1',
      stem: '求 lim_{x->0} sin(3x)/x',
      topicIds: ['calc.limit-algebra'],
      difficulty: 1,
      answer: '3',
    })
    expect(added.isError).toBe(false)
    expect((added.value as { action: string }).action).toBe('added')

    const bad = await execute('checkpoint_upsert_item', {
      stem: 'Invalid topic',
      topicIds: ['nonexistent.topic'],
    })
    expect(bad.isError).toBe(true)
  })

  it('checkpoint_record_attempts rolls back invalid batches without writing', async () => {
    const { workspace, execute } = await createHarness()
    await execute('checkpoint_load_curriculum', { path: 'mechanics-curriculum.json' })
    const before = await readFile(join(workspace, 'checkpoint/store.json'), 'utf8')

    const bad = await execute('checkpoint_record_attempts', {
      attempts: [
        { itemId: 'mech-001', correct: true },
        { itemId: 'missing-item', correct: false },
      ],
    })
    expect(bad.isError).toBe(true)
    expect(await readFile(join(workspace, 'checkpoint/store.json'), 'utf8')).toBe(before)
  })

  it('checkpoint_diagnose ranks non-tested defective root prerequisites first', async () => {
    const { execute } = await createHarness()
    await execute('checkpoint_load_curriculum', { path: 'mechanics-curriculum.json' })
    const rec = await execute('checkpoint_record_attempts', {
      attempts: [
        { itemId: 'mech-002', correct: true, date: '2026-12-01' },
        { itemId: 'mech-002', correct: true, date: '2026-12-02' },
        {
          itemId: 'mech-006',
          correct: false,
          date: '2026-12-02',
          defectTopicIds: ['mech.vec-decomp'],
          mistakeCause: 'concept',
        },
      ],
    })
    expect(rec.isError).toBe(false)

    const diag = await execute('checkpoint_diagnose')
    expect(diag.isError).toBe(false)
    const val = diag.value as {
      summary: { mastered: number; weak: number }
      rankedRemediation: Array<{ topicId: string; status: string; testedCount: number; defectCount: number }>
      reviewUnits: Array<{ id: string }>
    }
    expect(val.summary.mastered).toBe(1)
    expect(val.summary.weak).toBeGreaterThanOrEqual(2)
    expect(val.rankedRemediation[0]!.topicId).toBe('mech.vec-decomp')
    expect(val.rankedRemediation[0]!.testedCount).toBe(0)
    expect(val.rankedRemediation[0]!.defectCount).toBe(1)
    expect(val.reviewUnits).toHaveLength(3)
  })

  it('checkpoint_generate_sheet exports escaped A4 HTML and Markdown via ctx.fs', async () => {
    const { workspace, execute } = await createHarness()
    await execute('checkpoint_load_curriculum', { path: 'mechanics-curriculum.json' })
    await execute('checkpoint_upsert_item', {
      id: 'xss-item',
      stem: 'Test <script>bad()</script> force',
      topicIds: ['mech.vec-decomp'],
      difficulty: 2,
    })
    const gen = await execute('checkpoint_generate_sheet', {
      topicIds: ['mech.vec-decomp'],
      outputMarkdown: 'checkpoint/sheets/out.md',
      outputHtml: 'checkpoint/sheets/out.html',
    })
    expect(gen.isError).toBe(false)
    const html = await readFile(join(workspace, 'checkpoint/sheets/out.html'), 'utf8')
    expect(html).not.toContain('<script>bad()')
    expect(html).toContain('&lt;script&gt;bad()&lt;/script&gt;')
    const md = await readFile(join(workspace, 'checkpoint/sheets/out.md'), 'utf8')
    expect(md).toContain('xss-item')
  })

  it('refuses path traversal and symlink escapes across store and sheet outputs', async () => {
    const { workspace, execute } = await createHarness()
    const outside = await mkdtemp(join(tmpdir(), 'checkpoint-outside-'))
    tempDirs.push(outside)
    await symlink(outside, join(workspace, 'outlink'))

    const e1 = await execute('checkpoint_load_curriculum', { path: 'mechanics-curriculum.json', storePath: '../evil.json' })
    const e2 = await execute('checkpoint_load_curriculum', { path: 'mechanics-curriculum.json', storePath: 'outlink/evil.json' })
    await execute('checkpoint_load_curriculum', { path: 'mechanics-curriculum.json' })
    const e3 = await execute('checkpoint_generate_sheet', { outputHtml: 'outlink/evil.html' })
    expect(e1.isError).toBe(true)
    expect(e2.isError).toBe(true)
    expect(e3.isError).toBe(true)
  })
})
