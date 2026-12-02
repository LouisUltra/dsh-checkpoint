// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import * as React from 'react'

const BUNDLE = join(__dirname, '..', '..', 'client', 'checkpoint.js')

interface Registration {
  readonly slot: string
  readonly component: (props?: Record<string, unknown>) => unknown
}

function loadPanel(): (props?: Record<string, unknown>) => unknown {
  const code = readFileSync(BUNDLE, 'utf8')
  let entry: { id: string; factory: (req: (name: string) => unknown) => Record<string, unknown> } | undefined
  const fakeWindow = { __ModuleLoader__: { load: (loaded: typeof entry) => { entry = loaded } } }
  new Function('window', code)(fakeWindow)
  if (entry === undefined) throw new Error('bundle did not call window.__ModuleLoader__.load')
  const exports = entry.factory((name: string) => {
    if (name === 'react') return React
    throw new Error(`unexpected require(${name})`)
  })
  const registrations: Registration[] = []
  const ctx = {
    slots: {
      inject: (_slot: string, callback: () => unknown) => { callback(); return () => undefined },
      register: (options: Record<string, unknown>, component: Registration['component']) => {
        registrations.push({ slot: String(options.name), component })
        return () => undefined
      },
    },
    effect: (callback: () => unknown) => { callback(); return () => undefined },
  }
  ;(exports.apply as (ctx: unknown) => void)(ctx)
  const panel = registrations.find(item => item.slot === 'main')
  if (panel === undefined) throw new Error('bundle did not register the main panel')
  return panel.component
}

const STATE_BODY = {
  workspace: '/tmp/checkpoint-demo',
  storePath: 'checkpoint/store.json',
  bundledExamples: [{ id: 'mechanics-curriculum.json', label: '基础物理力学示例大纲' }],
  workspaceCurricula: [],
  store: {
    version: 1,
    updatedAt: '2026-12-02',
    items: [
      { id: 'mech-001', stem: '斜面重力分解基础题', topicIds: ['mech.vec-decomp'], difficulty: 1, solutionHint: '注意 sin 与 cos 对应角' },
      { id: 'mech-006', stem: '斜面牛顿第二定律综合题', topicIds: ['mech.newton-second'], difficulty: 3 },
    ],
    attempts: [],
  },
  diagnosis: {
    curriculumId: 'mechanics-intro-v1',
    curriculumTitle: '基础物理力学示例大纲',
    subject: '物理 · 力学',
    summary: {
      totalTopics: 3,
      mastered: 1,
      needsReview: 1,
      weak: 1,
      unpracticed: 0,
      masteryPct: 58,
      totalItems: 2,
      totalAttempts: 4,
      mistakeCauses: { concept: 2, method: 1, calculation: 0, reading: 0 },
    },
    topics: [
      {
        topicId: 'mech.vec-decomp',
        title: '矢量正交分解与合成',
        chapterId: 'ch-1',
        chapterTitle: '第一章 质点运动学',
        sectionId: 's-1',
        sectionTitle: '1.1 直线运动与矢量基础',
        prerequisites: [],
        dependents: ['mech.newton-second'],
        status: 'weak',
        masteryScore: 28,
        testedCount: 0,
        defectCount: 2,
        downstreamImpactCount: 5,
        blockingWeakPrereqs: [],
        remediationPriority: 148,
        reason: '非直接考察前置点出现 2 次归因薄弱记录（根因前置点，影响 5 个后续知识点）',
      },
      {
        topicId: 'mech.uniform-accel',
        title: '匀变速直线运动规律',
        chapterId: 'ch-1',
        chapterTitle: '第一章 质点运动学',
        sectionId: 's-1',
        sectionTitle: '1.1 直线运动与矢量基础',
        prerequisites: ['mech.vec-decomp'],
        dependents: [],
        status: 'mastered',
        masteryScore: 95,
        testedCount: 3,
        defectCount: 0,
        downstreamImpactCount: 0,
        blockingWeakPrereqs: [],
        remediationPriority: 0,
        reason: '连续稳定掌握',
      },
    ],
    rankedRemediation: [
      {
        topicId: 'mech.vec-decomp',
        title: '矢量正交分解与合成',
        status: 'weak',
        masteryScore: 28,
        testedCount: 0,
        defectCount: 2,
        downstreamImpactCount: 5,
        remediationPriority: 148,
        reason: '非直接考察前置点出现 2 次归因薄弱记录',
      },
    ],
    chapters: [
      {
        id: 'ch-1',
        title: '第一章 质点运动学',
        totalTopics: 2,
        mastered: 1,
        needsReview: 0,
        weak: 1,
        unpracticed: 0,
        masteryPct: 62,
        sections: [{ id: 's-1', title: '1.1 直线运动与矢量基础', topicIds: ['mech.vec-decomp', 'mech.uniform-accel'], masteryPct: 62 }],
      },
    ],
    reviewAxis: {
      title: '力学综合专题复习轴',
      units: [{ id: 'rev-1', title: '专题一：受力分析与动力学建模', topicIds: ['mech.vec-decomp'], mastered: 0, needsReview: 0, weak: 1, unpracticed: 0, masteryPct: 28 }],
    },
  },
}

function mockFetch(): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (input: unknown, init?: unknown) => {
    const url = String(input)
    if (url.startsWith('/api/checkpoint/workspaces')) {
      return new Response(JSON.stringify({ workspaces: [{ id: 'ws-1', path: '/tmp/checkpoint-demo', name: 'checkpoint-demo' }] }), { status: 200 })
    }
    if (url.startsWith('/api/checkpoint/state')) return new Response(JSON.stringify(STATE_BODY), { status: 200 })
    if (url.startsWith('/api/checkpoint/skills')) {
      return new Response(JSON.stringify({
        skills: [{ name: 'error-diagnosis', description: 'Open-curriculum error diagnosis and review sheets', files: 1 }],
      }), { status: 200 })
    }
    if (url.startsWith('/api/checkpoint/attempts') && init !== undefined) {
      return new Response(JSON.stringify({ recorded: [{ id: 'att-0001' }], store: STATE_BODY.store, diagnosis: STATE_BODY.diagnosis }), { status: 200 })
    }
    if (url.startsWith('/api/checkpoint/sheet') && init !== undefined) {
      return new Response(JSON.stringify({
        title: '矢量正交分解与合成 针对性复习卷',
        mode: 'weak_first',
        itemCount: 1,
        markdownPath: 'checkpoint/sheets/review-sheet.md',
        htmlPath: 'checkpoint/sheets/review-sheet.html',
        markdown: '# 复习卷\n\n1. 斜面重力分解基础题',
        html: '<!doctype html><html><body><h1>复习卷</h1></body></html>',
      }), { status: 200 })
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  })
  globalThis.fetch = fetchMock as unknown as typeof fetch
  return fetchMock
}

beforeEach(() => {
  window.location.hash = ''
  mockFetch()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Checkpoint 4-tab panel UI', () => {
  it('renders ARIA tablist, mastery summary, and weakest Top remediation cards', async () => {
    const Panel = loadPanel()
    render(React.createElement(Panel))

    expect(screen.getByText('知新 知识诊断')).toBeTruthy()
    expect(screen.getByRole('tablist')).toBeTruthy()
    for (const label of ['概览', '知识热力树', '题库与作答', '导出与技能']) {
      expect(screen.getByRole('tab', { name: label })).toBeTruthy()
    }
    await waitFor(() => expect(screen.getByText('58%')).toBeTruthy())
    expect(screen.getByText('矢量正交分解与合成')).toBeTruthy()
    expect(screen.getByText(/概念误解：2/)).toBeTruthy()
    // Single workspace hides picker
    expect(screen.queryByLabelText('切换工作区')).toBeNull()
  })

  it('switches to heatmap tree, toggles dual-axis review view, and triggers one-click sheet generation', async () => {
    const fetchMock = mockFetch()
    const Panel = loadPanel()
    render(React.createElement(Panel))
    await waitFor(() => expect(screen.getByText('58%')).toBeTruthy())

    fireEvent.click(screen.getByRole('tab', { name: '知识热力树' }))
    expect(await screen.findByText('第一章 质点运动学')).toBeTruthy()
    expect(screen.getByText('匀变速直线运动规律')).toBeTruthy()

    // Toggle to dual-axis review view
    fireEvent.click(screen.getByRole('button', { name: '力学综合专题复习轴' }))
    expect(await screen.findByText('专题一：受力分析与动力学建模')).toBeTruthy()

    // One-click generate sheet transitions to 导出与技能 and posts to /api/checkpoint/sheet
    fireEvent.click(screen.getByRole('button', { name: '一键生成专题卷' }))
    await waitFor(() => expect(screen.getByTitle('A4 复习卷预览')).toBeTruthy())
    expect(fetchMock.mock.calls.some(call => String(call[0]).startsWith('/api/checkpoint/sheet'))).toBe(true)
  })

  it('expands inline Concept Diagnostic Drawer with indirect impact badge, deduplicates sheet button, and jumps to practice', async () => {
    const Panel = loadPanel()
    render(React.createElement(Panel))
    await waitFor(() => expect(screen.getByText('58%')).toBeTruthy())

    fireEvent.click(screen.getByRole('tab', { name: '知识热力树' }))
    const conceptTitle = await screen.findByText('矢量正交分解与合成')
    fireEvent.click(conceptTitle)

    const drawer = await screen.findByTestId('concept-drawer-mech.vec-decomp')
    expect(drawer).toBeTruthy()
    expect(screen.getByTestId('checkpoint-indirect-impact').textContent).toContain('+4 间接波及')

    fireEvent.click(screen.getByRole('button', { name: '立即针对练习 →' }))
    await waitFor(() => expect(screen.getByText(/聚焦：矢量正交分解与合成/)).toBeTruthy())
    expect(screen.getByText('斜面重力分解基础题')).toBeTruthy()
  })

  it('hides solutionHint behind collapsible toggle, splits A-E choice cards with shortcuts, and patches state in place', async () => {
    const fetchMock = mockFetch()
    const Panel = loadPanel()
    render(React.createElement(Panel))
    await waitFor(() => expect(screen.getByText('58%')).toBeTruthy())

    const stateCallsBefore = fetchMock.mock.calls.filter(c => String(c[0]).startsWith('/api/checkpoint/state')).length
    fireEvent.click(screen.getByRole('tab', { name: '题库与作答' }))
    expect(await screen.findByText('斜面重力分解基础题')).toBeTruthy()

    // Hint hidden by default until user clicks 查看提示
    expect(screen.queryByTestId('solution-hint-mech-001')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '查看提示' }))
    expect(screen.getByTestId('solution-hint-mech-001')).toBeTruthy()

    fireEvent.click(screen.getAllByRole('button', { name: '记录作答' })[0]!)
    expect(screen.getByTestId('checkpoint-attribution-callout')).toBeTruthy()
    const radios = screen.getAllByRole('radio')
    expect(radios.length).toBe(5)

    // Scoped keyboard shortcut 'e' selects reading mistake cause
    fireEvent.keyDown(window, { key: 'e' })
    expect(radios[4]!.getAttribute('aria-checked')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: '提交记录' }))
    const delta = await screen.findByTestId('checkpoint-mastery-delta')
    expect(delta).toBeTruthy()
    expect(delta.textContent).not.toContain('+')
    expect(screen.getByText(/已记录 mech-001/)).toBeTruthy()
    expect(fetchMock.mock.calls.some(call => String(call[0]).startsWith('/api/checkpoint/attempts'))).toBe(true)
    // Patched state in place without redundant /api/checkpoint/state rescan!
    expect(fetchMock.mock.calls.filter(c => String(c[0]).startsWith('/api/checkpoint/state')).length).toBe(stateCallsBefore)
  })

  it('renders bundled skill, elevated A4 paper-on-desk frame with Print/Download buttons, and Markdown preview', async () => {
    const Panel = loadPanel()
    render(React.createElement(Panel))
    await waitFor(() => expect(screen.getByText('58%')).toBeTruthy())

    fireEvent.click(screen.getByRole('tab', { name: '导出与技能' }))
    expect(await screen.findByText('error-diagnosis')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '生成并保存复习卷' }))
    await waitFor(() => expect(screen.getByTitle('A4 复习卷预览')).toBeTruthy())
    expect(screen.getByTestId('checkpoint-a4-desk')).toBeTruthy()
    expect(screen.getByRole('button', { name: '打印 / 导出 PDF' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '下载 HTML' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }))
    expect(screen.getByText(/# 复习卷/)).toBeTruthy()
  })

  it('shows structured failure box with retry button when API fails', async () => {
    globalThis.fetch = vi.fn(async (input: unknown) => {
      if (String(input).startsWith('/api/checkpoint/workspaces')) return new Response(JSON.stringify({ workspaces: [] }), { status: 200 })
      return new Response(JSON.stringify({ error: 'store unreachable' }), { status: 500 })
    }) as unknown as typeof fetch
    const Panel = loadPanel()
    render(React.createElement(Panel))

    await waitFor(() => expect(screen.getByText('读取失败')).toBeTruthy())
    expect(screen.getByText('store unreachable')).toBeTruthy()
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
  })

  it('collapses and expands a chapter node in the heatmap tree', async () => {
    const Panel = loadPanel()
    render(React.createElement(Panel))
    await waitFor(() => expect(screen.getByText('58%')).toBeTruthy())

    fireEvent.click(screen.getByRole('tab', { name: '知识热力树' }))
    const chapterHeader = await screen.findByText('第一章 质点运动学')
    expect(screen.getByText('匀变速直线运动规律')).toBeTruthy()

    fireEvent.click(chapterHeader)
    expect(screen.queryByText('匀变速直线运动规律')).toBeNull()

    fireEvent.click(chapterHeader)
    expect(screen.getByText('匀变速直线运动规律')).toBeTruthy()
  })

  it('opens new-item form in items tab and posts to /api/checkpoint/item', async () => {
    const fetchMock = vi.fn(async (input: unknown, init?: unknown) => {
      const url = String(input)
      if (url.startsWith('/api/checkpoint/workspaces')) return new Response(JSON.stringify({ workspaces: [{ id: 'ws-1', path: '/tmp/checkpoint-demo', name: 'checkpoint-demo' }] }), { status: 200 })
      if (url.startsWith('/api/checkpoint/state')) return new Response(JSON.stringify(STATE_BODY), { status: 200 })
      if (url.startsWith('/api/checkpoint/item') && init !== undefined) {
        return new Response(JSON.stringify({ action: 'added', item: { id: 'item-099' }, store: STATE_BODY.store, diagnosis: STATE_BODY.diagnosis }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const Panel = loadPanel()
    render(React.createElement(Panel))
    await waitFor(() => expect(screen.getByText('58%')).toBeTruthy())

    fireEvent.click(screen.getByRole('tab', { name: '题库与作答' }))
    fireEvent.click(await screen.findByRole('button', { name: '新增题目' }))
    fireEvent.change(screen.getByPlaceholderText('输入题干内容…'), { target: { value: '新增检验题目' } })
    fireEvent.click(screen.getByRole('button', { name: '保存题目' }))

    await waitFor(() => expect(screen.getByText(/已保存题目 item-099/)).toBeTruthy())
    expect(fetchMock.mock.calls.some(call => String(call[0]).startsWith('/api/checkpoint/item'))).toBe(true)
  })

  it('renders onboarding prompt when no curriculum is loaded yet', async () => {
    globalThis.fetch = vi.fn(async (input: unknown) => {
      if (String(input).startsWith('/api/checkpoint/workspaces')) return new Response(JSON.stringify({ workspaces: [] }), { status: 200 })
      return new Response(JSON.stringify({
        ...STATE_BODY,
        diagnosis: { ...STATE_BODY.diagnosis, curriculumTitle: undefined, summary: { totalTopics: 0, mastered: 0, needsReview: 0, weak: 0, unpracticed: 0, masteryPct: 0, totalItems: 0, totalAttempts: 0, mistakeCauses: {} }, rankedRemediation: [] },
      }), { status: 200 })
    }) as unknown as typeof fetch
    const Panel = loadPanel()
    render(React.createElement(Panel))

    await waitFor(() => expect(screen.getByText('尚未加载课程大纲')).toBeTruthy())
    expect(screen.getByRole('button', { name: '加载大纲' })).toBeTruthy()
  })

  it('uses native EduWork --dsw-alias brand & surface tokens without hardcoded emerald, royal blue, or dark-on-dark fallback text', () => {
    const source = readFileSync(BUNDLE, 'utf8')
    expect(source).toContain('var(--dsw-alias-label-primary, inherit)')
    expect(source).toContain('var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #9b1c31))')
    expect(source).toContain('var(--dsw-alias-bg-layer-1, transparent)')
    expect(source).toContain('var(--dsw-alias-bg-layer-2, rgba(128,128,128,.18))')
    expect(source).not.toMatch(/--dsh-text-primary|--dsh-surface|--dsh-border|#111827|#4b5563|#6b7280|#e2e8f0|#0f766e|#1d4ed8/)
  })
})
