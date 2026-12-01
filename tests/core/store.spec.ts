import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  applyCurriculumToStore,
  CheckpointError,
  createEmptyStore,
  parseStore,
  recordAttemptsBatch,
  requireValidCurriculum,
  upsertProblemItem,
} from '../../src/core/index.ts'

const MECHANICS = requireValidCurriculum(
  JSON.parse(readFileSync(join(__dirname, '..', '..', 'docs', 'examples', 'mechanics-curriculum.json'), 'utf8')),
)

describe('CheckpointStore operations', () => {
  it('loads curriculum seed items idempotently without duplicating existing items', () => {
    const empty = createEmptyStore('2026-12-01')
    const first = applyCurriculumToStore(empty, MECHANICS, { now: '2026-12-01' })
    expect(first.importedSeedItems).toBe(8)
    expect(first.store.items).toHaveLength(8)

    const second = applyCurriculumToStore(first.store, MECHANICS, { now: '2026-12-02' })
    expect(second.importedSeedItems).toBe(0)
    expect(second.store.items).toHaveLength(8)
  })

  it('upserts new items with auto-assigned id and updates existing items preserving createdAt', () => {
    const { store: base } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS, { now: '2026-12-01' })
    const added = upsertProblemItem(base, {
      stem: '新合成力学问题：求斜面静止时的静摩擦力。',
      topicIds: ['mech.friction'],
      difficulty: 2,
      answer: 'mg sin(theta)',
    }, '2026-12-01')
    expect(added.action).toBe('added')
    expect(added.item.id).toBe('item-001')
    expect(added.item.createdAt).toBe('2026-12-01')

    const updated = upsertProblemItem(added.store, {
      id: 'item-001',
      stem: '更新后的题干：求倾角 30 度斜面上静止物块的静摩擦力。',
      topicIds: ['mech.friction', 'mech.free-body'],
      difficulty: 3,
    }, '2026-12-02')
    expect(updated.action).toBe('updated')
    expect(updated.item.createdAt).toBe('2026-12-01')
    expect(updated.item.updatedAt).toBe('2026-12-02')
    expect(updated.item.answer).toBe('mg sin(theta)')
  })

  it('rejects items with empty stem, unknown topicId, or out-of-range difficulty', () => {
    const { store } = applyCurriculumToStore(createEmptyStore(), MECHANICS)
    expect(() => upsertProblemItem(store, { stem: '  ', topicIds: ['mech.friction'] })).toThrowError(CheckpointError)
    expect(() => upsertProblemItem(store, { stem: 'Q', topicIds: ['unknown.topic'] })).toThrowError(CheckpointError)
    expect(() => upsertProblemItem(store, { stem: 'Q', topicIds: ['mech.friction'], difficulty: 6 })).toThrowError(CheckpointError)
  })

  it('batch-records attempts with distinct testedTopicIds vs defectTopicIds and mistakeCause', () => {
    const { store } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS, { now: '2026-12-01' })
    const res = recordAttemptsBatch(store, [
      {
        itemId: 'mech-006',
        correct: false,
        date: '2026-12-01',
        defectTopicIds: ['mech.vec-decomp'],
        mistakeCause: 'concept',
        note: '重力沿斜面分解把 sin 和 cos 写反',
      },
      {
        itemId: 'mech-002',
        correct: true,
        date: '2026-12-02',
      },
    ], '2026-12-02')
    expect(res.recorded).toHaveLength(2)
    expect(res.recorded[0]!.testedTopicIds).toEqual(['mech.free-body', 'mech.newton-second'])
    expect(res.recorded[0]!.defectTopicIds).toEqual(['mech.vec-decomp'])
    expect(res.recorded[0]!.mistakeCause).toBe('concept')
    expect(res.store.attempts).toHaveLength(2)
  })

  it('atomically rejects the entire batch if any attempt is invalid', () => {
    const { store } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS, { now: '2026-12-01' })
    expect(() => recordAttemptsBatch(store, [
      { itemId: 'mech-001', correct: true },
      { itemId: 'no-such-item', correct: false },
    ])).toThrowError(CheckpointError)
    expect(() => recordAttemptsBatch(store, [
      { itemId: 'mech-001', correct: false, mistakeCause: 'typo' },
    ])).toThrowError(CheckpointError)
    expect(() => recordAttemptsBatch(store, [
      { itemId: 'mech-001', correct: false, date: '12/01/2026' },
    ])).toThrowError(CheckpointError)
    expect(() => recordAttemptsBatch(store, [
      { itemId: 'mech-001', correct: false, defectTopicIds: ['ghost.topic'] },
    ])).toThrowError(CheckpointError)
    expect(store.attempts).toHaveLength(0)
  })

  it('rejects unsupported store version in parseStore', () => {
    expect(() => parseStore({ version: 99, items: [], attempts: [] })).toThrowError(CheckpointError)
    expect(() => parseStore('bad')).toThrowError(CheckpointError)
  })

  it('deduplicates topicIds and tags on item upsert', () => {
    const { store } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS)
    const res = upsertProblemItem(store, {
      stem: '去重测试题干',
      topicIds: ['mech.vec-decomp', 'mech.vec-decomp'],
      tags: ['斜面', '斜面', '基础'],
    })
    expect(res.item.topicIds).toEqual(['mech.vec-decomp'])
    expect(res.item.tags).toEqual(['斜面', '基础'])
  })

  it('honors explicit testedTopicIds override on attempt records', () => {
    const { store } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS)
    const res = recordAttemptsBatch(store, [{
      itemId: 'mech-006',
      correct: false,
      testedTopicIds: ['mech.newton-second'],
      defectTopicIds: ['mech.free-body'],
      mistakeCause: 'reading',
    }])
    expect(res.recorded[0]!.testedTopicIds).toEqual(['mech.newton-second'])
    expect(res.recorded[0]!.defectTopicIds).toEqual(['mech.free-body'])
  })
})
