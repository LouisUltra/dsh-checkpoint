import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CheckpointError, requireValidCurriculum, validateCurriculumScheme } from '../../src/core/index.ts'

const MECHANICS = JSON.parse(readFileSync(join(__dirname, '..', '..', 'docs', 'examples', 'mechanics-curriculum.json'), 'utf8'))
const CALCULUS = JSON.parse(readFileSync(join(__dirname, '..', '..', 'docs', 'examples', 'calculus-curriculum.json'), 'utf8'))

describe('validateCurriculumScheme', () => {
  it('validates both bundled synthetic open curriculum examples cleanly', () => {
    const r1 = validateCurriculumScheme(MECHANICS)
    expect(r1.valid).toBe(true)
    expect(r1.errors).toEqual([])
    expect(r1.stats).toMatchObject({ chapters: 3, topics: 10, reviewUnits: 3, seedItems: 8 })

    const r2 = validateCurriculumScheme(CALCULUS)
    expect(r2.valid).toBe(true)
    expect(r2.errors).toEqual([])
    expect(r2.stats).toMatchObject({ chapters: 3, topics: 8, reviewUnits: 3, seedItems: 6 })
  })

  it('detects 2-node and 3-node prerequisite dependency cycles', () => {
    const cyclic = {
      id: 'cyc-1',
      title: 'Cyclic Course',
      subject: 'Math',
      chapters: [{
        id: 'c1',
        title: 'Ch1',
        sections: [{
          id: 's1',
          title: 'S1',
          topics: [
            { id: 't1', title: 'T1', prerequisites: ['t3'] },
            { id: 't2', title: 'T2', prerequisites: ['t1'] },
            { id: 't3', title: 'T3', prerequisites: ['t2'] },
          ],
        }],
      }],
    }
    const res = validateCurriculumScheme(cyclic)
    expect(res.valid).toBe(false)
    const cycleErr = res.errors.find(e => e.kind === 'cycle')
    expect(cycleErr).toBeDefined()
    expect(cycleErr?.cycle?.length).toBeGreaterThanOrEqual(4)
  })

  it('detects self-prerequisites and missing prerequisite targets', () => {
    const bad = {
      id: 'bad-prereq',
      title: 'Bad Prereq',
      subject: 'Physics',
      chapters: [{
        id: 'c1',
        title: 'Ch1',
        sections: [{
          id: 's1',
          title: 'S1',
          topics: [
            { id: 't1', title: 'T1', prerequisites: ['t1'] },
            { id: 't2', title: 'T2', prerequisites: ['ghost.topic'] },
          ],
        }],
      }],
    }
    const res = validateCurriculumScheme(bad)
    expect(res.valid).toBe(false)
    expect(res.errors.some(e => e.kind === 'self-prerequisite')).toBe(true)
    expect(res.errors.some(e => e.kind === 'missing-prerequisite')).toBe(true)
  })

  it('detects duplicate chapter, section, topic, review unit, and item IDs', () => {
    const dup = {
      id: 'dup-test',
      title: 'Dup',
      subject: 'CS',
      chapters: [
        {
          id: 'c1',
          title: 'Ch1',
          sections: [
            { id: 's1', title: 'S1', topics: [{ id: 't1', title: 'A', prerequisites: [] }, { id: 't1', title: 'B', prerequisites: [] }] },
            { id: 's1', title: 'S1 dup', topics: [{ id: 't2', title: 'C', prerequisites: [] }] },
          ],
        },
        { id: 'c1', title: 'Ch1 dup', sections: [{ id: 's2', title: 'S2', topics: [{ id: 't3', title: 'D', prerequisites: [] }] }] },
      ],
      reviewAxis: {
        title: 'Rev',
        units: [
          { id: 'u1', title: 'U1', topicIds: ['t1'] },
          { id: 'u1', title: 'U1 dup', topicIds: ['t2'] },
        ],
      },
      items: [
        { id: 'i1', stem: 'Q1', topicIds: ['t1'], difficulty: 1 },
        { id: 'i1', stem: 'Q2', topicIds: ['t2'], difficulty: 2 },
      ],
    }
    const res = validateCurriculumScheme(dup)
    expect(res.valid).toBe(false)
    expect(res.errors.filter(e => e.kind === 'duplicate-id').length).toBeGreaterThanOrEqual(5)
  })

  it('validates topic_map alias and flags unknown topic references in review units or seed items', () => {
    const mapped = {
      id: 'alias-1',
      title: 'Alias Test',
      subject: 'Math',
      chapters: [{
        id: 'c1',
        title: 'C1',
        sections: [{ id: 's1', title: 'S1', topics: [{ id: 't1', title: 'T1', prerequisites: [] }] }],
      }],
      topic_map: {
        title: 'Custom Review Axis',
        units: [{ id: 'u1', title: 'Unit 1', topicIds: ['t1', 'missing.t'] }],
      },
      items: [{ id: 'q1', stem: 'Solve x', topicIds: ['missing.q'], difficulty: 2 }],
    }
    const res = validateCurriculumScheme(mapped)
    expect(res.valid).toBe(false)
    expect(res.errors.some(e => e.kind === 'missing-review-topic')).toBe(true)
    expect(res.errors.some(e => e.kind === 'missing-item-topic')).toBe(true)
  })

  it('emits a non-fatal warning when a 4+ topic syllabus defines zero prerequisites', () => {
    const flat = {
      id: 'flat-1',
      title: 'Flat Syllabus',
      subject: 'History',
      chapters: [{
        id: 'c1',
        title: 'C1',
        sections: [{
          id: 's1',
          title: 'S1',
          topics: [
            { id: 't1', title: 'T1', prerequisites: [] },
            { id: 't2', title: 'T2', prerequisites: [] },
            { id: 't3', title: 'T3', prerequisites: [] },
            { id: 't4', title: 'T4', prerequisites: [] },
          ],
        }],
      }],
    }
    const res = validateCurriculumScheme(flat)
    expect(res.valid).toBe(true)
    expect(res.warnings.length).toBe(1)
  })

  it('requireValidCurriculum throws CheckpointError on invalid root input', () => {
    expect(() => requireValidCurriculum(null)).toThrowError(CheckpointError)
    expect(() => requireValidCurriculum([])).toThrowError(CheckpointError)
  })

  it('rejects empty chapters, empty sections, empty topics, and non-string prerequisites', () => {
    expect(validateCurriculumScheme({ id: 'a', title: 'A', subject: 'S', chapters: [] }).valid).toBe(false)
    expect(validateCurriculumScheme({
      id: 'a', title: 'A', subject: 'S',
      chapters: [{ id: 'c1', title: 'C1', sections: [] }],
    }).valid).toBe(false)
    expect(validateCurriculumScheme({
      id: 'a', title: 'A', subject: 'S',
      chapters: [{ id: 'c1', title: 'C1', sections: [{ id: 's1', title: 'S1', topics: [] }] }],
    }).valid).toBe(false)
    expect(validateCurriculumScheme({
      id: 'a', title: 'A', subject: 'S',
      chapters: [{ id: 'c1', title: 'C1', sections: [{ id: 's1', title: 'S1', topics: [{ id: 't1', title: 'T1', prerequisites: [123] }] }] }],
    }).valid).toBe(false)
  })

  it('detects 2-node direct mutual prerequisite cycles cleanly', () => {
    const res = validateCurriculumScheme({
      id: 'two-cyc', title: 'Two Cycle', subject: 'Math',
      chapters: [{
        id: 'c1', title: 'C1',
        sections: [{
          id: 's1', title: 'S1',
          topics: [
            { id: 'x', title: 'X', prerequisites: ['y'] },
            { id: 'y', title: 'Y', prerequisites: ['x'] },
          ],
        }],
      }],
    })
    expect(res.valid).toBe(false)
    expect(res.errors.some(e => e.kind === 'cycle')).toBe(true)
  })

  it('preserves syllabus chapter and section ordering in validated scheme', () => {
    const scheme = requireValidCurriculum(CALCULUS)
    expect(scheme.chapters.map(c => c.id)).toEqual(['ch-limits', 'ch-derivatives', 'ch-integrals'])
    expect(scheme.chapters[2]!.sections.map(s => s.id)).toEqual(['sec-int-tech', 'sec-int-app'])
  })
})
