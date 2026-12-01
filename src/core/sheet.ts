/**
 * Targeted review / redo sheet generator producing both printable Markdown
 * and zero-dependency A4 print-ready HTML with strict HTML escaping.
 *
 * @module @louisultra/dsh-checkpoint/core
 */
import type { DiagnosisReport, TopicDiagnosis } from './diagnose.ts'
import { CheckpointError } from './error.ts'
import type { AttemptRecord, CheckpointStore, ProblemItem } from './store.ts'

export type SheetSelectionMode = 'weak_first' | 'mistakes_only' | 'unpracticed' | 'all'

export interface GenerateSheetOptions {
  readonly title?: string
  readonly mode?: SheetSelectionMode
  readonly topicIds?: readonly string[]
  readonly reviewUnitId?: string
  readonly sinceDate?: string
  readonly untilDate?: string
  readonly limit?: number
  readonly includeAnswers?: boolean
  readonly generatedAt?: string
}

export interface SelectedSheetItem {
  readonly item: ProblemItem
  readonly priorityScore: number
  readonly reason: string
  readonly wrongCount: number
  readonly lastAttemptDate?: string
  readonly defectTopics: readonly string[]
}

export interface GeneratedSheet {
  readonly title: string
  readonly mode: SheetSelectionMode
  readonly generatedAt: string
  readonly targetTopicIds: readonly string[]
  readonly items: readonly SelectedSheetItem[]
  readonly markdown: string
  readonly html: string
}

/** Escape every HTML special character so untrusted problem stems/notes can never inject markup or scripts. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function difficultyStars(level: number): string {
  const clamped = Math.max(1, Math.min(5, Math.round(level)))
  return '★'.repeat(clamped) + '☆'.repeat(5 - clamped)
}

export function generateReviewSheet(
  store: CheckpointStore,
  diagnosis: DiagnosisReport,
  options: GenerateSheetOptions = {},
): GeneratedSheet {
  const mode: SheetSelectionMode = options.mode ?? 'weak_first'
  const limit = Math.max(1, Math.min(options.limit ?? 10, 50))
  const includeAnswers = options.includeAnswers ?? true
  const generatedAt = options.generatedAt ?? new Date().toISOString().slice(0, 10)

  // Resolve target topic filter from explicit topicIds and/or reviewUnitId.
  const filterTopics = new Set<string>()
  for (const tid of options.topicIds ?? []) {
    if (tid.trim().length > 0) filterTopics.add(tid.trim())
  }
  if (options.reviewUnitId !== undefined && options.reviewUnitId.trim().length > 0) {
    const unit = store.scheme?.reviewAxis?.units.find(u => u.id === options.reviewUnitId!.trim())
    if (unit === undefined) {
      throw new CheckpointError(
        `reviewUnitId "${options.reviewUnitId}" not found in loaded curriculum reviewAxis`,
        'CHECKPOINT_SHEET_INVALID',
      )
    }
    for (const tid of unit.topicIds) filterTopics.add(tid)
  }

  const diagByTopic = new Map<string, TopicDiagnosis>(diagnosis.topics.map(t => [t.topicId, t]))

  const attemptsInWindow = store.attempts.filter((att) => {
    if (options.sinceDate !== undefined && att.date < options.sinceDate) return false
    if (options.untilDate !== undefined && att.date > options.untilDate) return false
    return true
  })

  const attemptsByItem = new Map<string, AttemptRecord[]>()
  for (const att of attemptsInWindow) {
    const arr = attemptsByItem.get(att.itemId) ?? []
    arr.push(att)
    attemptsByItem.set(att.itemId, arr)
  }

  const scored: SelectedSheetItem[] = []

  for (const item of store.items) {
    const itemAttempts = attemptsByItem.get(item.id) ?? []
    const wrongAttempts = itemAttempts.filter(a => !a.correct)
    const defectTopics = [...new Set(itemAttempts.flatMap(a => a.defectTopicIds))]
    const relatedTopics = [...new Set([...item.topicIds, ...defectTopics])]

    if (filterTopics.size > 0 && !relatedTopics.some(tid => filterTopics.has(tid))) {
      continue
    }

    if ((options.sinceDate !== undefined || options.untilDate !== undefined) && itemAttempts.length === 0) {
      continue
    }

    if (mode === 'mistakes_only' && wrongAttempts.length === 0) continue
    if (mode === 'unpracticed' && itemAttempts.length > 0) continue

    const topicPriorities = relatedTopics.map(tid => diagByTopic.get(tid)?.remediationPriority ?? 0)
    const maxTopicPriority = topicPriorities.length > 0 ? Math.max(...topicPriorities) : 0
    const weaknessBonus = wrongAttempts.length * 16 + defectTopics.length * 12
    const unpracticedBonus = mode === 'unpracticed' ? 20 : itemAttempts.length === 0 ? 6 : 0
    const priorityScore = Number((maxTopicPriority + weaknessBonus + unpracticedBonus).toFixed(1))

    const weakestTopic = relatedTopics
      .map(tid => diagByTopic.get(tid))
      .filter((d): d is TopicDiagnosis => d !== undefined)
      .sort((a, b) => b.remediationPriority - a.remediationPriority)[0]

    const reason = wrongAttempts.length > 0
      ? `历史错题 ${wrongAttempts.length} 次${defectTopics.length > 0 ? `（涉及薄弱点 ${defectTopics.join(', ')}）` : ''}`
      : weakestTopic !== undefined && (weakestTopic.status === 'weak' || weakestTopic.status === 'needs_review')
        ? `针对${weakestTopic.status === 'weak' ? '薄弱' : '待巩固'}知识点「${weakestTopic.title}」`
        : '巩固练习'

    const lastDate = itemAttempts.length > 0
      ? [...itemAttempts].sort((a, b) => b.date.localeCompare(a.date))[0]?.date
      : undefined

    scored.push({
      item,
      priorityScore,
      reason,
      wrongCount: wrongAttempts.length,
      ...(lastDate !== undefined ? { lastAttemptDate: lastDate } : {}),
      defectTopics,
    })
  }

  scored.sort((a, b) => b.priorityScore - a.priorityScore || a.item.id.localeCompare(b.item.id))
  const selected = scored.slice(0, limit)

  const sheetTitle = options.title !== undefined && options.title.trim().length > 0
    ? options.title.trim()
    : `${diagnosis.curriculumTitle ?? 'Checkpoint'} 针对性复习卷`

  const topicLabels = [...new Set(selected.flatMap(s => s.item.topicIds))].map((tid) => {
    const info = diagByTopic.get(tid)
    return info !== undefined ? `${info.title} (${tid})` : tid
  })

  // Render printable Markdown
  const mdLines: string[] = [
    `# ${sheetTitle}`,
    '',
    `- 生成日期：${generatedAt}`,
    `- 选题策略：${mode}`,
    `- 题目数量：${selected.length}`,
    `- 覆盖知识点：${topicLabels.join('、') || '无'}`,
    '',
    '## 练习题',
    '',
  ]

  if (selected.length === 0) {
    mdLines.push('当前筛选条件下暂无匹配题目。', '')
  } else {
    selected.forEach((entry, idx) => {
      const tags = entry.item.topicIds.map(tid => diagByTopic.get(tid)?.title ?? tid).join(' / ')
      mdLines.push(`### ${idx + 1}. [${entry.item.id}] 难度 ${entry.item.difficulty}/5（${tags}）`)
      mdLines.push('')
      mdLines.push(`> 选入理由：${entry.reason}`)
      mdLines.push('')
      mdLines.push(entry.item.stem)
      mdLines.push('')
      mdLines.push('作答区：')
      mdLines.push('')
      mdLines.push('---')
      mdLines.push('')
    })
  }

  if (includeAnswers && selected.length > 0) {
    mdLines.push('## 参考答案与思路提示', '')
    selected.forEach((entry, idx) => {
      const ans = entry.item.answer ?? '（未录入参考答案）'
      const hint = entry.item.solutionHint ? ` | 思路：${entry.item.solutionHint}` : ''
      mdLines.push(`${idx + 1}. [${entry.item.id}] 答案：${ans}${hint}`)
    })
    mdLines.push('')
  }

  const markdown = mdLines.join('\n')

  // Render zero-dependency A4 print-ready HTML with strict escaping.
  const problemCardsHtml = selected.length === 0
    ? '<p class="empty">当前筛选条件下暂无匹配题目。</p>'
    : selected.map((entry, idx) => {
        const topicChips = entry.item.topicIds
          .map(tid => `<span class="chip">${escapeHtml(diagByTopic.get(tid)?.title ?? tid)}</span>`)
          .join('')
        const sourceHtml = entry.item.source !== undefined
          ? `<span class="meta">来源：${escapeHtml(entry.item.source)}</span>`
          : ''
        return [
          '<article class="problem">',
          '  <header class="problem-head">',
          `    <span class="num">${idx + 1}.</span>`,
          `    <code class="pid">${escapeHtml(entry.item.id)}</code>`,
          `    <span class="diff" aria-label="难度">${escapeHtml(difficultyStars(entry.item.difficulty))}</span>`,
          `    <span class="chips">${topicChips}</span>`,
          `    ${sourceHtml}`,
          '  </header>',
          `  <div class="reason">选入理由：${escapeHtml(entry.reason)}</div>`,
          `  <div class="stem">${escapeHtml(entry.item.stem)}</div>`,
          '  <div class="workspace-box"><span class="box-label">作答与错因复盘</span></div>',
          '</article>',
        ].join('\n')
      }).join('\n')

  const answerKeyHtml = includeAnswers && selected.length > 0
    ? [
        '<section class="answers">',
        '  <h2>参考答案与思路提示</h2>',
        '  <ol>',
        ...selected.map((entry) => {
          const ans = escapeHtml(entry.item.answer ?? '（未录入参考答案）')
          const hint = entry.item.solutionHint !== undefined
            ? `<div class="hint">思路提示：${escapeHtml(entry.item.solutionHint)}</div>`
            : ''
          return `    <li><strong>${escapeHtml(entry.item.id)}</strong>：${ans}${hint}</li>`
        }),
        '  </ol>',
        '</section>',
      ].join('\n')
    : ''

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(sheetTitle)}</title>
  <style>
    @page { size: A4; margin: 16mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0 auto; max-width: 190mm; padding: 12px 16px;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans CJK SC", "Segoe UI", sans-serif;
      color: #111827; line-height: 1.6; font-size: 10.5pt; background: #ffffff;
    }
    .sheet-header { border-bottom: 1.5pt solid #1f2937; padding-bottom: 8px; margin-bottom: 14px; }
    h1 { margin: 0 0 6px; font-size: 16pt; font-weight: 700; }
    .meta-row { display: flex; flex-wrap: wrap; gap: 14px; font-size: 9pt; color: #4b5563; }
    .problem { border: 0.75pt solid #d1d5db; border-radius: 6px; padding: 10px 12px; margin-bottom: 12px; break-inside: avoid; }
    .problem-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 6px; }
    .num { font-weight: 700; font-size: 11pt; }
    .pid { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 8.5pt; color: #374151; background: #f3f4f6; padding: 1px 5px; border-radius: 4px; }
    .diff { font-size: 9pt; color: #b45309; }
    .chips { display: inline-flex; gap: 4px; flex-wrap: wrap; }
    .chip { font-size: 8.5pt; padding: 1px 6px; border-radius: 99px; background: #eff6ff; color: #1d4ed8; border: 0.5pt solid #bfdbfe; }
    .meta { margin-left: auto; font-size: 8.5pt; color: #6b7280; }
    .reason { font-size: 8.5pt; color: #9a3412; background: #fff7ed; border-left: 2pt solid #ea580c; padding: 3px 8px; margin-bottom: 8px; }
    .stem { white-space: pre-wrap; margin-bottom: 10px; }
    .workspace-box { height: 26mm; border: 0.6pt dashed #9ca3af; border-radius: 4px; padding: 4px 8px; }
    .box-label { font-size: 8pt; color: #9ca3af; }
    .answers { page-break-before: always; padding-top: 8px; }
    .answers h2 { font-size: 13pt; border-bottom: 1pt solid #d1d5db; padding-bottom: 4px; }
    .answers li { margin-bottom: 8px; }
    .hint { font-size: 9pt; color: #4b5563; margin-top: 2px; }
    .empty { color: #6b7280; padding: 16px 0; }
  </style>
</head>
<body>
  <header class="sheet-header">
    <h1>${escapeHtml(sheetTitle)}</h1>
    <div class="meta-row">
      <span>日期：${escapeHtml(generatedAt)}</span>
      <span>策略：${escapeHtml(mode)}</span>
      <span>题量：${selected.length}</span>
      <span>知识点：${escapeHtml(topicLabels.join('、') || '无')}</span>
    </div>
  </header>
  <main>
${problemCardsHtml}
  </main>
${answerKeyHtml}
</body>
</html>
`

  return {
    title: sheetTitle,
    mode,
    generatedAt,
    targetTopicIds: [...new Set(selected.flatMap(s => s.item.topicIds))],
    items: selected,
    markdown,
    html,
  }
}
