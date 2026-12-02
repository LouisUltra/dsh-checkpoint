import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  applyCurriculumToStore,
  createEmptyStore,
  diagnoseMastery,
  recordAttemptsBatch,
  requireValidCurriculum,
} from '../../src/core/index.ts'

const MECHANICS = requireValidCurriculum(
  JSON.parse(readFileSync(join(__dirname, '..', '..', 'docs', 'examples', 'mechanics-curriculum.json'), 'utf8')),
)

describe('diagnoseMastery (defect-priority & prerequisite propagation)', () => {
  it('flags a non-tested prerequisite topic as weak when recorded in defectTopicIds', () => {
    const { store: base } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS, { now: '2026-12-01' })
    // Learner fails Newton's second law item (mech-006), whose root defect is prerequisite `mech.vec-decomp`.
    // Note: `mech.vec-decomp` has ZERO direct tested attempts!
    const { store } = recordAttemptsBatch(base, [
      {
        itemId: 'mech-006',
        correct: false,
        date: '2026-12-01',
        defectTopicIds: ['mech.vec-decomp'],
        mistakeCause: 'concept',
      },
    ], '2026-12-01')

    const report = diagnoseMastery(store)
    const vec = report.topics.find(t => t.topicId === 'mech.vec-decomp')!
    const newton = report.topics.find(t => t.topicId === 'mech.newton-second')!

    expect(vec.testedCount).toBe(0)
    expect(vec.defectCount).toBe(1)
    expect(vec.status).toBe('weak')
    // P0 invariant: pure wrong/defect evidence NEVER raises mastery above 0%!
    expect(vec.masteryScore).toBe(0)
    expect(newton.status).toBe('weak')
    expect(newton.masteryScore).toBe(0)
    expect(vec.downstreamImpactCount).toBe(9)

    // Root prerequisite `mech.vec-decomp` MUST outrank downstream `mech.newton-second`!
    expect(report.rankedRemediation[0]!.topicId).toBe('mech.vec-decomp')
    expect(vec.remediationPriority).toBeGreaterThan(newton.remediationPriority)
    expect(newton.blockingWeakPrereqs).toContain('mech.vec-decomp')
  })

  it('redeems a recorded defect only after two consecutive correct tested attempts', () => {
    const { store: base } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS, { now: '2026-12-01' })
    const s1 = recordAttemptsBatch(base, [
      { itemId: 'mech-006', correct: false, date: '2026-12-01', defectTopicIds: ['mech.vec-decomp'], mistakeCause: 'concept' },
      { itemId: 'mech-001', correct: true, date: '2026-12-02' },
    ]).store
    // 1 correct attempt after defect is NOT enough yet.
    expect(diagnoseMastery(s1).topics.find(t => t.topicId === 'mech.vec-decomp')!.status).toBe('weak')

    const s2 = recordAttemptsBatch(s1, [
      { itemId: 'mech-001', correct: true, date: '2026-12-03' },
    ]).store
    // 2 consecutive correct attempts after defect clear `unredeemedDefects` -> moves to `needs_review`.
    const vec2 = diagnoseMastery(s2).topics.find(t => t.topicId === 'mech.vec-decomp')!
    expect(vec2.unredeemedDefects).toBe(0)
    expect(vec2.status).toBe('needs_review')
  })

  it('classifies stable high-accuracy topics as mastered and 2 consecutive wrong as weak', () => {
    const { store: base } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS, { now: '2026-12-01' })
    const s = recordAttemptsBatch(base, [
      { itemId: 'mech-002', correct: true, date: '2026-12-01' },
      { itemId: 'mech-002', correct: true, date: '2026-12-02' },
      { itemId: 'mech-007', correct: true, date: '2026-12-01' },
      { itemId: 'mech-007', correct: true, date: '2026-12-01' },
      { itemId: 'mech-007', correct: true, date: '2026-12-01' },
      { itemId: 'mech-007', correct: false, date: '2026-12-02', mistakeCause: 'calculation' },
      { itemId: 'mech-007', correct: false, date: '2026-12-03', mistakeCause: 'calculation' },
    ]).store

    const report = diagnoseMastery(s)
    expect(report.topics.find(t => t.topicId === 'mech.uniform-accel')!.status).toBe('mastered')
    expect(report.topics.find(t => t.topicId === 'mech.work-kinetic')!.status).toBe('weak')
    expect(report.summary.mistakeCauses.calculation).toBe(2)
  })

  it('computes dual-axis reviewAxis unit rollups and respects date windows', () => {
    const { store: base } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS, { now: '2026-12-01' })
    const s = recordAttemptsBatch(base, [
      { itemId: 'mech-001', correct: true, date: '2026-11-10' },
      { itemId: 'mech-001', correct: true, date: '2026-11-11' },
      { itemId: 'mech-005', correct: false, date: '2026-12-01', defectTopicIds: ['mech.friction'], mistakeCause: 'method' },
    ]).store

    const full = diagnoseMastery(s)
    expect(full.reviewAxis?.units).toHaveLength(3)
    const unit1 = full.reviewAxis!.units.find(u => u.id === 'rev-force-motion')!
    expect(unit1.mastered).toBe(1)
    expect(unit1.weak).toBe(2) // mech.friction (defect) + mech.newton-second (0% accuracy)

    const decOnly = diagnoseMastery(s, { sinceDate: '2026-12-01' })
    expect(decOnly.summary.totalAttempts).toBe(1)
    expect(decOnly.topics.find(t => t.topicId === 'mech.vec-decomp')!.status).toBe('unpracticed')
  })

  it('handles an empty store with no curriculum cleanly', () => {
    const report = diagnoseMastery(createEmptyStore())
    expect(report.summary.totalTopics).toBe(0)
    expect(report.chapters).toEqual([])
    expect(report.rankedRemediation).toEqual([])
  })

  it('propagates blocking weak prerequisites across multi-hop chains', () => {
    const { store: base } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS)
    const { store } = recordAttemptsBatch(base, [
      { itemId: 'mech-008', correct: false, date: '2026-12-01', defectTopicIds: ['mech.vec-decomp'], mistakeCause: 'concept' },
    ])
    const report = diagnoseMastery(store)
    const collision = report.topics.find(t => t.topicId === 'mech.momentum-collision')!
    expect(collision.blockingWeakPrereqs).toContain('mech.vec-decomp')
    expect(collision.reason).toContain('受薄弱前置点影响')
  })

  it('weights concept mistakes higher than calculation mistakes on equal-impact topics', () => {
    const { store: base } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS)
    // Both mech.projectile and mech.momentum-collision are leaf topics (0 downstream dependents).
    const { store } = recordAttemptsBatch(base, [
      { itemId: 'mech-003', correct: false, date: '2026-12-01', defectTopicIds: ['mech.projectile'], mistakeCause: 'concept' },
      { itemId: 'mech-008', correct: false, date: '2026-12-01', defectTopicIds: ['mech.momentum-collision'], mistakeCause: 'calculation' },
    ])
    const report = diagnoseMastery(store)
    const proj = report.topics.find(t => t.topicId === 'mech.projectile')!
    const coll = report.topics.find(t => t.topicId === 'mech.momentum-collision')!
    expect(proj.remediationPriority).toBeGreaterThan(coll.remediationPriority)
  })

  it('keeps single-attempt correct topics in needs_review until at least 2 attempts confirm mastery', () => {
    const { store: base } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS)
    const s1 = recordAttemptsBatch(base, [{ itemId: 'mech-002', correct: true, date: '2026-12-01' }]).store
    expect(diagnoseMastery(s1).topics.find(t => t.topicId === 'mech.uniform-accel')!.status).toBe('needs_review')
  })

  it('respects untilDate upper bound filter accurately', () => {
    const { store: base } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS)
    const s = recordAttemptsBatch(base, [
      { itemId: 'mech-002', correct: true, date: '2026-11-01' },
      { itemId: 'mech-002', correct: true, date: '2026-11-02' },
      { itemId: 'mech-002', correct: false, date: '2026-12-02', mistakeCause: 'reading' },
      { itemId: 'mech-002', correct: false, date: '2026-12-02', mistakeCause: 'reading' },
    ]).store
    expect(diagnoseMastery(s, { untilDate: '2026-11-30' }).topics.find(t => t.topicId === 'mech.uniform-accel')!.status).toBe('mastered')
    expect(diagnoseMastery(s).topics.find(t => t.topicId === 'mech.uniform-accel')!.status).toBe('weak')
  })
})
