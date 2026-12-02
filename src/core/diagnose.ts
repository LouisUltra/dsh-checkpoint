/**
 * Defect-priority mastery diagnosis and prerequisite weakness propagation.
 *
 * Key invariants:
 *   - Distinguishes "tested topic" (what the problem formally tests) from
 *     "defect topic" (where the learner's reasoning actually broke down).
 *   - Recorded defects take priority: even a non-tested prerequisite topic
 *     that appears in `defectTopicIds` is immediately surfaced as `weak`.
 *   - Propagates weakness across the prerequisite DAG so root weak prerequisites
 *     with high downstream impact rank above downstream symptom topics.
 *   - Produces both primary syllabus rollups (chapters -> sections -> topics)
 *     and optional dual-axis review unit rollups (`reviewAxis`).
 *
 * @module @louisultra/dsh-checkpoint/core
 */
import { indexCurriculumTopics, type CurriculumScheme } from './curriculum.ts'
import type { CheckpointStore, MistakeCause } from './store.ts'

export type MasteryStatus = 'unpracticed' | 'mastered' | 'needs_review' | 'weak'

export interface MistakeBreakdown {
  readonly concept: number
  readonly method: number
  readonly calculation: number
  readonly reading: number
}

export interface TopicDiagnosis {
  readonly topicId: string
  readonly title: string
  readonly chapterId: string
  readonly chapterTitle: string
  readonly sectionId: string
  readonly sectionTitle: string
  readonly prerequisites: readonly string[]
  readonly dependents: readonly string[]
  readonly status: MasteryStatus
  /** 0..100 mastery indicator for UI heatmap bars. */
  readonly masteryScore: number
  readonly testedCount: number
  readonly correctCount: number
  readonly wrongCount: number
  readonly accuracy?: number
  readonly defectCount: number
  readonly unredeemedDefects: number
  readonly mistakeCauses: MistakeBreakdown
  readonly lastDate?: string
  /** Number of transitive downstream topics depending on this topic. */
  readonly downstreamImpactCount: number
  /** Transitive prerequisite topics currently `weak` or `needs_review`. */
  readonly blockingWeakPrereqs: readonly string[]
  /** Ranked remediation priority (higher = remediate first; root weak prereqs surface on top). */
  readonly remediationPriority: number
  readonly reason: string
}

export interface ChapterRollup {
  readonly id: string
  readonly title: string
  readonly totalTopics: number
  readonly mastered: number
  readonly needsReview: number
  readonly weak: number
  readonly unpracticed: number
  readonly masteryPct: number
  readonly sections: readonly {
    readonly id: string
    readonly title: string
    readonly topicIds: readonly string[]
    readonly masteryPct: number
  }[]
}

export interface ReviewUnitRollup {
  readonly id: string
  readonly title: string
  readonly description?: string
  readonly topicIds: readonly string[]
  readonly mastered: number
  readonly needsReview: number
  readonly weak: number
  readonly unpracticed: number
  readonly masteryPct: number
}

export interface DiagnosisReport {
  readonly curriculumId?: string
  readonly curriculumTitle?: string
  readonly subject?: string
  readonly summary: {
    readonly totalTopics: number
    readonly mastered: number
    readonly needsReview: number
    readonly weak: number
    readonly unpracticed: number
    readonly masteryPct: number
    readonly totalItems: number
    readonly totalAttempts: number
    readonly overallAccuracy?: number
    readonly mistakeCauses: MistakeBreakdown
  }
  readonly topics: readonly TopicDiagnosis[]
  readonly rankedRemediation: readonly TopicDiagnosis[]
  readonly chapters: readonly ChapterRollup[]
  readonly reviewAxis?: {
    readonly title: string
    readonly units: readonly ReviewUnitRollup[]
  }
}

interface TopicEvent {
  readonly order: number
  readonly date: string
  readonly kind: 'tested_correct' | 'tested_wrong' | 'defect'
  readonly cause?: MistakeCause
}

const CAUSE_WEIGHT: Record<MistakeCause, number> = {
  concept: 1.5,
  method: 1.25,
  reading: 1.0,
  calculation: 0.85,
}

function buildGraphs(scheme: CurriculumScheme): {
  prereqsOf: Map<string, string[]>
  dependentsOf: Map<string, string[]>
  transitiveDependents: Map<string, Set<string>>
  transitivePrereqs: Map<string, Set<string>>
} {
  const indexed = indexCurriculumTopics(scheme)
  const prereqsOf = new Map<string, string[]>()
  const dependentsOf = new Map<string, string[]>()

  for (const [id, info] of indexed.entries()) {
    prereqsOf.set(id, [...info.topic.prerequisites])
    if (!dependentsOf.has(id)) dependentsOf.set(id, [])
  }
  for (const [id, prereqs] of prereqsOf.entries()) {
    for (const p of prereqs) {
      const list = dependentsOf.get(p)
      if (list !== undefined) list.push(id)
    }
  }

  const walk = (start: string, edges: Map<string, string[]>): Set<string> => {
    const visited = new Set<string>()
    const queue = [...(edges.get(start) ?? [])]
    while (queue.length > 0) {
      const cur = queue.shift()!
      if (cur === start || visited.has(cur)) continue
      visited.add(cur)
      for (const next of edges.get(cur) ?? []) {
        if (!visited.has(next)) queue.push(next)
      }
    }
    return visited
  }

  const transitiveDependents = new Map<string, Set<string>>()
  const transitivePrereqs = new Map<string, Set<string>>()
  for (const id of indexed.keys()) {
    transitiveDependents.set(id, walk(id, dependentsOf))
    transitivePrereqs.set(id, walk(id, prereqsOf))
  }

  return { prereqsOf, dependentsOf, transitiveDependents, transitivePrereqs }
}

/**
 * Compute full per-topic mastery diagnosis, prerequisite weakness propagation,
 * ranked remediation priorities, and dual-axis rollups.
 */
export function diagnoseMastery(
  store: CheckpointStore,
  options: { readonly sinceDate?: string; readonly untilDate?: string } = {},
): DiagnosisReport {
  const attempts = store.attempts.filter((att) => {
    if (options.sinceDate !== undefined && att.date < options.sinceDate) return false
    if (options.untilDate !== undefined && att.date > options.untilDate) return false
    return true
  })

  const overallCauses = { concept: 0, method: 0, calculation: 0, reading: 0 }
  let overallCorrect = 0
  for (const att of attempts) {
    if (att.correct) overallCorrect += 1
    if (!att.correct && att.mistakeCause !== undefined) {
      overallCauses[att.mistakeCause] += 1
    }
  }

  if (store.scheme === undefined) {
    return {
      summary: {
        totalTopics: 0,
        mastered: 0,
        needsReview: 0,
        weak: 0,
        unpracticed: 0,
        masteryPct: 0,
        totalItems: store.items.length,
        totalAttempts: attempts.length,
        ...(attempts.length > 0 ? { overallAccuracy: Number((overallCorrect / attempts.length).toFixed(3)) } : {}),
        mistakeCauses: overallCauses,
      },
      topics: [],
      rankedRemediation: [],
      chapters: [],
    }
  }

  const scheme = store.scheme
  const indexed = indexCurriculumTopics(scheme)
  const { prereqsOf, dependentsOf, transitiveDependents, transitivePrereqs } = buildGraphs(scheme)

  // Collect chronological events per topic.
  const eventsByTopic = new Map<string, TopicEvent[]>()
  for (const id of indexed.keys()) eventsByTopic.set(id, [])

  const sortedAttempts = [...attempts].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  let seq = 0
  for (const att of sortedAttempts) {
    seq += 1
    for (const tid of att.testedTopicIds) {
      const bucket = eventsByTopic.get(tid)
      if (bucket !== undefined) {
        bucket.push({
          order: seq,
          date: att.date,
          kind: att.correct ? 'tested_correct' : 'tested_wrong',
          ...(!att.correct && att.mistakeCause !== undefined ? { cause: att.mistakeCause } : {}),
        })
      }
    }
    for (const tid of att.defectTopicIds) {
      const bucket = eventsByTopic.get(tid)
      if (bucket !== undefined) {
        bucket.push({
          order: seq + 0.1,
          date: att.date,
          kind: 'defect',
          ...(att.mistakeCause !== undefined ? { cause: att.mistakeCause } : {}),
        })
      }
    }
  }

  // First pass: base status per topic (strictly prioritizing recorded defects).
  interface BaseMetrics {
    status: MasteryStatus
    masteryScore: number
    testedCount: number
    correctCount: number
    wrongCount: number
    accuracy?: number
    defectCount: number
    unredeemedDefects: number
    causes: MistakeBreakdown
    causeWeightSum: number
    lastDate?: string
    reason: string
  }

  const baseByTopic = new Map<string, BaseMetrics>()

  for (const [topicId] of indexed.entries()) {
    const events = eventsByTopic.get(topicId) ?? []
    let testedCount = 0
    let correctCount = 0
    let wrongCount = 0
    let defectCount = 0
    const causes = { concept: 0, method: 0, calculation: 0, reading: 0 }
    let causeWeightSum = 0
    let lastDate: string | undefined

    // Count consecutive correct tested attempts AFTER the last defect event.
    let lastDefectIdx = -1
    events.forEach((ev, idx) => {
      if (lastDate === undefined || ev.date > lastDate) lastDate = ev.date
      if (ev.kind === 'tested_correct') {
        testedCount += 1
        correctCount += 1
      } else if (ev.kind === 'tested_wrong') {
        testedCount += 1
        wrongCount += 1
        if (ev.cause !== undefined) {
          causes[ev.cause] += 1
          causeWeightSum += CAUSE_WEIGHT[ev.cause]
        }
      } else if (ev.kind === 'defect') {
        defectCount += 1
        lastDefectIdx = idx
        if (ev.cause !== undefined) {
          causes[ev.cause] += 1
          causeWeightSum += CAUSE_WEIGHT[ev.cause] * 1.35
        } else {
          causeWeightSum += 1.2
        }
      }
    })

    let correctAfterLastDefect = 0
    if (lastDefectIdx >= 0) {
      for (let i = lastDefectIdx + 1; i < events.length; i += 1) {
        if (events[i]!.kind === 'tested_correct') correctAfterLastDefect += 1
      }
    }
    const unredeemedDefects = defectCount > 0 && correctAfterLastDefect < 2 ? defectCount : 0
    const accuracy = testedCount > 0 ? Number((correctCount / testedCount).toFixed(3)) : undefined
    const lastTwoTested = events.filter(e => e.kind === 'tested_correct' || e.kind === 'tested_wrong').slice(-2)
    const lastTwoWrong = lastTwoTested.length === 2 && lastTwoTested.every(e => e.kind === 'tested_wrong')

    let status: MasteryStatus
    let masteryScore: number
    let reason: string

    if (testedCount === 0 && defectCount === 0) {
      status = 'unpracticed'
      masteryScore = 0
      reason = '尚未练习'
    } else if (unredeemedDefects > 0) {
      // Defect priority rule: even a non-tested prerequisite topic with a recorded defect is `weak`.
      // Pure wrong/defect evidence (0 correct answers) must stay at 0% so mistakes never raise mastery.
      status = 'weak'
      if (correctCount === 0) {
        masteryScore = 0
      } else {
        const penalty = Math.min(60, unredeemedDefects * 18 + wrongCount * 8)
        masteryScore = Math.max(0, Math.min(48, Math.round((accuracy ?? 0) * 65 - penalty * 0.45)))
      }
      reason = testedCount === 0
        ? `非直接考察前置点出现 ${defectCount} 次归因薄弱记录`
        : `存在 ${defectCount} 次未消除薄弱步骤归因（正确率 ${Math.round((accuracy ?? 0) * 100)}%）`
    } else if (wrongCount > 0 && ((accuracy ?? 0) < 0.6 || lastTwoWrong)) {
      status = 'weak'
      masteryScore = correctCount === 0 ? 0 : Math.max(0, Math.min(54, Math.round((accuracy ?? 0) * 85)))
      reason = lastTwoWrong
        ? `最近连续两次作答错误（正确率 ${Math.round((accuracy ?? 0) * 100)}%）`
        : `正确率偏低（${correctCount}/${testedCount}，${Math.round((accuracy ?? 0) * 100)}%）`
    } else if ((accuracy ?? 0) < 0.85 || testedCount < 2 || defectCount > 0) {
      status = 'needs_review'
      masteryScore = Math.max(55, Math.min(82, Math.round((accuracy ?? 0.6) * 88)))
      reason = testedCount < 2
        ? `练习样本较少（仅 ${testedCount} 次），建议巩固`
        : `正确率 ${Math.round((accuracy ?? 0) * 100)}%，存在历史失误需巩固`
    } else {
      status = 'mastered'
      masteryScore = Math.max(85, Math.min(100, Math.round((accuracy ?? 1) * 100)))
      reason = `连续稳定掌握（${correctCount}/${testedCount}，${Math.round((accuracy ?? 1) * 100)}%）`
    }

    baseByTopic.set(topicId, {
      status,
      masteryScore,
      testedCount,
      correctCount,
      wrongCount,
      ...(accuracy !== undefined ? { accuracy } : {}),
      defectCount,
      unredeemedDefects,
      causes,
      causeWeightSum,
      ...(lastDate !== undefined ? { lastDate } : {}),
      reason,
    })
  }

  // Second pass: prerequisite weakness propagation & ranked remediation priorities.
  const topics: TopicDiagnosis[] = []
  for (const [topicId, info] of indexed.entries()) {
    const base = baseByTopic.get(topicId)!
    const downstreamSet = transitiveDependents.get(topicId) ?? new Set<string>()
    const upstreamSet = transitivePrereqs.get(topicId) ?? new Set<string>()

    const blockingWeakPrereqs = [...upstreamSet].filter((pid) => {
      const st = baseByTopic.get(pid)?.status
      return st === 'weak' || st === 'needs_review'
    })

    let priority = 0
    if (base.status === 'weak') {
      const rootBonus = blockingWeakPrereqs.length === 0 ? 24 : 0
      const downstreamBoost = downstreamSet.size * 12
      const defectScore = base.unredeemedDefects * 18 + base.wrongCount * 8 + base.causeWeightSum * 4
      priority = Math.round((50 + rootBonus + downstreamBoost + defectScore) * 10) / 10
    } else if (base.status === 'needs_review') {
      const rootBonus = blockingWeakPrereqs.length === 0 ? 10 : 0
      priority = Math.round((20 + rootBonus + downstreamSet.size * 5 + base.wrongCount * 4) * 10) / 10
    } else if (base.status === 'unpracticed' && blockingWeakPrereqs.length === 0) {
      priority = Math.round((4 + downstreamSet.size * 2) * 10) / 10
    }

    const propagatedNote = blockingWeakPrereqs.length > 0 && (base.status === 'weak' || base.status === 'needs_review')
      ? `${base.reason}；受薄弱前置点影响：${blockingWeakPrereqs.join(', ')}`
      : base.status === 'weak' && downstreamSet.size > 0
        ? `${base.reason}（根因前置点，影响 ${downstreamSet.size} 个后续知识点）`
        : base.reason

    topics.push({
      topicId,
      title: info.topic.title,
      chapterId: info.chapterId,
      chapterTitle: info.chapterTitle,
      sectionId: info.sectionId,
      sectionTitle: info.sectionTitle,
      prerequisites: [...(prereqsOf.get(topicId) ?? [])],
      dependents: [...(dependentsOf.get(topicId) ?? [])],
      status: base.status,
      masteryScore: base.masteryScore,
      testedCount: base.testedCount,
      correctCount: base.correctCount,
      wrongCount: base.wrongCount,
      ...(base.accuracy !== undefined ? { accuracy: base.accuracy } : {}),
      defectCount: base.defectCount,
      unredeemedDefects: base.unredeemedDefects,
      mistakeCauses: base.causes,
      ...(base.lastDate !== undefined ? { lastDate: base.lastDate } : {}),
      downstreamImpactCount: downstreamSet.size,
      blockingWeakPrereqs,
      remediationPriority: priority,
      reason: propagatedNote,
    })
  }

  const byId = new Map<string, TopicDiagnosis>(topics.map(t => [t.topicId, t]))

  const rankedRemediation = [...topics]
    .filter(t => t.status === 'weak' || t.status === 'needs_review')
    .sort((a, b) => b.remediationPriority - a.remediationPriority || a.topicId.localeCompare(b.topicId))

  // Primary syllabus chapter/section rollups.
  const chapters: ChapterRollup[] = scheme.chapters.map((ch) => {
    const chTopics = topics.filter(t => t.chapterId === ch.id)
    const mastered = chTopics.filter(t => t.status === 'mastered').length
    const needsReview = chTopics.filter(t => t.status === 'needs_review').length
    const weak = chTopics.filter(t => t.status === 'weak').length
    const unpracticed = chTopics.filter(t => t.status === 'unpracticed').length
    const avgScore = chTopics.length > 0
      ? Math.round(chTopics.reduce((sum, t) => sum + t.masteryScore, 0) / chTopics.length)
      : 0

    const sections = ch.sections.map((sec) => {
      const secTopics = sec.topics.map(t => byId.get(t.id)!).filter(Boolean)
      const secScore = secTopics.length > 0
        ? Math.round(secTopics.reduce((sum, t) => sum + t.masteryScore, 0) / secTopics.length)
        : 0
      return {
        id: sec.id,
        title: sec.title,
        topicIds: sec.topics.map(t => t.id),
        masteryPct: secScore,
      }
    })

    return {
      id: ch.id,
      title: ch.title,
      totalTopics: chTopics.length,
      mastered,
      needsReview,
      weak,
      unpracticed,
      masteryPct: avgScore,
      sections,
    }
  })

  // Optional dual-axis review unit rollups.
  const reviewAxis = scheme.reviewAxis !== undefined
    ? {
        title: scheme.reviewAxis.title,
        units: scheme.reviewAxis.units.map((unit): ReviewUnitRollup => {
          const uTopics = unit.topicIds.map(tid => byId.get(tid)).filter((t): t is TopicDiagnosis => t !== undefined)
          const mastered = uTopics.filter(t => t.status === 'mastered').length
          const needsReview = uTopics.filter(t => t.status === 'needs_review').length
          const weak = uTopics.filter(t => t.status === 'weak').length
          const unpracticed = uTopics.filter(t => t.status === 'unpracticed').length
          const masteryPct = uTopics.length > 0
            ? Math.round(uTopics.reduce((sum, t) => sum + t.masteryScore, 0) / uTopics.length)
            : 0
          return {
            id: unit.id,
            title: unit.title,
            ...(unit.description !== undefined ? { description: unit.description } : {}),
            topicIds: [...unit.topicIds],
            mastered,
            needsReview,
            weak,
            unpracticed,
            masteryPct,
          }
        }),
      }
    : undefined

  const mastered = topics.filter(t => t.status === 'mastered').length
  const needsReview = topics.filter(t => t.status === 'needs_review').length
  const weak = topics.filter(t => t.status === 'weak').length
  const unpracticed = topics.filter(t => t.status === 'unpracticed').length
  const masteryPct = topics.length > 0
    ? Math.round(topics.reduce((sum, t) => sum + t.masteryScore, 0) / topics.length)
    : 0

  return {
    curriculumId: scheme.id,
    curriculumTitle: scheme.title,
    subject: scheme.subject,
    summary: {
      totalTopics: topics.length,
      mastered,
      needsReview,
      weak,
      unpracticed,
      masteryPct,
      totalItems: store.items.length,
      totalAttempts: attempts.length,
      ...(attempts.length > 0 ? { overallAccuracy: Number((overallCorrect / attempts.length).toFixed(3)) } : {}),
      mistakeCauses: overallCauses,
    },
    topics,
    rankedRemediation,
    chapters,
    ...(reviewAxis !== undefined ? { reviewAxis } : {}),
  }
}
