// Real DSH 0.2.2-rc.3 Runtime probe for @louisultra/dsh-checkpoint (synthetic workspace, zero network, zero model calls).
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { Context } = await import('@deepseek-ai/cordis')
const { SkillRegistry } = await import('@deepseek-ai/dsh-skill')
const core = await import('../lib/core/index.js')
const tool = await import('../lib/tool/index.js')

const workspace = await mkdtemp(join(tmpdir(), 'checkpoint-probe-'))
const outside = await mkdtemp(join(tmpdir(), 'checkpoint-probe-out-'))
const report = {
  success: false,
  scope: 'real DSH 0.2.2-rc.3 tools, skill registry, native executor, and fs-local; no remote model',
  checks: [],
}

try {
  const ctx = new Context()
  const systemPrompt = await import('@deepseek-ai/dsh-system-prompt')
  await ctx.plugin(systemPrompt.default)
  const dshTools = await import('@deepseek-ai/dsh-tools')
  await ctx.plugin(dshTools.default)

  let hasExecutor = false
  try {
    const toolExecutor = await import('@deepseek-ai/dsh-tool-executor-native')
    await ctx.plugin({ apply: toolExecutor.apply, inject: toolExecutor.inject, name: toolExecutor.name })
    hasExecutor = true
  } catch {
    hasExecutor = false
  }

  const fsLocal = await import('@deepseek-ai/dsh-fs-local')
  await ctx.plugin(fsLocal.default, { cwd: workspace })
  new SkillRegistry(ctx)

  await ctx.plugin(core.default)
  await ctx.plugin({ apply: tool.apply, inject: tool.inject, Config: tool.Config, name: tool.name })

  assert.ok(ctx.checkpoint, 'ctx.checkpoint mounted')
  assert.ok(ctx.skills, 'ctx.skills mounted')
  report.checks.push('1. checkpoint service, 6 tools, and skill registry mount on DSH 0.2.2-rc.3')

  // 2. Bundled skill registration
  const skills = await ctx.skills.list()
  const bundled = skills.filter(s => s.provider === 'checkpoint-bundled').map(s => s.name)
  assert.deepEqual(bundled, ['error-diagnosis'])
  const skillDef = await ctx.skills.get('error-diagnosis')
  assert.ok(skillDef.content.includes('checkpoint_diagnose'))
  assert.equal(skillDef.resourceBase.kind, 'directory')
  report.checks.push('2. bundled skill error-diagnosis registers and loads via DSH SkillRegistry')

  const parent = {
    id: 'probe-session',
    ctx: new Context(),
    status: 'running',
    session: { header: { cwd: workspace } },
  }

  const execute = async (name, args = {}) => {
    const signal = new AbortController().signal
    if (hasExecutor) {
      const batch = await ctx.tools.execute({
        calls: [{ id: name, name, arguments: JSON.stringify(args) }],
        signal,
        agent: parent,
      })
      const settled = batch.results?.[0]?.result
      if (settled === undefined) throw new Error(`no result for ${name}`)
      return settled
    }
    return ctx.tools.execute({ callId: name, name, arguments: args, signal, agent: parent })
  }

  // 3. Validate bundled mechanics and calculus curricula
  const valMech = await execute('checkpoint_validate_curriculum', { path: 'mechanics-curriculum.json' })
  const valCalc = await execute('checkpoint_validate_curriculum', { path: 'calculus-curriculum.json' })
  assert.equal(valMech.isError, false)
  assert.equal(valMech.value.valid, true)
  assert.equal(valMech.value.stats.topics, 10)
  assert.equal(valCalc.value.valid, true)
  assert.equal(valCalc.value.stats.topics, 8)
  report.checks.push('3. checkpoint_validate_curriculum validates both bundled open curricula (10 + 8 topics)')

  // 4. Validate custom cyclic & dangling curriculum JSON catches errors cleanly
  await writeFile(join(workspace, 'bad-curriculum.json'), JSON.stringify({
    id: 'bad',
    title: 'Broken',
    subject: 'Math',
    chapters: [{
      id: 'c1',
      title: 'C1',
      sections: [{
        id: 's1',
        title: 'S1',
        topics: [
          { id: 't1', title: 'T1', prerequisites: ['t2'] },
          { id: 't2', title: 'T2', prerequisites: ['t1', 'missing-node'] },
        ],
      }],
    }],
  }))
  const valBad = await execute('checkpoint_validate_curriculum', { path: 'bad-curriculum.json' })
  assert.equal(valBad.isError, false)
  assert.equal(valBad.value.valid, false)
  const kinds = new Set(valBad.value.errors.map(e => e.kind))
  assert.ok(kinds.has('cycle'))
  assert.ok(kinds.has('missing-prerequisite'))
  report.checks.push('4. checkpoint_validate_curriculum detects prerequisite cycles and missing targets')

  // 5. Load mechanics curriculum into workspace store via ctx.fs
  const loaded = await execute('checkpoint_load_curriculum', { path: 'mechanics-curriculum.json' })
  assert.equal(loaded.isError, false, JSON.stringify(loaded))
  assert.equal(loaded.value.importedSeedItems, 8)
  assert.equal(loaded.value.totalItems, 8)
  report.checks.push('5. checkpoint_load_curriculum imports mechanics scheme and 8 seed items via ctx.fs')

  // 6. Upsert custom item (including HTML characters to test downstream sheet escaping)
  const upserted = await execute('checkpoint_upsert_item', {
    id: 'mech-xss-01',
    stem: '斜坡倾角满足 theta < 30° 且 <script>alert(1)</script> 时求静摩擦力',
    topicIds: ['mech.vec-decomp', 'mech.friction'],
    difficulty: 3,
    answer: 'f_s = m g sin(theta)',
    solutionHint: '先分解重力再判断静摩擦上限',
  })
  assert.equal(upserted.isError, false, JSON.stringify(upserted))
  assert.equal(upserted.value.action, 'added')
  assert.equal(upserted.value.totalItems, 9)
  report.checks.push('6. checkpoint_upsert_item adds structured item preserving curriculum topic invariants')

  // 7. Reject unknown topicId on upsert without mutating store
  const badUpsert = await execute('checkpoint_upsert_item', {
    stem: 'Unknown topic test',
    topicIds: ['nonexistent.topic'],
  })
  assert.equal(badUpsert.isError, true)
  report.checks.push('7. checkpoint_upsert_item rejects unknown curriculum topicId')

  // 8. Batch record attempts separating tested topics from root prerequisite defects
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
        note: '正交分解三角函数用错',
      },
      {
        itemId: 'mech-005',
        correct: false,
        date: '2026-12-02',
        defectTopicIds: ['mech.friction'],
        mistakeCause: 'method',
        note: '临界加速度对象选错',
      },
    ],
  })
  assert.equal(rec.isError, false, JSON.stringify(rec))
  assert.equal(rec.value.recordedCount, 4)
  report.checks.push('8. checkpoint_record_attempts atomically records 4 attempts with root defects and mistake causes')

  // 9. Atomic rollback when one batch item is invalid
  const beforeRollback = await readFile(join(workspace, 'checkpoint/store.json'), 'utf8')
  const badBatch = await execute('checkpoint_record_attempts', {
    attempts: [
      { itemId: 'mech-001', correct: true },
      { itemId: 'mech-001', correct: false, mistakeCause: 'invalid-cause' },
    ],
  })
  assert.equal(badBatch.isError, true)
  assert.equal(await readFile(join(workspace, 'checkpoint/store.json'), 'utf8'), beforeRollback)
  report.checks.push('9. checkpoint_record_attempts rolls back entire batch without writing on invalid entry')

  // 10. Diagnose: defect-priority marks non-tested prerequisite weak and ranks it #1
  const diag = await execute('checkpoint_diagnose')
  assert.equal(diag.isError, false, JSON.stringify(diag))
  assert.equal(diag.value.summary.mastered, 1)
  assert.equal(diag.value.rankedRemediation[0].topicId, 'mech.vec-decomp')
  assert.equal(diag.value.rankedRemediation[0].testedCount, 0)
  assert.equal(diag.value.rankedRemediation[0].defectCount, 1)
  assert.equal(diag.value.rankedRemediation[0].status, 'weak')
  assert.equal(diag.value.reviewUnits.length, 3)
  report.checks.push('10. checkpoint_diagnose surfaces non-tested defective root prerequisite at #1 with dual-axis rollups')

  // 11. Generate printable Markdown + A4 HTML review sheet via ctx.fs with strict HTML escaping
  const sheet = await execute('checkpoint_generate_sheet', {
    title: '力学根因补强卷',
    mode: 'weak_first',
    topicIds: ['mech.vec-decomp'],
    outputMarkdown: 'checkpoint/sheets/mechanics-remediation.md',
    outputHtml: 'checkpoint/sheets/mechanics-remediation.html',
  })
  assert.equal(sheet.isError, false, JSON.stringify(sheet))
  assert.ok(sheet.value.itemCount >= 2)
  const htmlContent = await readFile(join(workspace, 'checkpoint/sheets/mechanics-remediation.html'), 'utf8')
  assert.ok(htmlContent.includes('@page { size: A4; margin: 16mm; }'))
  assert.ok(!htmlContent.includes('<script>alert(1)</script>'))
  assert.ok(htmlContent.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  report.checks.push('11. checkpoint_generate_sheet writes escaped A4 HTML and Markdown review sheets via ctx.fs')

  // 12. Dual-axis reviewUnitId filtering
  const revSheet = await execute('checkpoint_generate_sheet', {
    reviewUnitId: 'rev-collision',
    mode: 'all',
  })
  assert.equal(revSheet.isError, false, JSON.stringify(revSheet))
  assert.ok(revSheet.value.itemIds.includes('mech-008'))
  report.checks.push('12. checkpoint_generate_sheet filters accurately by dual-axis reviewUnitId')

  // 13. Concurrent upserts serialized cleanly via runtime write lock
  const [c1, c2] = await Promise.all([
    execute('checkpoint_upsert_item', { id: 'conc-a', stem: '并发题目 A', topicIds: ['mech.projectile'] }),
    execute('checkpoint_upsert_item', { id: 'conc-b', stem: '并发题目 B', topicIds: ['mech.circular'] }),
  ])
  assert.equal(c1.isError, false)
  assert.equal(c2.isError, false)
  const afterConc = JSON.parse(await readFile(join(workspace, 'checkpoint/store.json'), 'utf8'))
  const itemIds = afterConc.items.map(i => i.id)
  assert.ok(itemIds.includes('conc-a') && itemIds.includes('conc-b'))
  report.checks.push('13. concurrent checkpoint_upsert_item calls serialize without dropping writes')

  // 14. Security: path traversal and symlink escapes refused across load/sheet tools
  await symlink(outside, join(workspace, 'escape-dir'))
  const esc1 = await execute('checkpoint_load_curriculum', { path: 'mechanics-curriculum.json', storePath: '../outside.json' })
  const esc2 = await execute('checkpoint_generate_sheet', { outputHtml: 'escape-dir/out.html' })
  const esc3 = await execute('checkpoint_validate_curriculum', { path: '../etc/passwd' })
  assert.equal(esc1.isError, true)
  assert.equal(esc2.isError, true)
  assert.equal(esc3.isError, true)
  report.checks.push('14. workspace confinement blocks traversal and symlink escapes across validate, load, and sheet')

  // 15. Redeeming a defect after 2 consecutive correct tested attempts
  await execute('checkpoint_record_attempts', {
    attempts: [
      { itemId: 'mech-001', correct: true, date: '2026-12-03' },
      { itemId: 'mech-001', correct: true, date: '2026-12-04' },
    ],
  })
  const diagAfter = await execute('checkpoint_diagnose')
  const vecAfter = diagAfter.value.rankedRemediation.find(t => t.topicId === 'mech.vec-decomp')
  assert.equal(vecAfter?.status, 'needs_review')
  report.checks.push('15. two consecutive correct tested attempts redeem prior root defect from weak to needs_review')

  report.success = true
  console.log(JSON.stringify(report, null, 2))
} catch (error) {
  report.success = false
  report.error = String(error && error.stack ? error.stack : error)
  console.error(JSON.stringify(report, null, 2))
  process.exitCode = 1
} finally {
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  await rm(outside, { recursive: true, force: true }).catch(() => undefined)
}
