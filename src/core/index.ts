/**
 * Service definition for the Checkpoint capability seam (`ctx.checkpoint`).
 *
 * Owns serialized workspace store writes, default store configuration, and
 * bundled-skill registration into DSH.
 *
 * @module @louisultra/dsh-checkpoint/core
 */
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { CheckpointSkillProvider } from './skills.ts'

export { CheckpointError, isCheckpointError, isErrnoCode, type CheckpointErrorCode } from './error.ts'
export { bundledSkillsDir, bundledExamplesDir, isStrictlyInsideWorkspace, withinWorkspace } from './paths.ts'
export {
  indexCurriculumTopics,
  validateCurriculumScheme,
  requireValidCurriculum,
  type CurriculumTopic,
  type CurriculumSection,
  type CurriculumChapter,
  type ReviewAxisUnit,
  type ReviewAxis,
  type SeedItemInput,
  type CurriculumScheme,
  type ValidationIssue,
  type CurriculumValidationResult,
  type FlatTopicInfo,
} from './curriculum.ts'
export {
  MISTAKE_CAUSES,
  todayIsoDate,
  createEmptyStore,
  parseStore,
  applyCurriculumToStore,
  upsertProblemItem,
  recordAttemptsBatch,
  type MistakeCause,
  type ProblemItem,
  type ProblemItemUpsert,
  type AttemptRecord,
  type AttemptInput,
  type CheckpointStore,
} from './store.ts'
export {
  diagnoseMastery,
  type MasteryStatus,
  type MistakeBreakdown,
  type TopicDiagnosis,
  type ChapterRollup,
  type ReviewUnitRollup,
  type DiagnosisReport,
} from './diagnose.ts'
export {
  escapeHtml,
  generateReviewSheet,
  type SheetSelectionMode,
  type GenerateSheetOptions,
  type SelectedSheetItem,
  type GeneratedSheet,
} from './sheet.ts'
export { CheckpointSkillProvider } from './skills.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    checkpoint: CheckpointRuntime
  }
}

export interface CheckpointRuntimeConfig {
  /** Workspace-relative default path of the JSON mastery store. */
  readonly storePath?: string
}

export class CheckpointRuntime extends Service {
  static inject = ['skills']
  static Config: z<CheckpointRuntimeConfig> = z.object({
    storePath: z.string(),
  })

  readonly config: {
    readonly storePath: string
  }

  private readonly writeLocks = new Map<string, Promise<unknown>>()

  constructor(ctx: Context, config: CheckpointRuntimeConfig = {}) {
    super(ctx, 'checkpoint')
    this.config = {
      storePath: config.storePath ?? 'checkpoint/store.json',
    }
    this.registerBundledSkills(ctx)
  }

  private registerBundledSkills(ctx: Context): void {
    const skills = ctx.get('skills')
    if (skills === undefined) {
      this.ctx.logger?.warn?.('checkpoint: skills service unavailable; bundled skills not registered')
      return
    }
    const dispose = skills.registerProvider(() => new CheckpointSkillProvider())
    this.ctx.effect(() => dispose, 'checkpoint bundled skills')
  }

  /** Serialize concurrent read-modify-write cycles on the same canonical store or sheet file. */
  async withFileWrite<T>(canonicalPath: string, task: () => Promise<T>): Promise<T> {
    const previous = this.writeLocks.get(canonicalPath) ?? Promise.resolve()
    const run = previous.then(task, task)
    const chained = run.then(() => undefined, () => undefined)
    this.writeLocks.set(canonicalPath, chained)
    try {
      return await run
    } finally {
      if (this.writeLocks.get(canonicalPath) === chained) this.writeLocks.delete(canonicalPath)
    }
  }
}

export default CheckpointRuntime
