/**
 * Six deterministic model-facing Checkpoint tools registered over `ctx.checkpoint`:
 *   1. `checkpoint_validate_curriculum`: validates any custom curriculum JSON DAG
 *   2. `checkpoint_load_curriculum`: loads a validated curriculum into the workspace store
 *   3. `checkpoint_upsert_item`: adds or updates structured problem items preserving invariants
 *   4. `checkpoint_record_attempts`: atomically batch-records attempts with tested vs defect topics
 *   5. `checkpoint_diagnose`: defect-priority mastery & prerequisite weakness propagation engine
 *   6. `checkpoint_generate_sheet`: targeted printable Markdown + A4 HTML review sheet exporter
 *
 * @module @louisultra/dsh-checkpoint/tool
 */
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-fs'
import { mkdir, readFile, realpath } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import {
  applyCurriculumToStore,
  bundledExamplesDir,
  CheckpointError,
  createEmptyStore,
  diagnoseMastery,
  generateReviewSheet,
  isCheckpointError,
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
} from '../core/index.ts'

export const name = 'tool-checkpoint'
export const inject = ['tools', 'checkpoint', 'fs']

export interface Config {
  readonly storePath?: string
}

export const Config: z<Config> = z.object({
  storePath: z.string(),
})

const BUNDLED_EXAMPLES = new Set(['mechanics-curriculum.json', 'calculus-curriculum.json'])

function toToolError(error: unknown): Error {
  if (isCheckpointError(error)) return error
  if (error instanceof Error) return error
  return new Error(String(error))
}

async function resolveWorkspaceRoot(
  ctx: Context,
  sessionCwd: string | undefined,
  signal: AbortSignal | undefined,
): Promise<string> {
  if (sessionCwd !== undefined && sessionCwd.trim().length > 0) {
    return await realpath(sessionCwd).catch(() => sessionCwd)
  }
  const fs = ctx.fs
  if (fs !== undefined) {
    const dot = await fs.resolve('.', { ...(signal !== undefined ? { signal } : {}) })
    const p = fs.processPath(dot)
    return await realpath(p).catch(() => p)
  }
  return await realpath(process.cwd()).catch(() => process.cwd())
}

async function resolveConfinedFile(
  ctx: Context,
  workspaceRoot: string,
  candidate: string,
  signal: AbortSignal | undefined,
): Promise<{ readonly canonical: string; readonly display: string }> {
  const canonical = await withinWorkspace(workspaceRoot, candidate)
  if (canonical === undefined) {
    throw new CheckpointError(
      `path ${JSON.stringify(candidate)} escapes the workspace root`,
      'CHECKPOINT_WORKSPACE_ESCAPE',
    )
  }
  const fs = ctx.fs
  if (fs !== undefined) {
    const wsTarget = await fs.resolve(workspaceRoot, { ...(signal !== undefined ? { signal } : {}) })
    const fileTarget = await fs.resolve(canonical, { ...(signal !== undefined ? { signal } : {}) })
    if (!fs.contains(wsTarget, fileTarget)) {
      throw new CheckpointError(
        `path ${JSON.stringify(candidate)} is outside the active filesystem root`,
        'CHECKPOINT_WORKSPACE_ESCAPE',
      )
    }
  }
  const display = relative(workspaceRoot, canonical).split(sep).join('/')
  return { canonical, display }
}

async function loadStoreFromFs(
  ctx: Context,
  canonicalStorePath: string,
  signal: AbortSignal | undefined,
): Promise<CheckpointStore> {
  const fs = ctx.fs
  if (fs === undefined) throw new CheckpointError('checkpoint requires the fs service', 'CHECKPOINT_IO')
  const target = await fs.resolve(canonicalStorePath, { ...(signal !== undefined ? { signal } : {}) })
  let raw: string
  try {
    raw = await fs.readText(target, signal)
  } catch (error) {
    const code = (error as { code?: string })?.code
    if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR') || code === 'FS_NOT_FOUND') {
      return createEmptyStore()
    }
    throw new CheckpointError(
      `cannot read checkpoint store: ${error instanceof Error ? error.message : String(error)}`,
      'CHECKPOINT_IO',
      { cause: error },
    )
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new CheckpointError('checkpoint store is not valid JSON', 'CHECKPOINT_STORE_INVALID', { cause: error })
  }
  return parseStore(parsed)
}

async function writeTextViaFs(
  ctx: Context,
  canonicalPath: string,
  content: string,
  exec: { readonly signal?: AbortSignal; readonly agent?: { readonly session: unknown } },
): Promise<void> {
  const fs = ctx.fs
  if (fs === undefined) throw new CheckpointError('checkpoint requires the fs service', 'CHECKPOINT_IO')
  await mkdir(dirname(canonicalPath), { recursive: true })
  const target = await fs.resolve(canonicalPath, { ...(exec.signal !== undefined ? { signal: exec.signal } : {}) })
  const sandboxPolicy = ctx.get('sandboxPolicy')?.resolve(exec.agent !== undefined ? { session: exec.agent.session as never } : {})
  await fs.writeText(target, content, undefined, exec.signal, sandboxPolicy)
}

async function readCurriculumInput(
  ctx: Context,
  workspaceRoot: string,
  pathOrExample: string,
  signal: AbortSignal | undefined,
): Promise<{ readonly raw: unknown; readonly sourceLabel: string }> {
  const trimmed = pathOrExample.trim()
  let text: string
  let sourceLabel: string

  if (BUNDLED_EXAMPLES.has(trimmed)) {
    text = await readFile(join(bundledExamplesDir(), trimmed), 'utf8')
    sourceLabel = `bundled:${trimmed}`
  } else {
    const fs = ctx.fs
    if (fs === undefined) throw new CheckpointError('checkpoint requires the fs service', 'CHECKPOINT_IO')
    const confined = await resolveConfinedFile(ctx, workspaceRoot, trimmed, signal)
    const target = await fs.resolve(confined.canonical, { ...(signal !== undefined ? { signal } : {}) })
    text = await fs.readText(target, signal)
    sourceLabel = confined.display
  }

  try {
    return { raw: JSON.parse(text), sourceLabel }
  } catch (error) {
    throw new CheckpointError(
      `curriculum JSON at ${sourceLabel} could not be parsed: ${error instanceof Error ? error.message : String(error)}`,
      'CHECKPOINT_CURRICULUM_INVALID',
      { cause: error },
    )
  }
}

export const apply = (ctx: Context, config: Config = {}): void => {
  const defaultStorePath = config.storePath ?? ctx.checkpoint.config.storePath

  // 1. checkpoint_validate_curriculum
  ctx.tools.register(defineTool({
    name: 'checkpoint_validate_curriculum',
    description: 'Validate any open curriculum JSON file (workspace path or bundled example name: mechanics-curriculum.json, calculus-curriculum.json) for structural schema, duplicate IDs, missing prerequisite targets, self-prerequisites, prerequisite dependency cycles, and review-axis topic mappings.',
    parameters: {
      path: { type: 'string', required: true, description: 'Workspace path of curriculum JSON, or bundled example filename (mechanics-curriculum.json / calculus-curriculum.json)' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          source: { type: 'string' },
          valid: { type: 'boolean' },
          stats: {
            type: 'object',
            additionalProperties: false,
            properties: {
              chapters: { type: 'number' },
              sections: { type: 'number' },
              topics: { type: 'number' },
              prerequisiteEdges: { type: 'number' },
              reviewUnits: { type: 'number' },
              seedItems: { type: 'number' },
            },
          },
          errors: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                kind: { type: 'string' },
                severity: { type: 'string' },
                path: { type: 'string' },
                message: { type: 'string' },
                cycle: { type: 'array', items: { type: 'string' } },
              },
            },
          },
          warnings: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                kind: { type: 'string' },
                severity: { type: 'string' },
                path: { type: 'string' },
                message: { type: 'string' },
              },
            },
          },
        },
      },
      render: (_args, value): ContentBlock[] => {
        const res = value as {
          source: string
          valid: boolean
          stats: { chapters: number; sections: number; topics: number; prerequisiteEdges: number; reviewUnits: number }
          errors: Array<{ kind: string; message: string }>
          warnings: Array<{ message: string }>
        }
        const lines = [
          `Curriculum validation (${res.source}): ${res.valid ? 'VALID' : 'INVALID'}`,
          `chapters=${res.stats.chapters}, sections=${res.stats.sections}, topics=${res.stats.topics}, prereqs=${res.stats.prerequisiteEdges}, reviewUnits=${res.stats.reviewUnits}`,
          ...res.errors.map(e => `- [error/${e.kind}] ${e.message}`),
          ...res.warnings.map(w => `- [warn] ${w.message}`),
        ]
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args, exec) {
      try {
        const workspaceRoot = await resolveWorkspaceRoot(ctx, exec.agent?.session.header.cwd, exec.signal)
        const { raw, sourceLabel } = await readCurriculumInput(ctx, workspaceRoot, args.path, exec.signal)
        const report = validateCurriculumScheme(raw)
        return {
          source: sourceLabel,
          valid: report.valid,
          stats: { ...report.stats },
          errors: report.errors.map(e => ({
            kind: e.kind,
            severity: e.severity,
            path: e.path,
            message: e.message,
            ...(e.cycle !== undefined ? { cycle: [...e.cycle] } : {}),
          })),
          warnings: report.warnings.map(w => ({
            kind: w.kind,
            severity: w.severity,
            path: w.path,
            message: w.message,
          })),
        }
      } catch (error) {
        throw toToolError(error)
      }
    },
  }))

  // 2. checkpoint_load_curriculum
  ctx.tools.register(defineTool({
    name: 'checkpoint_load_curriculum',
    description: 'Validate and load an open curriculum JSON scheme (workspace file or bundled example: mechanics-curriculum.json, calculus-curriculum.json) into the workspace Checkpoint mastery store, optionally importing its seed diagnostic items atomically via ctx.fs.',
    parameters: {
      path: { type: 'string', required: true, description: 'Workspace path of curriculum JSON or bundled example filename' },
      storePath: { type: 'string', description: 'Workspace store path (default checkpoint/store.json)' },
      importSeedItems: { type: 'boolean', description: 'Whether to import seed items declared in the curriculum (default true)' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          storePath: { type: 'string' },
          source: { type: 'string' },
          curriculumId: { type: 'string' },
          title: { type: 'string' },
          subject: { type: 'string' },
          chapters: { type: 'number' },
          topics: { type: 'number' },
          reviewUnits: { type: 'number' },
          importedSeedItems: { type: 'number' },
          totalItems: { type: 'number' },
        },
      },
      render: (_args, value): ContentBlock[] => {
        const res = value as {
          storePath: string
          title: string
          subject: string
          chapters: number
          topics: number
          importedSeedItems: number
          totalItems: number
        }
        return [{
          type: 'text',
          text: `Loaded curriculum "${res.title}" (${res.subject}) into ${res.storePath}: ${res.chapters} chapters, ${res.topics} topics, imported ${res.importedSeedItems} seed items (total items=${res.totalItems}).`,
        }]
      },
    },
    async execute(args, exec) {
      try {
        const workspaceRoot = await resolveWorkspaceRoot(ctx, exec.agent?.session.header.cwd, exec.signal)
        const storeConfined = await resolveConfinedFile(ctx, workspaceRoot, args.storePath ?? defaultStorePath, exec.signal)
        const { raw, sourceLabel } = await readCurriculumInput(ctx, workspaceRoot, args.path, exec.signal)
        const scheme = requireValidCurriculum(raw)
        const validation = validateCurriculumScheme(scheme)

        return await ctx.checkpoint.withFileWrite(storeConfined.canonical, async () => {
          const current = await loadStoreFromFs(ctx, storeConfined.canonical, exec.signal)
          const { store: next, importedSeedItems } = applyCurriculumToStore(current, scheme, {
            importSeedItems: args.importSeedItems ?? true,
          })
          await writeTextViaFs(ctx, storeConfined.canonical, JSON.stringify(next, null, 2) + '\n', exec)
          return {
            storePath: storeConfined.display,
            source: sourceLabel,
            curriculumId: scheme.id,
            title: scheme.title,
            subject: scheme.subject,
            chapters: validation.stats.chapters,
            topics: validation.stats.topics,
            reviewUnits: validation.stats.reviewUnits,
            importedSeedItems,
            totalItems: next.items.length,
          }
        })
      } catch (error) {
        throw toToolError(error)
      }
    },
  }))

  // 3. checkpoint_upsert_item
  ctx.tools.register(defineTool({
    name: 'checkpoint_upsert_item',
    description: 'Add or update a structured problem item (stem, topicIds, difficulty 1-5, answer, solutionHint, source, tags) in the workspace Checkpoint store while validating topic IDs against the loaded curriculum and writing atomically via ctx.fs.',
    parameters: {
      id: { type: 'string', description: 'Optional unique item id (auto-assigned if omitted; pass existing id to update)' },
      stem: { type: 'string', required: true, description: 'Problem statement text' },
      topicIds: { type: 'array', required: true, items: { type: 'string' }, description: 'Tested curriculum topic IDs' },
      difficulty: { type: 'number', description: 'Difficulty integer 1-5 (default 3)' },
      answer: { type: 'string', description: 'Optional reference answer' },
      solutionHint: { type: 'string', description: 'Optional key reasoning step or hint' },
      source: { type: 'string', description: 'Optional source label (e.g. homework/quiz)' },
      tags: { type: 'array', items: { type: 'string' }, description: 'Optional tags' },
      storePath: { type: 'string', description: 'Workspace store path (default checkpoint/store.json)' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          storePath: { type: 'string' },
          action: { type: 'string' },
          item: {
            type: 'object',
            additionalProperties: false,
            properties: {
              id: { type: 'string' },
              stem: { type: 'string' },
              topicIds: { type: 'array', items: { type: 'string' } },
              difficulty: { type: 'number' },
              answer: { type: 'string' },
              solutionHint: { type: 'string' },
              source: { type: 'string' },
              tags: { type: 'array', items: { type: 'string' } },
            },
          },
          totalItems: { type: 'number' },
        },
      },
      render: (_args, value): ContentBlock[] => {
        const res = value as { action: string; item: { id: string; topicIds: string[]; difficulty: number }; totalItems: number }
        return [{
          type: 'text',
          text: `Item ${res.action}: ${res.item.id} (topics=[${res.item.topicIds.join(', ')}], difficulty=${res.item.difficulty}/5, total items=${res.totalItems}).`,
        }]
      },
    },
    async execute(args, exec) {
      try {
        const workspaceRoot = await resolveWorkspaceRoot(ctx, exec.agent?.session.header.cwd, exec.signal)
        const storeConfined = await resolveConfinedFile(ctx, workspaceRoot, args.storePath ?? defaultStorePath, exec.signal)

        return await ctx.checkpoint.withFileWrite(storeConfined.canonical, async () => {
          const current = await loadStoreFromFs(ctx, storeConfined.canonical, exec.signal)
          const { store: next, item, action } = upsertProblemItem(current, {
            ...(args.id !== undefined ? { id: args.id } : {}),
            stem: args.stem,
            topicIds: args.topicIds ?? [],
            ...(args.difficulty !== undefined ? { difficulty: args.difficulty } : {}),
            ...(args.answer !== undefined ? { answer: args.answer } : {}),
            ...(args.solutionHint !== undefined ? { solutionHint: args.solutionHint } : {}),
            ...(args.source !== undefined ? { source: args.source } : {}),
            ...(args.tags !== undefined ? { tags: args.tags } : {}),
          })
          await writeTextViaFs(ctx, storeConfined.canonical, JSON.stringify(next, null, 2) + '\n', exec)
          return {
            storePath: storeConfined.display,
            action,
            item: {
              id: item.id,
              stem: item.stem,
              topicIds: [...item.topicIds],
              difficulty: item.difficulty,
              ...(item.answer !== undefined ? { answer: item.answer } : {}),
              ...(item.solutionHint !== undefined ? { solutionHint: item.solutionHint } : {}),
              ...(item.source !== undefined ? { source: item.source } : {}),
              ...(item.tags !== undefined ? { tags: [...item.tags] } : {}),
            },
            totalItems: next.items.length,
          }
        })
      } catch (error) {
        throw toToolError(error)
      }
    },
  }))

  // 4. checkpoint_record_attempts
  ctx.tools.register(defineTool({
    name: 'checkpoint_record_attempts',
    description: 'Atomically batch-record learner practice attempts distinguishing testedTopicIds (what the problem tests) from defectTopicIds (root broken prerequisite/step) and mistakeCause (concept, method, calculation, reading). Rejects the whole batch without writing if any entry is invalid.',
    parameters: {
      attempts: {
        type: 'array',
        required: true,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            itemId: { type: 'string', required: true },
            correct: { type: 'boolean', required: true },
            date: { type: 'string', description: 'YYYY-MM-DD (defaults to today)' },
            testedTopicIds: { type: 'array', items: { type: 'string' }, description: 'Optional override; defaults to item.topicIds' },
            defectTopicIds: { type: 'array', items: { type: 'string' }, description: 'Distinct root defect topic IDs (may point to prerequisite topics)' },
            mistakeCause: { type: 'string', description: 'concept | method | calculation | reading' },
            note: { type: 'string', description: 'Short diagnostic note on the mistake or breakthrough' },
          },
        },
        description: 'Batch of attempt records to save atomically',
      },
      storePath: { type: 'string', description: 'Workspace store path (default checkpoint/store.json)' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          storePath: { type: 'string' },
          recordedCount: { type: 'number' },
          totalAttempts: { type: 'number' },
          recordedIds: { type: 'array', items: { type: 'string' } },
        },
      },
      render: (_args, value): ContentBlock[] => {
        const res = value as { storePath: string; recordedCount: number; totalAttempts: number; recordedIds: string[] }
        return [{
          type: 'text',
          text: `Recorded ${res.recordedCount} attempt(s) [${res.recordedIds.join(', ')}] in ${res.storePath} (total attempts=${res.totalAttempts}).`,
        }]
      },
    },
    async execute(args, exec) {
      try {
        const workspaceRoot = await resolveWorkspaceRoot(ctx, exec.agent?.session.header.cwd, exec.signal)
        const storeConfined = await resolveConfinedFile(ctx, workspaceRoot, args.storePath ?? defaultStorePath, exec.signal)
        const rawAttempts = (args.attempts ?? []).map((entry): AttemptInput => ({
          itemId: entry.itemId ?? '',
          correct: Boolean(entry.correct),
          ...(entry.date !== undefined ? { date: entry.date } : {}),
          ...(entry.testedTopicIds !== undefined ? { testedTopicIds: entry.testedTopicIds } : {}),
          ...(entry.defectTopicIds !== undefined ? { defectTopicIds: entry.defectTopicIds } : {}),
          ...(entry.mistakeCause !== undefined ? { mistakeCause: entry.mistakeCause } : {}),
          ...(entry.note !== undefined ? { note: entry.note } : {}),
        }))

        return await ctx.checkpoint.withFileWrite(storeConfined.canonical, async () => {
          const current = await loadStoreFromFs(ctx, storeConfined.canonical, exec.signal)
          const { store: next, recorded } = recordAttemptsBatch(current, rawAttempts)
          await writeTextViaFs(ctx, storeConfined.canonical, JSON.stringify(next, null, 2) + '\n', exec)
          return {
            storePath: storeConfined.display,
            recordedCount: recorded.length,
            totalAttempts: next.attempts.length,
            recordedIds: recorded.map(r => r.id),
          }
        })
      } catch (error) {
        throw toToolError(error)
      }
    },
  }))

  // 5. checkpoint_diagnose
  ctx.tools.register(defineTool({
    name: 'checkpoint_diagnose',
    description: 'Compute per-topic mastery status (unpracticed, mastered, needs_review, weak — prioritizing recorded defects even on non-tested prerequisite topics), prerequisite weakness propagation, ranked remediation priorities, chapter rollups, and dual-axis review unit rollups.',
    parameters: {
      storePath: { type: 'string', description: 'Workspace store path (default checkpoint/store.json)' },
      sinceDate: { type: 'string', description: 'Optional YYYY-MM-DD lower date bound' },
      untilDate: { type: 'string', description: 'Optional YYYY-MM-DD upper date bound' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          curriculumId: { type: 'string' },
          curriculumTitle: { type: 'string' },
          subject: { type: 'string' },
          summary: {
            type: 'object',
            additionalProperties: false,
            properties: {
              totalTopics: { type: 'number' },
              mastered: { type: 'number' },
              needsReview: { type: 'number' },
              weak: { type: 'number' },
              unpracticed: { type: 'number' },
              masteryPct: { type: 'number' },
              totalItems: { type: 'number' },
              totalAttempts: { type: 'number' },
              overallAccuracy: { type: 'number' },
              mistakeCauses: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  concept: { type: 'number' },
                  method: { type: 'number' },
                  calculation: { type: 'number' },
                  reading: { type: 'number' },
                },
              },
            },
          },
          rankedRemediation: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                topicId: { type: 'string' },
                title: { type: 'string' },
                status: { type: 'string' },
                masteryScore: { type: 'number' },
                testedCount: { type: 'number' },
                defectCount: { type: 'number' },
                downstreamImpactCount: { type: 'number' },
                blockingWeakPrereqs: { type: 'array', items: { type: 'string' } },
                remediationPriority: { type: 'number' },
                reason: { type: 'string' },
              },
            },
          },
          reviewUnits: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string' },
                title: { type: 'string' },
                masteryPct: { type: 'number' },
                weak: { type: 'number' },
                needsReview: { type: 'number' },
                mastered: { type: 'number' },
              },
            },
          },
        },
      },
      render: (_args, value): ContentBlock[] => {
        const res = value as {
          curriculumTitle?: string
          summary: { totalTopics: number; mastered: number; needsReview: number; weak: number; unpracticed: number; masteryPct: number; totalAttempts: number }
          rankedRemediation: Array<{ topicId: string; title: string; status: string; remediationPriority: number; reason: string }>
        }
        const lines = [
          `Diagnosis (${res.curriculumTitle ?? 'no curriculum'}): mastery=${res.summary.masteryPct}% | mastered=${res.summary.mastered}, needs_review=${res.summary.needsReview}, weak=${res.summary.weak}, unpracticed=${res.summary.unpracticed} (attempts=${res.summary.totalAttempts})`,
          ...res.rankedRemediation.slice(0, 10).map((t, idx) =>
            `${idx + 1}. [${t.status}] ${t.title} (${t.topicId}, priority=${t.remediationPriority}): ${t.reason}`,
          ),
        ]
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args, exec) {
      try {
        const workspaceRoot = await resolveWorkspaceRoot(ctx, exec.agent?.session.header.cwd, exec.signal)
        const storeConfined = await resolveConfinedFile(ctx, workspaceRoot, args.storePath ?? defaultStorePath, exec.signal)
        const store = await loadStoreFromFs(ctx, storeConfined.canonical, exec.signal)
        const report = diagnoseMastery(store, {
          ...(args.sinceDate !== undefined ? { sinceDate: args.sinceDate } : {}),
          ...(args.untilDate !== undefined ? { untilDate: args.untilDate } : {}),
        })
        return {
          ...(report.curriculumId !== undefined ? { curriculumId: report.curriculumId } : {}),
          ...(report.curriculumTitle !== undefined ? { curriculumTitle: report.curriculumTitle } : {}),
          ...(report.subject !== undefined ? { subject: report.subject } : {}),
          summary: {
            ...report.summary,
            mistakeCauses: { ...report.summary.mistakeCauses },
          },
          rankedRemediation: report.rankedRemediation.map(t => ({
            topicId: t.topicId,
            title: t.title,
            status: t.status,
            masteryScore: t.masteryScore,
            testedCount: t.testedCount,
            defectCount: t.defectCount,
            downstreamImpactCount: t.downstreamImpactCount,
            blockingWeakPrereqs: [...t.blockingWeakPrereqs],
            remediationPriority: t.remediationPriority,
            reason: t.reason,
          })),
          ...(report.reviewAxis !== undefined
            ? {
                reviewUnits: report.reviewAxis.units.map(u => ({
                  id: u.id,
                  title: u.title,
                  masteryPct: u.masteryPct,
                  weak: u.weak,
                  needsReview: u.needsReview,
                  mastered: u.mastered,
                })),
              }
            : {}),
        }
      } catch (error) {
        throw toToolError(error)
      }
    },
  }))

  // 6. checkpoint_generate_sheet
  ctx.tools.register(defineTool({
    name: 'checkpoint_generate_sheet',
    description: 'Select targeted review/redo problem sets by topicIds, weakness rank, date window, or reviewAxis unit, and export clean zero-dependency printable Markdown and A4 print-ready HTML sheets via ctx.fs (honoring sandboxPolicy and strict HTML escaping).',
    parameters: {
      title: { type: 'string', description: 'Optional sheet title' },
      mode: { type: 'string', description: 'Selection mode: weak_first (default), mistakes_only, unpracticed, or all' },
      topicIds: { type: 'array', items: { type: 'string' }, description: 'Filter to specific curriculum topic IDs' },
      reviewUnitId: { type: 'string', description: 'Filter to a mapped dual-axis review unit ID' },
      sinceDate: { type: 'string', description: 'Filter attempts on or after YYYY-MM-DD' },
      untilDate: { type: 'string', description: 'Filter attempts on or before YYYY-MM-DD' },
      limit: { type: 'number', description: 'Max number of items (1-50, default 10)' },
      includeAnswers: { type: 'boolean', description: 'Include reference answers & hints section (default true)' },
      outputMarkdown: { type: 'string', description: 'Workspace path for Markdown output (e.g. checkpoint/sheets/review.md)' },
      outputHtml: { type: 'string', description: 'Workspace path for A4 printable HTML output (e.g. checkpoint/sheets/review.html)' },
      storePath: { type: 'string', description: 'Workspace store path (default checkpoint/store.json)' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          title: { type: 'string' },
          mode: { type: 'string' },
          itemCount: { type: 'number' },
          itemIds: { type: 'array', items: { type: 'string' } },
          markdownPath: { type: 'string' },
          htmlPath: { type: 'string' },
          markdownPreview: { type: 'string' },
        },
      },
      render: (_args, value): ContentBlock[] => {
        const res = value as { title: string; itemCount: number; itemIds: string[]; markdownPath?: string; htmlPath?: string }
        const files = [res.markdownPath, res.htmlPath].filter(Boolean).join(', ')
        return [{
          type: 'text',
          text: `Generated "${res.title}" (${res.itemCount} items: ${res.itemIds.join(', ') || 'none'})${files ? ` -> ${files}` : ''}.`,
        }]
      },
    },
    async execute(args, exec) {
      try {
        const workspaceRoot = await resolveWorkspaceRoot(ctx, exec.agent?.session.header.cwd, exec.signal)
        const storeConfined = await resolveConfinedFile(ctx, workspaceRoot, args.storePath ?? defaultStorePath, exec.signal)
        const store = await loadStoreFromFs(ctx, storeConfined.canonical, exec.signal)
        const diagnosis = diagnoseMastery(store, {
          ...(args.sinceDate !== undefined ? { sinceDate: args.sinceDate } : {}),
          ...(args.untilDate !== undefined ? { untilDate: args.untilDate } : {}),
        })

        const mode: SheetSelectionMode =
          args.mode === 'mistakes_only' || args.mode === 'unpracticed' || args.mode === 'all'
            ? args.mode
            : 'weak_first'

        const sheet = generateReviewSheet(store, diagnosis, {
          ...(args.title !== undefined ? { title: args.title } : {}),
          mode,
          ...(args.topicIds !== undefined ? { topicIds: args.topicIds } : {}),
          ...(args.reviewUnitId !== undefined ? { reviewUnitId: args.reviewUnitId } : {}),
          ...(args.sinceDate !== undefined ? { sinceDate: args.sinceDate } : {}),
          ...(args.untilDate !== undefined ? { untilDate: args.untilDate } : {}),
          ...(args.limit !== undefined ? { limit: args.limit } : {}),
          ...(args.includeAnswers !== undefined ? { includeAnswers: args.includeAnswers } : {}),
        })

        let markdownPath: string | undefined
        if (args.outputMarkdown !== undefined && args.outputMarkdown.trim().length > 0) {
          const mdConfined = await resolveConfinedFile(ctx, workspaceRoot, args.outputMarkdown, exec.signal)
          await ctx.checkpoint.withFileWrite(mdConfined.canonical, async () => {
            await writeTextViaFs(ctx, mdConfined.canonical, sheet.markdown, exec)
          })
          markdownPath = mdConfined.display
        }

        let htmlPath: string | undefined
        if (args.outputHtml !== undefined && args.outputHtml.trim().length > 0) {
          const htmlConfined = await resolveConfinedFile(ctx, workspaceRoot, args.outputHtml, exec.signal)
          await ctx.checkpoint.withFileWrite(htmlConfined.canonical, async () => {
            await writeTextViaFs(ctx, htmlConfined.canonical, sheet.html, exec)
          })
          htmlPath = htmlConfined.display
        }

        return {
          title: sheet.title,
          mode: sheet.mode,
          itemCount: sheet.items.length,
          itemIds: sheet.items.map(s => s.item.id),
          ...(markdownPath !== undefined ? { markdownPath } : {}),
          ...(htmlPath !== undefined ? { htmlPath } : {}),
          markdownPreview: sheet.markdown.slice(0, 4000),
        }
      } catch (error) {
        throw toToolError(error)
      }
    },
  }))
}
