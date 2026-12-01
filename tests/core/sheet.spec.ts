import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  applyCurriculumToStore,
  CheckpointError,
  createEmptyStore,
  diagnoseMastery,
  escapeHtml,
  generateReviewSheet,
  recordAttemptsBatch,
  requireValidCurriculum,
  upsertProblemItem,
} from '../../src/core/index.ts'

const MECHANICS = requireValidCurriculum(
  JSON.parse(readFileSync(join(__dirname, '..', '..', 'docs', 'examples', 'mechanics-curriculum.json'), 'utf8')),
)

describe('generateReviewSheet and HTML escaping', () => {
  it('strictly escapes HTML/script payloads in titles, stems, answers, hints, and sources', () => {
    expect(escapeHtml('<script>alert("x")</script> & \'test\'')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;test&#39;',
    )

    const { store: base } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS)
    const { store } = upsertProblemItem(base, {
      id: 'xss-001',
      stem: 'Solve <script>alert(1)</script> when F < 0 & a > 0',
      topicIds: ['mech.vec-decomp'],
      difficulty: 2,
      answer: '<img src=x onerror=alert(2)>',
      solutionHint: 'Check "quoted" & \'single\' <tags>',
      source: '<b>Mock</b>',
    })
    const diag = diagnoseMastery(store)
    const sheet = generateReviewSheet(store, diag, {
      title: 'Sheet <script>evil()</script>',
      topicIds: ['mech.vec-decomp'],
      includeAnswers: true,
    })

    expect(sheet.html).toContain('@page { size: A4; margin: 16mm; }')
    expect(sheet.html).not.toContain('<script>')
    expect(sheet.html).not.toContain('<img src=x')
    expect(sheet.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(sheet.html).toContain('&lt;img src=x onerror=alert(2)&gt;')
    expect(sheet.html).toContain('page-break-before: always')
  })

  it('ranks weak/mistaken items first and filters by mistakes_only, unpracticed, reviewUnitId, and date window', () => {
    const { store: base } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS)
    const { store } = recordAttemptsBatch(base, [
      { itemId: 'mech-002', correct: true, date: '2026-11-20' },
      { itemId: 'mech-002', correct: true, date: '2026-11-21' },
      { itemId: 'mech-006', correct: false, date: '2026-12-01', defectTopicIds: ['mech.vec-decomp'], mistakeCause: 'concept' },
    ])
    const diag = diagnoseMastery(store)

    const weakFirst = generateReviewSheet(store, diag, { mode: 'weak_first', limit: 3 })
    expect(weakFirst.items[0]!.item.id).toBe('mech-006')

    const mistakesOnly = generateReviewSheet(store, diag, { mode: 'mistakes_only' })
    expect(mistakesOnly.items.map(s => s.item.id)).toEqual(['mech-006'])

    const unpracticed = generateReviewSheet(store, diag, { mode: 'unpracticed', limit: 50 })
    expect(unpracticed.items.some(s => s.item.id === 'mech-002')).toBe(false)
    expect(unpracticed.items.some(s => s.item.id === 'mech-006')).toBe(false)

    const byReviewAxis = generateReviewSheet(store, diag, { reviewUnitId: 'rev-collision' })
    expect(byReviewAxis.items.some(s => s.item.id === 'mech-008')).toBe(true)
    expect(byReviewAxis.items.some(s => s.item.id === 'mech-002')).toBe(false)

    const decWindow = generateReviewSheet(store, diag, { sinceDate: '2026-12-01' })
    expect(decWindow.items.map(s => s.item.id)).toEqual(['mech-006'])
  })

  it('omits answer key when includeAnswers is false and rejects unknown reviewUnitId', () => {
    const { store } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS)
    const diag = diagnoseMastery(store)
    const noAns = generateReviewSheet(store, diag, { limit: 2, includeAnswers: false })
    expect(noAns.markdown).not.toContain('参考答案与思路提示')
    expect(noAns.html).not.toContain('class="answers"')

    expect(() => generateReviewSheet(store, diag, { reviewUnitId: 'nonexistent-unit' })).toThrowError(CheckpointError)
  })

  it('renders a clean empty state when no items match the filter', () => {
    const { store } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS)
    const diag = diagnoseMastery(store)
    const emptySheet = generateReviewSheet(store, diag, { mode: 'mistakes_only' })
    expect(emptySheet.items).toHaveLength(0)
    expect(emptySheet.markdown).toContain('暂无匹配题目')
    expect(emptySheet.html).toContain('暂无匹配题目')
  })

  it('honors limit cap and includes all matching items under mode=all', () => {
    const { store } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS)
    const diag = diagnoseMastery(store)
    const capped = generateReviewSheet(store, diag, { mode: 'all', limit: 3 })
    expect(capped.items).toHaveLength(3)
    const full = generateReviewSheet(store, diag, { mode: 'all', limit: 50 })
    expect(full.items).toHaveLength(8)
  })

  it('includes item via its recorded defectTopicIds even when topicId is not in item.topicIds', () => {
    const { store: base } = applyCurriculumToStore(createEmptyStore('2026-12-01'), MECHANICS)
    const { store } = recordAttemptsBatch(base, [
      { itemId: 'mech-006', correct: false, date: '2026-12-01', defectTopicIds: ['mech.vec-decomp'], mistakeCause: 'concept' },
    ])
    const diag = diagnoseMastery(store)
    const sheet = generateReviewSheet(store, diag, { topicIds: ['mech.vec-decomp'], mode: 'mistakes_only' })
    expect(sheet.items.map(s => s.item.id)).toEqual(['mech-006'])
  })
})
