/**
 * Open curriculum scheme model and structural DAG validator.
 *
 * Decouples curriculum content from plugin code: schools, instructors, or
 * learners can author any JSON scheme describing chapters -> sections ->
 * topics, prerequisite edges, optional dual-axis review mappings (`topic_map`),
 * and optional seed items.
 *
 * @module @louisultra/dsh-checkpoint/core
 */
import { CheckpointError } from './error.ts'

export interface CurriculumTopic {
  readonly id: string
  readonly title: string
  readonly description?: string
  readonly prerequisites: readonly string[]
}

export interface CurriculumSection {
  readonly id: string
  readonly title: string
  readonly topics: readonly CurriculumTopic[]
}

export interface CurriculumChapter {
  readonly id: string
  readonly title: string
  readonly sections: readonly CurriculumSection[]
}

export interface ReviewAxisUnit {
  readonly id: string
  readonly title: string
  readonly description?: string
  readonly topicIds: readonly string[]
}

export interface ReviewAxis {
  readonly title: string
  readonly units: readonly ReviewAxisUnit[]
}

export interface SeedItemInput {
  readonly id: string
  readonly stem: string
  readonly topicIds: readonly string[]
  readonly difficulty: 1 | 2 | 3 | 4 | 5
  readonly answer?: string
  readonly solutionHint?: string
  readonly source?: string
  readonly tags?: readonly string[]
}

export interface CurriculumScheme {
  readonly id: string
  readonly title: string
  readonly subject: string
  readonly version?: string
  readonly description?: string
  readonly chapters: readonly CurriculumChapter[]
  readonly reviewAxis?: ReviewAxis
  readonly items?: readonly SeedItemInput[]
}

export interface ValidationIssue {
  readonly kind:
    | 'schema'
    | 'duplicate-id'
    | 'missing-prerequisite'
    | 'self-prerequisite'
    | 'cycle'
    | 'missing-review-topic'
    | 'missing-item-topic'
  readonly severity: 'error' | 'warn'
  readonly path: string
  readonly message: string
  readonly cycle?: readonly string[]
}

export interface CurriculumValidationResult {
  readonly valid: boolean
  readonly errors: readonly ValidationIssue[]
  readonly warnings: readonly ValidationIssue[]
  readonly stats: {
    readonly chapters: number
    readonly sections: number
    readonly topics: number
    readonly prerequisiteEdges: number
    readonly reviewUnits: number
    readonly seedItems: number
  }
  readonly scheme?: CurriculumScheme
}

export interface FlatTopicInfo {
  readonly topic: CurriculumTopic
  readonly chapterId: string
  readonly chapterTitle: string
  readonly sectionId: string
  readonly sectionTitle: string
}

function asObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function stringList(value: unknown): string[] | undefined {
  if (value === undefined) return []
  if (!Array.isArray(value)) return undefined
  const out: string[] = []
  for (const item of value) {
    const s = nonEmptyString(item)
    if (s === undefined) return undefined
    out.push(s)
  }
  return [...new Set(out)]
}

/** Flatten a validated curriculum into a stable topic lookup map preserving syllabus order. */
export function indexCurriculumTopics(scheme: CurriculumScheme): Map<string, FlatTopicInfo> {
  const map = new Map<string, FlatTopicInfo>()
  for (const chapter of scheme.chapters) {
    for (const section of chapter.sections) {
      for (const topic of section.topics) {
        map.set(topic.id, {
          topic,
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          sectionId: section.id,
          sectionTitle: section.title,
        })
      }
    }
  }
  return map
}

/** Detect directed prerequisite cycles using deterministic 3-color DFS. */
function detectCycles(topics: ReadonlyMap<string, CurriculumTopic>): string[][] {
  const state = new Map<string, 0 | 1 | 2>() // 0 unvisited, 1 visiting, 2 visited
  const stack: string[] = []
  const cycles: string[][] = []
  const seenSig = new Set<string>()

  const dfs = (id: string): void => {
    state.set(id, 1)
    stack.push(id)
    const node = topics.get(id)
    if (node !== undefined) {
      for (const prereq of node.prerequisites) {
        if (!topics.has(prereq)) continue
        const st = state.get(prereq) ?? 0
        if (st === 1) {
          const startIdx = stack.indexOf(prereq)
          if (startIdx >= 0) {
            const loop = [...stack.slice(startIdx), prereq]
            const canonical = [...loop.slice(0, -1)].sort().join('|')
            if (!seenSig.has(canonical)) {
              seenSig.add(canonical)
              cycles.push(loop)
            }
          }
        } else if (st === 0) {
          dfs(prereq)
        }
      }
    }
    stack.pop()
    state.set(id, 2)
  }

  for (const id of topics.keys()) {
    if ((state.get(id) ?? 0) === 0) dfs(id)
  }
  return cycles
}

/**
 * Validate any open curriculum JSON document, checking structural schema,
 * duplicate IDs, dangling prerequisites, self-loops, prerequisite cycles,
 * dual-axis `topic_map` / `reviewAxis` references, and optional seed items.
 */
export function validateCurriculumScheme(raw: unknown): CurriculumValidationResult {
  const errors: ValidationIssue[] = []
  const warnings: ValidationIssue[] = []

  const root = asObject(raw)
  if (root === undefined) {
    return {
      valid: false,
      errors: [{ kind: 'schema', severity: 'error', path: '$', message: 'Curriculum document must be a JSON object.' }],
      warnings: [],
      stats: { chapters: 0, sections: 0, topics: 0, prerequisiteEdges: 0, reviewUnits: 0, seedItems: 0 },
    }
  }

  const id = nonEmptyString(root.id)
  const title = nonEmptyString(root.title)
  const subject = nonEmptyString(root.subject)
  const version = nonEmptyString(root.version)
  const description = nonEmptyString(root.description)

  if (id === undefined) errors.push({ kind: 'schema', severity: 'error', path: '$.id', message: 'Missing non-empty curriculum id.' })
  if (title === undefined) errors.push({ kind: 'schema', severity: 'error', path: '$.title', message: 'Missing non-empty curriculum title.' })
  if (subject === undefined) errors.push({ kind: 'schema', severity: 'error', path: '$.subject', message: 'Missing non-empty curriculum subject.' })

  const rawChapters = Array.isArray(root.chapters) ? root.chapters : undefined
  if (rawChapters === undefined || rawChapters.length === 0) {
    errors.push({ kind: 'schema', severity: 'error', path: '$.chapters', message: 'Curriculum must contain at least one chapter.' })
  }

  const chapterIds = new Set<string>()
  const sectionIds = new Set<string>()
  const topicMap = new Map<string, CurriculumTopic>()
  const chapters: CurriculumChapter[] = []
  let sectionCount = 0
  let prereqEdges = 0

  for (let ci = 0; ci < (rawChapters?.length ?? 0); ci += 1) {
    const chObj = asObject(rawChapters![ci])
    const chPath = `$.chapters[${ci}]`
    if (chObj === undefined) {
      errors.push({ kind: 'schema', severity: 'error', path: chPath, message: 'Chapter entry must be an object.' })
      continue
    }
    const chId = nonEmptyString(chObj.id)
    const chTitle = nonEmptyString(chObj.title)
    if (chId === undefined) {
      errors.push({ kind: 'schema', severity: 'error', path: `${chPath}.id`, message: 'Chapter id is required.' })
      continue
    }
    if (chTitle === undefined) {
      errors.push({ kind: 'schema', severity: 'error', path: `${chPath}.title`, message: `Chapter ${chId} is missing title.` })
      continue
    }
    if (chapterIds.has(chId)) {
      errors.push({ kind: 'duplicate-id', severity: 'error', path: `${chPath}.id`, message: `Duplicate chapter id "${chId}".` })
    } else {
      chapterIds.add(chId)
    }

    const rawSections = Array.isArray(chObj.sections) ? chObj.sections : undefined
    if (rawSections === undefined || rawSections.length === 0) {
      errors.push({ kind: 'schema', severity: 'error', path: `${chPath}.sections`, message: `Chapter "${chId}" must have at least one section.` })
      continue
    }

    const sections: CurriculumSection[] = []
    for (let si = 0; si < rawSections.length; si += 1) {
      const secObj = asObject(rawSections[si])
      const secPath = `${chPath}.sections[${si}]`
      if (secObj === undefined) {
        errors.push({ kind: 'schema', severity: 'error', path: secPath, message: 'Section entry must be an object.' })
        continue
      }
      const secId = nonEmptyString(secObj.id)
      const secTitle = nonEmptyString(secObj.title)
      if (secId === undefined || secTitle === undefined) {
        errors.push({ kind: 'schema', severity: 'error', path: secPath, message: 'Section must have non-empty id and title.' })
        continue
      }
      if (sectionIds.has(secId)) {
        errors.push({ kind: 'duplicate-id', severity: 'error', path: `${secPath}.id`, message: `Duplicate section id "${secId}".` })
      } else {
        sectionIds.add(secId)
      }

      const rawTopics = Array.isArray(secObj.topics) ? secObj.topics : undefined
      if (rawTopics === undefined || rawTopics.length === 0) {
        errors.push({ kind: 'schema', severity: 'error', path: `${secPath}.topics`, message: `Section "${secId}" must contain at least one topic.` })
        continue
      }

      const topics: CurriculumTopic[] = []
      for (let ti = 0; ti < rawTopics.length; ti += 1) {
        const topObj = asObject(rawTopics[ti])
        const topPath = `${secPath}.topics[${ti}]`
        if (topObj === undefined) {
          errors.push({ kind: 'schema', severity: 'error', path: topPath, message: 'Topic entry must be an object.' })
          continue
        }
        const topId = nonEmptyString(topObj.id)
        const topTitle = nonEmptyString(topObj.title)
        const topDesc = nonEmptyString(topObj.description)
        const prereqs = stringList(topObj.prerequisites)
        if (topId === undefined || topTitle === undefined) {
          errors.push({ kind: 'schema', severity: 'error', path: topPath, message: 'Topic must have non-empty id and title.' })
          continue
        }
        if (prereqs === undefined) {
          errors.push({ kind: 'schema', severity: 'error', path: `${topPath}.prerequisites`, message: `Topic "${topId}" prerequisites must be an array of non-empty strings.` })
          continue
        }
        if (topicMap.has(topId)) {
          errors.push({ kind: 'duplicate-id', severity: 'error', path: `${topPath}.id`, message: `Duplicate topic id "${topId}".` })
          continue
        }
        const topic: CurriculumTopic = {
          id: topId,
          title: topTitle,
          ...(topDesc !== undefined ? { description: topDesc } : {}),
          prerequisites: prereqs,
        }
        topicMap.set(topId, topic)
        topics.push(topic)
        prereqEdges += prereqs.length
      }

      sectionCount += 1
      sections.push({ id: secId, title: secTitle, topics })
    }

    chapters.push({ id: chId, title: chTitle, sections })
  }

  // Validate prerequisite references and self-loops.
  for (const [topicId, topic] of topicMap.entries()) {
    for (const prereq of topic.prerequisites) {
      if (prereq === topicId) {
        errors.push({
          kind: 'self-prerequisite',
          severity: 'error',
          path: `topic:${topicId}`,
          message: `Topic "${topicId}" lists itself as a prerequisite.`,
        })
      } else if (!topicMap.has(prereq)) {
        errors.push({
          kind: 'missing-prerequisite',
          severity: 'error',
          path: `topic:${topicId}`,
          message: `Topic "${topicId}" references unknown prerequisite "${prereq}".`,
        })
      }
    }
  }

  // Cycle detection.
  for (const cycle of detectCycles(topicMap)) {
    errors.push({
      kind: 'cycle',
      severity: 'error',
      path: `cycle:${cycle[0] ?? 'unknown'}`,
      message: `Prerequisite cycle detected: ${cycle.join(' -> ')}.`,
      cycle,
    })
  }

  // Optional dual-axis review mapping (`reviewAxis` or alias `topic_map`).
  let reviewAxis: ReviewAxis | undefined
  let reviewUnitCount = 0
  const rawReview = asObject(root.reviewAxis ?? root.topic_map)
  if (rawReview !== undefined) {
    const revTitle = nonEmptyString(rawReview.title) ?? '专题复习轴'
    const rawUnits = Array.isArray(rawReview.units) ? rawReview.units : undefined
    if (rawUnits === undefined || rawUnits.length === 0) {
      errors.push({ kind: 'schema', severity: 'error', path: '$.reviewAxis.units', message: 'reviewAxis must define at least one unit.' })
    } else {
      const unitIds = new Set<string>()
      const units: ReviewAxisUnit[] = []
      for (let ui = 0; ui < rawUnits.length; ui += 1) {
        const uObj = asObject(rawUnits[ui])
        const uPath = `$.reviewAxis.units[${ui}]`
        if (uObj === undefined) {
          errors.push({ kind: 'schema', severity: 'error', path: uPath, message: 'Review unit must be an object.' })
          continue
        }
        const uId = nonEmptyString(uObj.id)
        const uTitle = nonEmptyString(uObj.title)
        const uDesc = nonEmptyString(uObj.description)
        const uTopics = stringList(uObj.topicIds)
        if (uId === undefined || uTitle === undefined || uTopics === undefined || uTopics.length === 0) {
          errors.push({ kind: 'schema', severity: 'error', path: uPath, message: 'Review unit requires id, title, and non-empty topicIds.' })
          continue
        }
        if (unitIds.has(uId)) {
          errors.push({ kind: 'duplicate-id', severity: 'error', path: `${uPath}.id`, message: `Duplicate review unit id "${uId}".` })
          continue
        }
        unitIds.add(uId)
        for (const tid of uTopics) {
          if (!topicMap.has(tid)) {
            errors.push({
              kind: 'missing-review-topic',
              severity: 'error',
              path: `${uPath}.topicIds`,
              message: `Review unit "${uId}" maps unknown topic "${tid}".`,
            })
          }
        }
        units.push({
          id: uId,
          title: uTitle,
          ...(uDesc !== undefined ? { description: uDesc } : {}),
          topicIds: uTopics,
        })
      }
      reviewUnitCount = units.length
      reviewAxis = { title: revTitle, units }
    }
  }

  // Optional seed items bundled in curriculum JSON.
  const seedItems: SeedItemInput[] = []
  if (Array.isArray(root.items)) {
    const seenItemIds = new Set<string>()
    for (let ii = 0; ii < root.items.length; ii += 1) {
      const iObj = asObject(root.items[ii])
      const iPath = `$.items[${ii}]`
      if (iObj === undefined) {
        errors.push({ kind: 'schema', severity: 'error', path: iPath, message: 'Seed item must be an object.' })
        continue
      }
      const itemId = nonEmptyString(iObj.id)
      const stem = nonEmptyString(iObj.stem)
      const topicIds = stringList(iObj.topicIds)
      const rawDiff = typeof iObj.difficulty === 'number' ? iObj.difficulty : 3
      const difficulty = (rawDiff >= 1 && rawDiff <= 5 && Number.isInteger(rawDiff) ? rawDiff : 3) as 1 | 2 | 3 | 4 | 5
      if (itemId === undefined || stem === undefined || topicIds === undefined || topicIds.length === 0) {
        errors.push({ kind: 'schema', severity: 'error', path: iPath, message: 'Seed item requires id, stem, and non-empty topicIds.' })
        continue
      }
      if (seenItemIds.has(itemId)) {
        errors.push({ kind: 'duplicate-id', severity: 'error', path: `${iPath}.id`, message: `Duplicate seed item id "${itemId}".` })
        continue
      }
      seenItemIds.add(itemId)
      for (const tid of topicIds) {
        if (!topicMap.has(tid)) {
          errors.push({
            kind: 'missing-item-topic',
            severity: 'error',
            path: `${iPath}.topicIds`,
            message: `Seed item "${itemId}" references unknown topic "${tid}".`,
          })
        }
      }
      const answer = nonEmptyString(iObj.answer)
      const solutionHint = nonEmptyString(iObj.solutionHint)
      const source = nonEmptyString(iObj.source)
      const tags = stringList(iObj.tags)
      seedItems.push({
        id: itemId,
        stem,
        topicIds,
        difficulty,
        ...(answer !== undefined ? { answer } : {}),
        ...(solutionHint !== undefined ? { solutionHint } : {}),
        ...(source !== undefined ? { source } : {}),
        ...(tags !== undefined && tags.length > 0 ? { tags } : {}),
      })
    }
  }

  // Helpful non-fatal warning when curriculum has many topics with zero prerequisites.
  if (topicMap.size >= 4 && prereqEdges === 0) {
    warnings.push({
      kind: 'schema',
      severity: 'warn',
      path: '$.chapters',
      message: 'Curriculum defines no prerequisite edges; prerequisite weakness propagation will be inactive.',
    })
  }

  const valid = errors.length === 0 && id !== undefined && title !== undefined && subject !== undefined
  const scheme: CurriculumScheme | undefined = valid
    ? {
        id,
        title,
        subject,
        ...(version !== undefined ? { version } : {}),
        ...(description !== undefined ? { description } : {}),
        chapters,
        ...(reviewAxis !== undefined ? { reviewAxis } : {}),
        ...(seedItems.length > 0 ? { items: seedItems } : {}),
      }
    : undefined

  return {
    valid,
    errors,
    warnings,
    stats: {
      chapters: chapters.length,
      sections: sectionCount,
      topics: topicMap.size,
      prerequisiteEdges: prereqEdges,
      reviewUnits: reviewUnitCount,
      seedItems: seedItems.length,
    },
    ...(scheme !== undefined ? { scheme } : {}),
  }
}

export function requireValidCurriculum(raw: unknown): CurriculumScheme {
  const result = validateCurriculumScheme(raw)
  if (!result.valid || result.scheme === undefined) {
    const summary = result.errors.slice(0, 5).map(e => `${e.path}: ${e.message}`).join('; ')
    throw new CheckpointError(`invalid curriculum scheme: ${summary}`, 'CHECKPOINT_CURRICULUM_INVALID')
  }
  return result.scheme
}
