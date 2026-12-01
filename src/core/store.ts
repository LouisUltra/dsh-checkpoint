/**
 * Workspace store model for Checkpoint: curriculum scheme, structured problem
 * items, and atomic batch attempt records separating tested topics from root
 * defect steps and mistake causes.
 *
 * @module @louisultra/dsh-checkpoint/core
 */
import { indexCurriculumTopics, requireValidCurriculum, type CurriculumScheme } from './curriculum.ts'
import { CheckpointError } from './error.ts'

export type MistakeCause = 'concept' | 'method' | 'calculation' | 'reading'

export const MISTAKE_CAUSES: readonly MistakeCause[] = ['concept', 'method', 'calculation', 'reading']

export interface ProblemItem {
  readonly id: string
  readonly stem: string
  readonly topicIds: readonly string[]
  readonly difficulty: 1 | 2 | 3 | 4 | 5
  readonly answer?: string
  readonly solutionHint?: string
  readonly source?: string
  readonly tags?: readonly string[]
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ProblemItemUpsert {
  readonly id?: string
  readonly stem: string
  readonly topicIds: readonly string[]
  readonly difficulty?: number
  readonly answer?: string
  readonly solutionHint?: string
  readonly source?: string
  readonly tags?: readonly string[]
}

export interface AttemptRecord {
  readonly id: string
  readonly itemId: string
  readonly date: string
  readonly correct: boolean
  /** Topics formally tested by the problem item. */
  readonly testedTopicIds: readonly string[]
  /**
   * Distinct root defect topics identified when reviewing a mistake.
   * May point to a prerequisite topic not listed in `testedTopicIds`.
   */
  readonly defectTopicIds: readonly string[]
  readonly mistakeCause?: MistakeCause
  readonly note?: string
}

export interface AttemptInput {
  readonly itemId: string
  readonly correct: boolean
  readonly date?: string
  readonly testedTopicIds?: readonly string[]
  readonly defectTopicIds?: readonly string[]
  readonly mistakeCause?: string
  readonly note?: string
}

export interface CheckpointStore {
  readonly version: 1
  readonly updatedAt: string
  readonly scheme?: CurriculumScheme
  readonly items: readonly ProblemItem[]
  readonly attempts: readonly AttemptRecord[]
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10)
}

export function createEmptyStore(now = todayIsoDate()): CheckpointStore {
  return {
    version: 1,
    updatedAt: now,
    items: [],
    attempts: [],
  }
}

export function parseStore(raw: unknown): CheckpointStore {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new CheckpointError('store document must be a JSON object', 'CHECKPOINT_STORE_INVALID')
  }
  const obj = raw as Record<string, unknown>
  if (obj.version !== 1) {
    throw new CheckpointError(`unsupported store version ${JSON.stringify(obj.version)}`, 'CHECKPOINT_STORE_INVALID')
  }
  const scheme = obj.scheme !== undefined ? requireValidCurriculum(obj.scheme) : undefined
  const items = Array.isArray(obj.items) ? (obj.items as ProblemItem[]) : []
  const attempts = Array.isArray(obj.attempts) ? (obj.attempts as AttemptRecord[]) : []
  const updatedAt = typeof obj.updatedAt === 'string' && obj.updatedAt.length > 0 ? obj.updatedAt : todayIsoDate()
  return {
    version: 1,
    updatedAt,
    ...(scheme !== undefined ? { scheme } : {}),
    items,
    attempts,
  }
}

/** Load a validated curriculum into the store, optionally importing its seed items. */
export function applyCurriculumToStore(
  current: CheckpointStore,
  scheme: CurriculumScheme,
  options: { readonly importSeedItems?: boolean; readonly now?: string } = {},
): { readonly store: CheckpointStore; readonly importedSeedItems: number } {
  const now = options.now ?? todayIsoDate()
  const importSeeds = options.importSeedItems ?? true
  const existingById = new Map<string, ProblemItem>(current.items.map(it => [it.id, it]))
  let importedSeedItems = 0

  if (importSeeds && scheme.items !== undefined) {
    for (const seed of scheme.items) {
      if (!existingById.has(seed.id)) {
        existingById.set(seed.id, {
          id: seed.id,
          stem: seed.stem,
          topicIds: [...seed.topicIds],
          difficulty: seed.difficulty,
          ...(seed.answer !== undefined ? { answer: seed.answer } : {}),
          ...(seed.solutionHint !== undefined ? { solutionHint: seed.solutionHint } : {}),
          ...(seed.source !== undefined ? { source: seed.source } : {}),
          ...(seed.tags !== undefined && seed.tags.length > 0 ? { tags: [...seed.tags] } : {}),
          createdAt: now,
          updatedAt: now,
        })
        importedSeedItems += 1
      }
    }
  }

  const sortedItems = [...existingById.values()].sort((a, b) => a.id.localeCompare(b.id))
  return {
    store: {
      version: 1,
      updatedAt: now,
      scheme,
      items: sortedItems,
      attempts: [...current.attempts],
    },
    importedSeedItems,
  }
}

function nextAutoItemId(existingIds: ReadonlySet<string>): string {
  for (let n = 1; n < 100_000; n += 1) {
    const candidate = `item-${String(n).padStart(3, '0')}`
    if (!existingIds.has(candidate)) return candidate
  }
  return `item-${Date.now()}`
}

/** Add or update a problem item while preserving unique IDs, topic references, and sorted order. */
export function upsertProblemItem(
  store: CheckpointStore,
  input: ProblemItemUpsert,
  now = todayIsoDate(),
): { readonly store: CheckpointStore; readonly item: ProblemItem; readonly action: 'added' | 'updated' } {
  const stem = input.stem.trim()
  if (stem.length === 0) {
    throw new CheckpointError('problem stem must be non-empty', 'CHECKPOINT_ITEM_INVALID')
  }
  const topicIds = [...new Set(input.topicIds.map(t => t.trim()).filter(Boolean))]
  if (topicIds.length === 0) {
    throw new CheckpointError('problem item requires at least one topicId', 'CHECKPOINT_ITEM_INVALID')
  }

  if (store.scheme !== undefined) {
    const knownTopics = indexCurriculumTopics(store.scheme)
    const unknown = topicIds.filter(tid => !knownTopics.has(tid))
    if (unknown.length > 0) {
      throw new CheckpointError(
        `unknown topicId(s) not in loaded curriculum "${store.scheme.id}": ${unknown.join(', ')}`,
        'CHECKPOINT_ITEM_INVALID',
      )
    }
  }

  const rawDifficulty = input.difficulty ?? 3
  if (!Number.isInteger(rawDifficulty) || rawDifficulty < 1 || rawDifficulty > 5) {
    throw new CheckpointError('difficulty must be an integer between 1 and 5', 'CHECKPOINT_ITEM_INVALID')
  }
  const difficulty = rawDifficulty as 1 | 2 | 3 | 4 | 5

  const byId = new Map<string, ProblemItem>(store.items.map(it => [it.id, it]))
  const id = input.id !== undefined && input.id.trim().length > 0
    ? input.id.trim()
    : nextAutoItemId(new Set(byId.keys()))
  const existing = byId.get(id)

  const tags = input.tags !== undefined
    ? [...new Set(input.tags.map(t => t.trim()).filter(Boolean))]
    : existing?.tags !== undefined ? [...existing.tags] : undefined
  const answer = input.answer !== undefined ? input.answer.trim() : existing?.answer
  const solutionHint = input.solutionHint !== undefined ? input.solutionHint.trim() : existing?.solutionHint
  const source = input.source !== undefined ? input.source.trim() : existing?.source

  const item: ProblemItem = {
    id,
    stem,
    topicIds,
    difficulty,
    ...(answer !== undefined && answer.length > 0 ? { answer } : {}),
    ...(solutionHint !== undefined && solutionHint.length > 0 ? { solutionHint } : {}),
    ...(source !== undefined && source.length > 0 ? { source } : {}),
    ...(tags !== undefined && tags.length > 0 ? { tags } : {}),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  }

  byId.set(id, item)
  const sortedItems = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id))
  return {
    store: {
      ...store,
      updatedAt: now,
      items: sortedItems,
    },
    item,
    action: existing === undefined ? 'added' : 'updated',
  }
}

/**
 * Atomically validate and append a batch of learner attempt records.
 * If ANY entry in the batch is invalid, throws without mutating the store.
 */
export function recordAttemptsBatch(
  store: CheckpointStore,
  inputs: readonly AttemptInput[],
  now = todayIsoDate(),
): { readonly store: CheckpointStore; readonly recorded: readonly AttemptRecord[] } {
  if (inputs.length === 0) {
    throw new CheckpointError('attempts batch must contain at least one entry', 'CHECKPOINT_ATTEMPT_INVALID')
  }

  const itemById = new Map<string, ProblemItem>(store.items.map(it => [it.id, it]))
  const knownTopics = store.scheme !== undefined ? indexCurriculumTopics(store.scheme) : undefined
  const existingAttemptCount = store.attempts.length

  const newRecords: AttemptRecord[] = []
  for (let i = 0; i < inputs.length; i += 1) {
    const req = inputs[i]!
    const item = itemById.get(req.itemId)
    if (item === undefined) {
      throw new CheckpointError(
        `attempt[${i}] references unknown itemId "${req.itemId}"`,
        'CHECKPOINT_ATTEMPT_INVALID',
      )
    }

    const date = req.date !== undefined && req.date.trim().length > 0 ? req.date.trim() : now
    if (!ISO_DATE_RE.test(date)) {
      throw new CheckpointError(
        `attempt[${i}] date "${date}" must use YYYY-MM-DD format`,
        'CHECKPOINT_ATTEMPT_INVALID',
      )
    }

    const testedTopicIds = req.testedTopicIds !== undefined && req.testedTopicIds.length > 0
      ? [...new Set(req.testedTopicIds.map(t => t.trim()).filter(Boolean))]
      : [...item.topicIds]

    const defectTopicIds = req.defectTopicIds !== undefined
      ? [...new Set(req.defectTopicIds.map(t => t.trim()).filter(Boolean))]
      : []

    if (knownTopics !== undefined) {
      for (const tid of [...testedTopicIds, ...defectTopicIds]) {
        if (!knownTopics.has(tid)) {
          throw new CheckpointError(
            `attempt[${i}] references unknown topic "${tid}" not in curriculum "${store.scheme!.id}"`,
            'CHECKPOINT_ATTEMPT_INVALID',
          )
        }
      }
    }

    let mistakeCause: MistakeCause | undefined
    if (req.mistakeCause !== undefined && req.mistakeCause.trim().length > 0) {
      const normalized = req.mistakeCause.trim().toLowerCase()
      if (!MISTAKE_CAUSES.includes(normalized as MistakeCause)) {
        throw new CheckpointError(
          `attempt[${i}] invalid mistakeCause "${req.mistakeCause}"; expected one of ${MISTAKE_CAUSES.join(', ')}`,
          'CHECKPOINT_ATTEMPT_INVALID',
        )
      }
      mistakeCause = normalized as MistakeCause
    }

    const note = req.note !== undefined && req.note.trim().length > 0 ? req.note.trim() : undefined

    newRecords.push({
      id: `att-${String(existingAttemptCount + i + 1).padStart(4, '0')}`,
      itemId: item.id,
      date,
      correct: Boolean(req.correct),
      testedTopicIds,
      defectTopicIds,
      ...(mistakeCause !== undefined ? { mistakeCause } : {}),
      ...(note !== undefined ? { note } : {}),
    })
  }

  return {
    store: {
      ...store,
      updatedAt: now,
      attempts: [...store.attempts, ...newRecords],
    },
    recorded: newRecords,
  }
}
