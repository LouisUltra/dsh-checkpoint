/**
 * Checkpoint (知新 知识诊断) 4-tab browser panel mounted in DSH left sidebar.
 *
 * Plain CJS bundle loaded via `window.__ModuleLoader__.load({ id, factory })`
 * using platform `react` (`React.createElement`) with zero bundler lock-in.
 * Registers on `sidebar.panellist` (`id: 'checkpoint'`) and `main` (`key: 'checkpoint'`).
 *
 * Tabs:
 *   - 概览: curriculum stats, mastery breakdown bar, mistake causes, weakest Top 10
 *   - 知识热力树: collapsible chapter -> section -> topic heatmap + review axis + one-click sheet
 *   - 题库与作答: browse/add items and record quick attempt + root defect topic inline
 *   - 导出与技能: generate/preview printable A4 HTML & Markdown review sheet + bundled skills
 */
window.__ModuleLoader__.load({
  id: '@louisultra/dsh-checkpoint',
  factory: (platformRequire) => {
    const module = { exports: {} }
    const exports = module.exports
    const react = platformRequire('react')
    const h = react.createElement
    const useState = react.useState
    const useEffect = react.useEffect
    const useCallback = react.useCallback
    const useMemo = react.useMemo

    const PANEL_ID = 'checkpoint'

    // ------------------------------------------------------------ HTTP helpers

    async function request(path, init) {
      const response = await fetch(path, init)
      const text = await response.text()
      let body
      try {
        body = text.length > 0 ? JSON.parse(text) : {}
      } catch {
        throw new Error(`接口返回的不是 JSON（HTTP ${response.status}）：${text.slice(0, 120)}`)
      }
      if (!response.ok || body.error) throw new Error(body.error || `HTTP ${response.status}`)
      return body
    }

    const api = (path) => request(path)
    const postJson = (path, payload) => request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })

    // ------------------------------------------------------------ Styles & tokens

    const STATUS_META = {
      mastered: { label: '已掌握', color: 'var(--dsw-alias-state-success-primary, #059669)', bg: 'rgba(16,185,129,.13)', border: 'rgba(16,185,129,.36)' },
      needs_review: { label: '待巩固', color: 'var(--dsw-alias-state-warn-primary, #d97706)', bg: 'rgba(217,119,6,.13)', border: 'rgba(217,119,6,.36)' },
      weak: { label: '薄弱', color: 'var(--dsw-alias-state-error-primary, #dc2626)', bg: 'rgba(239,68,68,.13)', border: 'rgba(239,68,68,.38)' },
      unpracticed: { label: '未练', color: 'var(--dsw-alias-label-secondary, #64748b)', bg: 'var(--dsw-alias-interactive-bg-hover, rgba(100,116,139,.12))', border: 'var(--dsw-alias-border-l2, rgba(100,116,139,.3))' },
    }

    const CAUSE_LABELS = {
      concept: '概念误解',
      method: '方法策略',
      calculation: '运算失误',
      reading: '审题偏差',
    }

    const S = {
      wrap: {
        display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0,
        fontSize: 13, color: 'var(--dsw-alias-label-primary, inherit)',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Helvetica Neue", sans-serif',
      },
      head: {
        display: 'flex', alignItems: 'center', gap: 10, padding: '11px 16px', flexWrap: 'wrap',
        borderBottom: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.24))', flexShrink: 0,
      },
      title: { fontSize: 14, fontWeight: 650, display: 'flex', alignItems: 'center', gap: 8 },
      badgeMuted: {
        fontSize: 11, fontWeight: 500, padding: '2px 7px', borderRadius: 99,
        background: 'var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.12))',
        color: 'var(--dsw-alias-label-secondary, inherit)',
      },
      tabs: {
        display: 'flex', gap: 2, marginLeft: 'auto',
        background: 'var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.1))', padding: 3, borderRadius: 9,
      },
      tab: {
        border: '1px solid transparent', background: 'transparent', cursor: 'pointer', fontSize: 12.5,
        padding: '5px 12px', borderRadius: 7, color: 'var(--dsw-alias-label-secondary, inherit)',
      },
      tabOn: {
        background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.18))',
        color: 'var(--dsw-alias-label-primary, inherit)',
        border: '1px solid var(--dsw-alias-border-l1, transparent)',
        fontWeight: 600, boxShadow: '0 1px 2px rgba(0,0,0,.12)',
      },
      body: { overflow: 'auto', padding: '16px 18px 28px', minHeight: 0, flex: 1 },
      toolbar: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 },
      btn: {
        border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.32))',
        background: 'var(--dsw-alias-bg-layer-1, transparent)',
        cursor: 'pointer', fontSize: 12, padding: '4px 10px', borderRadius: 7, color: 'inherit',
      },
      btnPrimary: {
        border: '1px solid transparent', background: '#0f766e', color: '#ffffff',
        cursor: 'pointer', fontSize: 12, fontWeight: 500, padding: '5px 12px', borderRadius: 7,
      },
      hint: { color: 'var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit))', fontSize: 12, lineHeight: 1.55 },
      card: {
        border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.24))',
        borderRadius: 10, padding: '11px 13px', marginBottom: 10,
        background: 'var(--dsw-alias-bg-layer-1, transparent)',
      },
      code: {
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        fontSize: 11.5, color: 'var(--dsw-alias-label-secondary, inherit)',
      },
      select: {
        fontSize: 12, padding: '5px 8px', borderRadius: 7, maxWidth: 340,
        border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.32))',
        background: 'var(--dsw-specific-input-major, var(--dsw-alias-bg-layer-2, transparent))',
        color: 'var(--dsw-alias-label-primary, inherit)',
      },
      input: {
        fontSize: 12, padding: '5px 8px', borderRadius: 7, boxSizing: 'border-box',
        border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.32))',
        background: 'var(--dsw-specific-input-major, var(--dsw-alias-bg-layer-2, transparent))',
        color: 'var(--dsw-alias-label-primary, inherit)', outline: 'none',
      },
      stat: { display: 'flex', gap: 18, flexWrap: 'wrap', marginBottom: 12, alignItems: 'flex-start' },
      statNum: { fontSize: 17, fontWeight: 650, lineHeight: 1.15 },
      statLabel: { color: 'var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit))', fontSize: 11.5, marginTop: 2 },
      pill: (status) => {
        const m = STATUS_META[status] || STATUS_META.unpracticed
        return {
          display: 'inline-block', fontSize: 11, fontWeight: 600, padding: '1px 7px',
          borderRadius: 99, background: m.bg, color: m.color, border: `1px solid ${m.border}`,
        }
      },
    }

    function Loading(props) {
      return h('div', { style: { ...S.hint, display: 'flex', alignItems: 'center', gap: 8, padding: '10px 0' } },
        h('span', {
          style: {
            width: 12, height: 12, borderRadius: 6, border: '1.5px solid rgba(120,120,120,.35)',
            borderTopColor: '#0f766e', animation: 'checkpoint-spin .7s linear infinite', display: 'inline-block',
          },
        }),
        props.label || '读取中…')
    }

    function Failure(props) {
      return h('div', { style: { ...S.card, borderColor: 'rgba(220,38,38,.45)', background: 'rgba(220,38,38,.06)' } },
        h('div', { style: { fontWeight: 600, marginBottom: 3 } }, '读取失败'),
        h('div', { style: { ...S.hint, color: 'inherit' } }, props.message),
        props.onRetry ? h('button', { onClick: props.onRetry, style: { ...S.btn, marginTop: 8 } }, '重试') : null)
    }

    function Stat(props) {
      return h('div', null,
        h('div', { style: { ...S.statNum, ...(props.color ? { color: props.color } : {}) } }, String(props.value)),
        h('div', { style: S.statLabel }, props.label))
    }

    function MasteryBar(props) {
      const pct = Math.max(0, Math.min(100, Number(props.pct) || 0))
      const color = props.status
        ? (STATUS_META[props.status]?.color || 'var(--dsw-alias-label-secondary, #64748b)')
        : (pct >= 80
            ? STATUS_META.mastered.color
            : pct >= 55
              ? STATUS_META.needs_review.color
              : pct > 0
                ? STATUS_META.weak.color
                : 'var(--dsw-alias-border-l2, #94a3b8)')
      return h('div', {
        style: {
          width: props.width || 110, height: 7, borderRadius: 99,
          background: 'var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.16))', overflow: 'hidden', flexShrink: 0,
        },
      }, h('div', { style: { width: `${pct}%`, height: '100%', background: color, borderRadius: 99 } }))
    }

    function CurriculumLoaderBar(props) {
      const state = props.state
      const options = [
        ...(state.bundledExamples || []).map((ex) => ({ value: ex.id, label: `[内置示例] ${ex.label}` })),
        ...(state.workspaceCurricula || []).map((c) => ({ value: c.path, label: `[工作区] ${c.title} (${c.path})` })),
      ]
      const [source, setSource] = useState(() => (options[0] ? options[0].value : 'mechanics-curriculum.json'))
      const [busy, setBusy] = useState(false)
      const [err, setErr] = useState('')

      const load = async () => {
        setBusy(true); setErr('')
        try {
          await postJson('/api/checkpoint/load-curriculum', { source, importSeedItems: true })
          props.onReload()
        } catch (cause) {
          setErr(String(cause && cause.message ? cause.message : cause))
        } finally {
          setBusy(false)
        }
      }

      return h('div', { style: { ...S.card, background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.06))' } },
        h('div', { style: { ...S.toolbar, marginBottom: err ? 6 : 0 } },
          h('span', { style: { fontWeight: 600, fontSize: 12.5 } }, '加载开放课程大纲'),
          h('select', { 'aria-label': '选择课程大纲', value: source, onChange: (e) => setSource(e.target.value), style: S.select },
            ...options.map((opt) => h('option', { key: opt.value, value: opt.value }, opt.label))),
          h('button', { onClick: load, disabled: busy, style: { ...S.btnPrimary, opacity: busy ? 0.6 : 1 } },
            busy ? '加载中…' : '加载大纲'),
        ),
        err ? h('div', { style: { ...S.hint, color: 'var(--dsw-alias-state-error-primary, #dc2626)' } }, err) : null,
      )
    }

    // ------------------------------------------------------------ Tab 1: 概览

    function OverviewTab(props) {
      const { state, onReload, onGenerateForTopic } = props
      const diag = state.diagnosis || {}
      const sum = diag.summary || { totalTopics: 0, mastered: 0, needsReview: 0, weak: 0, unpracticed: 0, masteryPct: 0, totalItems: 0, totalAttempts: 0, mistakeCauses: {} }
      const ranked = (diag.rankedRemediation || []).slice(0, 10)
      const total = Math.max(1, sum.totalTopics || 0)

      return h('div', null,
        h(CurriculumLoaderBar, { state, onReload }),
        !diag.curriculumTitle
          ? h('div', { style: S.card },
              h('div', { style: { fontWeight: 600, marginBottom: 4 } }, '尚未加载课程大纲'),
              h('div', { style: S.hint }, '点击上方「加载大纲」导入示例物理力学或微积分大纲，或在工作区放入自定义大纲 JSON。'),
            )
          : h('div', null,
              h('div', { style: { ...S.toolbar, marginBottom: 8 } },
                h('span', { style: { fontWeight: 650, fontSize: 14 } }, diag.curriculumTitle),
                diag.subject ? h('span', { style: S.badgeMuted }, diag.subject) : null,
                h('button', { onClick: onReload, style: { ...S.btn, marginLeft: 'auto' } }, '刷新'),
              ),
              h('div', { style: S.stat },
                h(Stat, { value: `${sum.masteryPct}%`, label: '综合掌握度', color: 'var(--dsw-alias-state-business-primary, #0f766e)' }),
                h(Stat, { value: sum.mastered, label: '已掌握', color: STATUS_META.mastered.color }),
                h(Stat, { value: sum.needsReview, label: '待巩固', color: STATUS_META.needs_review.color }),
                h(Stat, { value: sum.weak, label: '薄弱', color: STATUS_META.weak.color }),
                h(Stat, { value: sum.unpracticed, label: '未练', color: STATUS_META.unpracticed.color }),
                h(Stat, { value: `${sum.totalItems} 题 / ${sum.totalAttempts} 次`, label: '题库与作答' }),
              ),
              h('div', {
                'aria-label': '掌握分布条',
                style: {
                  display: 'flex', height: 10, borderRadius: 99, overflow: 'hidden',
                  marginBottom: 12, background: 'var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.18))',
                },
              },
                h('div', { style: { width: `${(sum.mastered / total) * 100}%`, background: STATUS_META.mastered.color } }),
                h('div', { style: { width: `${(sum.needsReview / total) * 100}%`, background: STATUS_META.needs_review.color } }),
                h('div', { style: { width: `${(sum.weak / total) * 100}%`, background: STATUS_META.weak.color } }),
                h('div', { style: { width: `${(sum.unpracticed / total) * 100}%`, background: 'var(--dsw-alias-border-l2, rgba(128,128,128,.35))' } }),
              ),
              h('div', { style: { ...S.card, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' } },
                h('span', { style: { fontWeight: 600, fontSize: 12.5 } }, '错因分布'),
                ...Object.entries(CAUSE_LABELS).map(([k, label]) => h('span', { key: k, style: S.badgeMuted },
                  `${label}：${(sum.mistakeCauses && sum.mistakeCauses[k]) || 0}`)),
              ),
              h('div', { style: { fontWeight: 600, marginBottom: 8 } }, `薄弱与优先补强 Top ${ranked.length}`),
              ranked.length === 0
                ? h('div', { style: S.card }, h('div', { style: S.hint }, '当前无薄弱或待巩固知识点；可在「题库与作答」页签录入练习与错因。'))
                : h('div', null, ...ranked.map((t, idx) => h('div', { key: t.topicId, style: S.card },
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' } },
                      h('span', { style: { fontWeight: 700, color: 'var(--dsw-alias-state-business-primary, #0f766e)' } }, `#${idx + 1}`),
                      h('span', { style: S.pill(t.status) }, STATUS_META[t.status]?.label || t.status),
                      h('span', { style: { fontWeight: 600 } }, t.title),
                      h('code', { style: S.code }, t.topicId),
                      h('span', { style: { ...S.code, marginLeft: 'auto' } }, `优先级 ${t.remediationPriority}`),
                      h('button', {
                        onClick: () => onGenerateForTopic([t.topicId], `${t.title} 补强复习卷`),
                        style: { ...S.btn, padding: '2px 8px' },
                      }, '生成补强卷'),
                    ),
                    h('div', { style: S.hint }, t.reason),
                    h('div', { style: { display: 'flex', gap: 10, marginTop: 5, fontSize: 11.5, color: 'var(--dsw-alias-label-secondary, inherit)', flexWrap: 'wrap' } },
                      h('span', null, `直接作答：${t.testedCount} 次`),
                      h('span', null, `薄弱步骤归因：${t.defectCount} 次`),
                      t.downstreamImpactCount > 0 ? h('span', { style: { color: 'var(--dsw-alias-state-warn-primary, #d97706)', fontWeight: 500 } }, `影响下游 ${t.downstreamImpactCount} 个知识点`) : null,
                    ),
                  ))),
            ),
      )
    }

    // ------------------------------------------------------------ Tab 2: 知识热力树

    function HeatmapTab(props) {
      const { state, onGenerateForTopic, onGenerateForReviewUnit } = props
      const diag = state.diagnosis || {}
      const chapters = diag.chapters || []
      const topics = diag.topics || []
      const topicMap = useMemo(() => new Map(topics.map((t) => [t.topicId, t])), [topics])
      const [axisMode, setAxisMode] = useState('syllabus')
      const [collapsed, setCollapsed] = useState({})

      if (!diag.curriculumTitle) {
        return h('div', { style: S.card }, h('div', { style: S.hint }, '请先在「概览」页签加载课程大纲。'))
      }

      const toggleChapter = (id) => setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }))

      return h('div', null,
        h('div', { style: S.toolbar },
          h('span', { style: { fontWeight: 650 } }, `${diag.curriculumTitle} · 掌握热力视图`),
          diag.reviewAxis
            ? h('div', { style: { display: 'flex', gap: 4, marginLeft: 'auto' } },
                h('button', {
                  onClick: () => setAxisMode('syllabus'),
                  style: axisMode === 'syllabus' ? S.btnPrimary : S.btn,
                }, '主课程大纲轴'),
                h('button', {
                  onClick: () => setAxisMode('review'),
                  style: axisMode === 'review' ? S.btnPrimary : S.btn,
                }, diag.reviewAxis.title || '专题复习轴'),
              )
            : null,
        ),

        axisMode === 'review' && diag.reviewAxis
          ? h('div', null, ...(diag.reviewAxis.units || []).map((unit) => h('div', { key: unit.id, style: S.card },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6, flexWrap: 'wrap' } },
                h('span', { style: { fontWeight: 650 } }, unit.title),
                h(MasteryBar, { pct: unit.masteryPct, width: 120 }),
                h('span', { style: S.code }, `${unit.masteryPct}%`),
                h('span', { style: S.hint }, `薄弱 ${unit.weak} · 待巩固 ${unit.needsReview} · 掌握 ${unit.mastered}`),
                h('button', {
                  onClick: () => onGenerateForReviewUnit(unit.id, `${unit.title} 复习卷`),
                  style: { ...S.btnPrimary, marginLeft: 'auto', padding: '3px 9px' },
                }, '一键生成专题卷'),
              ),
              unit.description ? h('div', { style: { ...S.hint, marginBottom: 8 } }, unit.description) : null,
              h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                ...(unit.topicIds || []).map((tid) => {
                  const t = topicMap.get(tid)
                  if (!t) return null
                  return h('div', {
                    key: tid,
                    style: {
                      display: 'flex', alignItems: 'center', gap: 8, padding: '6px 9px', borderRadius: 7,
                      background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.06))', flexWrap: 'wrap',
                    },
                  },
                    h('span', { style: S.pill(t.status) }, STATUS_META[t.status]?.label || t.status),
                    h('span', { style: { fontWeight: 500 } }, t.title),
                    h('code', { style: S.code }, t.topicId),
                    h('div', { style: { marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 } },
                      h(MasteryBar, { pct: t.masteryScore, status: t.status, width: 90 }),
                      h('span', { style: S.code }, `${t.masteryScore}%`),
                    ),
                  )
                }),
              ),
            )))
          : h('div', null, ...chapters.map((ch) => {
              const isCollapsed = Boolean(collapsed[ch.id])
              return h('div', { key: ch.id, style: S.card },
                h('div', {
                  role: 'button',
                  tabIndex: 0,
                  onClick: () => toggleChapter(ch.id),
                  style: { display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', flexWrap: 'wrap' },
                },
                  h('span', { style: { fontFamily: 'monospace', fontWeight: 700, width: 14 } }, isCollapsed ? '+' : '-'),
                  h('span', { style: { fontWeight: 650 } }, ch.title),
                  h(MasteryBar, { pct: ch.masteryPct, width: 110 }),
                  h('span', { style: S.code }, `${ch.masteryPct}%`),
                  h('span', { style: S.hint }, `掌握 ${ch.mastered} · 待巩固 ${ch.needsReview} · 薄弱 ${ch.weak} · 未练 ${ch.unpracticed}`),
                ),
                !isCollapsed
                  ? h('div', { style: { marginTop: 10, paddingLeft: 12, borderLeft: '2px solid var(--dsw-alias-border-l2, rgba(128,128,128,.22))' } },
                      ...(ch.sections || []).map((sec) => h('div', { key: sec.id, style: { marginBottom: 10 } },
                        h('div', { style: { fontSize: 12, fontWeight: 600, color: 'var(--dsw-alias-label-secondary, inherit)', marginBottom: 6 } },
                          `${sec.title}（${sec.masteryPct}%）`),
                        ...(sec.topicIds || []).map((tid) => {
                          const t = topicMap.get(tid)
                          if (!t) return null
                          return h('div', {
                            key: tid,
                            style: {
                              display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px',
                              marginBottom: 6, borderRadius: 8, flexWrap: 'wrap',
                              border: `1px solid ${STATUS_META[t.status]?.border || 'var(--dsw-alias-border-l2, rgba(128,128,128,.22))'}`,
                              background: STATUS_META[t.status]?.bg || 'transparent',
                            },
                          },
                            h('span', { style: S.pill(t.status) }, STATUS_META[t.status]?.label || t.status),
                            h('div', { style: { minWidth: 160, flex: 1 } },
                              h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                                h('span', { style: { fontWeight: 600 } }, t.title),
                                h('code', { style: S.code }, t.topicId),
                              ),
                              h('div', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary, inherit)', marginTop: 2 } },
                                [
                                  t.prerequisites.length > 0 ? `前置：${t.prerequisites.join(', ')}` : '基础起始点',
                                  t.downstreamImpactCount > 0 ? `下游影响：${t.downstreamImpactCount}` : '',
                                  t.defectCount > 0 ? `薄弱归因：${t.defectCount}` : '',
                                ].filter(Boolean).join(' · ')),
                            ),
                            h(MasteryBar, { pct: t.masteryScore, status: t.status, width: 96 }),
                            h('span', { style: { ...S.code, width: 34, textAlign: 'right' } }, `${t.masteryScore}%`),
                            h('button', {
                              onClick: () => onGenerateForTopic([t.topicId], `${t.title} 针对性复习卷`),
                              style: { ...S.btn, padding: '2px 8px', background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.12))' },
                            }, '生成复习卷'),
                          )
                        }),
                      )),
                    )
                  : null,
              )
            })),
      )
    }

    // ------------------------------------------------------------ Tab 3: 题库与作答

    function ItemsTab(props) {
      const { state, onReload } = props
      const store = state.store || { items: [], attempts: [] }
      const topics = (state.diagnosis && state.diagnosis.topics) || []
      const [filterTopic, setFilterTopic] = useState('')
      const [showNew, setShowNew] = useState(false)
      const [newStem, setNewStem] = useState('')
      const [newTopicId, setNewTopicId] = useState(() => (topics[0] ? topics[0].topicId : ''))
      const [newDiff, setNewDiff] = useState('3')
      const [newAnswer, setNewAnswer] = useState('')
      const [activeItemId, setActiveItemId] = useState('')
      const [attCorrect, setAttCorrect] = useState(false)
      const [attDefect, setAttDefect] = useState('')
      const [attCause, setAttCause] = useState('concept')
      const [attNote, setAttNote] = useState('')
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState('')
      const [err, setErr] = useState('')

      useEffect(() => {
        if (!newTopicId && topics[0]) setNewTopicId(topics[0].topicId)
      }, [topics, newTopicId])

      const visibleItems = (store.items || []).filter((it) =>
        !filterTopic || (it.topicIds || []).includes(filterTopic))

      const saveNewItem = async () => {
        setBusy(true); setErr(''); setMsg('')
        try {
          const res = await postJson('/api/checkpoint/item', {
            stem: newStem,
            topicIds: newTopicId ? [newTopicId] : [],
            difficulty: Number(newDiff) || 3,
            ...(newAnswer.trim() ? { answer: newAnswer.trim() } : {}),
          })
          setMsg(`已保存题目 ${res.item.id}`)
          setNewStem(''); setNewAnswer(''); setShowNew(false)
          onReload()
        } catch (cause) {
          setErr(String(cause && cause.message ? cause.message : cause))
        } finally {
          setBusy(false)
        }
      }

      const submitAttempt = async (itemId) => {
        setBusy(true); setErr(''); setMsg('')
        try {
          await postJson('/api/checkpoint/attempts', {
            attempts: [{
              itemId,
              correct: attCorrect,
              ...(!attCorrect && attDefect ? { defectTopicIds: [attDefect] } : {}),
              ...(!attCorrect ? { mistakeCause: attCause } : {}),
              ...(attNote.trim() ? { note: attNote.trim() } : {}),
            }],
          })
          setMsg(`已记录 ${itemId} 的作答结果并更新掌握诊断`)
          setActiveItemId(''); setAttNote(''); setAttDefect('')
          onReload()
        } catch (cause) {
          setErr(String(cause && cause.message ? cause.message : cause))
        } finally {
          setBusy(false)
        }
      }

      return h('div', null,
        h('div', { style: S.toolbar },
          h('span', { style: { fontWeight: 600 } }, `题库（${visibleItems.length} / ${(store.items || []).length}）`),
          h('select', { 'aria-label': '按知识点筛选', value: filterTopic, onChange: (e) => setFilterTopic(e.target.value), style: S.select },
            h('option', { value: '' }, '全部知识点'),
            ...topics.map((t) => h('option', { key: t.topicId, value: t.topicId }, `${t.title} (${t.topicId})`))),
          h('button', { onClick: () => setShowNew((v) => !v), style: { ...S.btnPrimary, marginLeft: 'auto' } },
            showNew ? '收起表单' : '新增题目'),
        ),
        msg ? h('div', { style: { ...S.hint, color: 'var(--dsw-alias-state-success-primary, #059669)', marginBottom: 8 } }, msg) : null,
        err ? h('div', { style: { ...S.hint, color: 'var(--dsw-alias-state-error-primary, #dc2626)', marginBottom: 8 } }, err) : null,

        showNew
          ? h('div', { style: { ...S.card, background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.06))' } },
              h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '新增诊断题'),
              h('textarea', {
                placeholder: '输入题干内容…',
                value: newStem,
                onChange: (e) => setNewStem(e.target.value),
                rows: 3,
                style: { ...S.input, width: '100%', marginBottom: 8, fontFamily: 'inherit' },
              }),
              h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 } },
                h('select', { 'aria-label': '考察知识点', value: newTopicId, onChange: (e) => setNewTopicId(e.target.value), style: S.select },
                  ...topics.map((t) => h('option', { key: t.topicId, value: t.topicId }, `${t.title} (${t.topicId})`))),
                h('select', { 'aria-label': '难度', value: newDiff, onChange: (e) => setNewDiff(e.target.value), style: S.select },
                  ...[1, 2, 3, 4, 5].map((n) => h('option', { key: n, value: String(n) }, `难度 ${n}/5`))),
                h('input', {
                  placeholder: '参考答案（可选）',
                  value: newAnswer,
                  onChange: (e) => setNewAnswer(e.target.value),
                  style: { ...S.input, flex: 1, minWidth: 160 },
                }),
                h('button', { onClick: saveNewItem, disabled: busy, style: S.btnPrimary }, '保存题目'),
              ),
            )
          : null,

        ...visibleItems.map((item) => {
          const recording = activeItemId === item.id
          return h('div', { key: item.id, style: S.card },
            h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 5, flexWrap: 'wrap' } },
              h('code', { style: { ...S.code, fontWeight: 700 } }, item.id),
              h('span', { style: S.badgeMuted }, `难度 ${item.difficulty}/5`),
              ...(item.topicIds || []).map((tid) => h('span', { key: tid, style: S.badgeMuted }, tid)),
              h('button', {
                onClick: () => {
                  setActiveItemId(recording ? '' : item.id)
                  setAttCorrect(false)
                  setAttDefect('')
                },
                style: { ...S.btn, marginLeft: 'auto', padding: '2px 9px' },
              }, recording ? '取消' : '记录作答'),
            ),
            h('div', { style: { lineHeight: 1.55, marginBottom: item.solutionHint ? 4 : 0 } }, item.stem),
            item.solutionHint ? h('div', { style: S.hint }, `提示：${item.solutionHint}`) : null,

            recording
              ? h('div', {
                  style: {
                    marginTop: 10, padding: '10px 12px', borderRadius: 8,
                    background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.06))',
                  },
                },
                  h('div', { style: { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 } },
                    h('label', { style: { fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 } },
                      h('input', { type: 'radio', name: `res-${item.id}`, checked: attCorrect, onChange: () => setAttCorrect(true) }),
                      '做对'),
                    h('label', { style: { fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 } },
                      h('input', { type: 'radio', name: `res-${item.id}`, checked: !attCorrect, onChange: () => setAttCorrect(false) }),
                      '做错'),
                    !attCorrect
                      ? h('select', { 'aria-label': '错因分类', value: attCause, onChange: (e) => setAttCause(e.target.value), style: S.select },
                          ...Object.entries(CAUSE_LABELS).map(([k, v]) => h('option', { key: k, value: k }, `错因：${v}`)))
                      : null,
                    !attCorrect
                      ? h('select', { 'aria-label': '薄弱步骤知识点', value: attDefect, onChange: (e) => setAttDefect(e.target.value), style: S.select },
                          h('option', { value: '' }, '薄弱步骤归因（可选前置点）'),
                          ...topics.map((t) => h('option', { key: t.topicId, value: t.topicId }, `${t.title} (${t.topicId})`)))
                      : null,
                  ),
                  h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
                    h('input', {
                      placeholder: '简短复盘备注（可选）',
                      value: attNote,
                      onChange: (e) => setAttNote(e.target.value),
                      style: { ...S.input, flex: 1 },
                    }),
                    h('button', { onClick: () => submitAttempt(item.id), disabled: busy, style: S.btnPrimary }, '提交记录'),
                  ),
                )
              : null,
          )
        }),
      )
    }

    // ------------------------------------------------------------ Tab 4: 导出与技能

    function ExportSkillsTab(props) {
      const { state, pendingSheet, onClearPending } = props
      const diag = state.diagnosis || {}
      const topics = diag.topics || []
      const reviewUnits = (diag.reviewAxis && diag.reviewAxis.units) || []

      const [mode, setMode] = useState('weak_first')
      const [topicId, setTopicId] = useState('')
      const [reviewUnitId, setReviewUnitId] = useState('')
      const [limit, setLimit] = useState('8')
      const [outputBase, setOutputBase] = useState('checkpoint/sheets/review-sheet')
      const [title, setTitle] = useState('')
      const [busy, setBusy] = useState(false)
      const [err, setErr] = useState('')
      const [sheet, setSheet] = useState(null)
      const [previewMode, setPreviewMode] = useState('html')
      const [skills, setSkills] = useState([])

      useEffect(() => {
        api('/api/checkpoint/skills').then((d) => setSkills(d.skills || [])).catch(() => undefined)
      }, [])

      const runGenerate = useCallback(async (overrides) => {
        setBusy(true); setErr('')
        try {
          const payload = {
            mode: overrides?.mode ?? mode,
            ...(overrides?.title ?? title ? { title: overrides?.title ?? title } : {}),
            ...(overrides?.topicIds ? { topicIds: overrides.topicIds } : topicId ? { topicIds: [topicId] } : {}),
            ...(overrides?.reviewUnitId ? { reviewUnitId: overrides.reviewUnitId } : reviewUnitId ? { reviewUnitId } : {}),
            limit: Number(limit) || 8,
            outputBase: outputBase.trim() || 'checkpoint/sheets/review-sheet',
            includeAnswers: true,
          }
          const res = await postJson('/api/checkpoint/sheet', payload)
          setSheet(res)
        } catch (cause) {
          setErr(String(cause && cause.message ? cause.message : cause))
        } finally {
          setBusy(false)
        }
      }, [mode, title, topicId, reviewUnitId, limit, outputBase])

      useEffect(() => {
        if (!pendingSheet) return
        if (pendingSheet.topicIds && pendingSheet.topicIds[0]) setTopicId(pendingSheet.topicIds[0])
        if (pendingSheet.reviewUnitId) setReviewUnitId(pendingSheet.reviewUnitId)
        if (pendingSheet.title) setTitle(pendingSheet.title)
        runGenerate(pendingSheet)
        onClearPending()
      }, [pendingSheet, runGenerate, onClearPending])

      return h('div', null,
        h('div', { style: S.card },
          h('div', { style: { fontWeight: 600, marginBottom: 8 } }, '生成可打印针对性复习卷（Markdown + A4 HTML）'),
          h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 } },
            h('select', { 'aria-label': '选题策略', value: mode, onChange: (e) => setMode(e.target.value), style: S.select },
              h('option', { value: 'weak_first' }, '薄弱优先（含前置根因）'),
              h('option', { value: 'mistakes_only' }, '仅历史错题'),
              h('option', { value: 'unpracticed' }, '仅未练题'),
              h('option', { value: 'all' }, '全部匹配题'),
            ),
            h('select', { 'aria-label': '限定知识点', value: topicId, onChange: (e) => { setTopicId(e.target.value); if (e.target.value) setReviewUnitId('') }, style: S.select },
              h('option', { value: '' }, '不限知识点'),
              ...topics.map((t) => h('option', { key: t.topicId, value: t.topicId }, `${t.title} (${t.topicId})`))),
            reviewUnits.length > 0
              ? h('select', { 'aria-label': '限定复习专题', value: reviewUnitId, onChange: (e) => { setReviewUnitId(e.target.value); if (e.target.value) setTopicId('') }, style: S.select },
                  h('option', { value: '' }, '不限专题轴'),
                  ...reviewUnits.map((u) => h('option', { key: u.id, value: u.id }, u.title)))
              : null,
          ),
          h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
            h('input', {
              'aria-label': '复习卷标题',
              placeholder: '自定义标题（可选）',
              value: title,
              onChange: (e) => setTitle(e.target.value),
              style: { ...S.input, width: 180 },
            }),
            h('input', {
              'aria-label': '输出路径前缀',
              value: outputBase,
              onChange: (e) => setOutputBase(e.target.value),
              style: { ...S.input, width: 210 },
            }),
            h('input', {
              'aria-label': '题数上限',
              value: limit,
              onChange: (e) => setLimit(e.target.value),
              style: { ...S.input, width: 56 },
            }),
            h('button', { onClick: () => runGenerate(), disabled: busy, style: S.btnPrimary },
              busy ? '生成中…' : '生成并保存复习卷'),
          ),
          err ? h('div', { style: { ...S.hint, color: 'var(--dsw-alias-state-error-primary, #dc2626)', marginTop: 6 } }, err) : null,
        ),

        sheet
          ? h('div', { style: S.card },
              h('div', { style: { ...S.toolbar, marginBottom: 8 } },
                h('span', { style: { fontWeight: 600 } }, `${sheet.title}（${sheet.itemCount} 题）`),
                h('code', { style: S.code }, `${sheet.markdownPath} · ${sheet.htmlPath}`),
                h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 4 } },
                  h('button', { onClick: () => setPreviewMode('html'), style: previewMode === 'html' ? S.btnPrimary : S.btn }, 'A4 打印预览'),
                  h('button', { onClick: () => setPreviewMode('md'), style: previewMode === 'md' ? S.btnPrimary : S.btn }, 'Markdown'),
                ),
              ),
              previewMode === 'html'
                ? h('iframe', {
                    title: 'A4 复习卷预览',
                    sandbox: '',
                    srcDoc: sheet.html,
                    style: {
                      width: '100%', height: 340, border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.28))',
                      borderRadius: 8, background: '#ffffff',
                    },
                  })
                : h('pre', {
                    style: {
                      ...S.code, whiteSpace: 'pre-wrap', maxHeight: 320, overflow: 'auto',
                      padding: 10, borderRadius: 8, background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.06))',
                    },
                  }, sheet.markdown),
            )
          : null,

        h('div', { style: { fontWeight: 600, margin: '14px 0 8px' } }, `随包技能（${skills.length}）`),
        ...skills.map((skill) => h('div', { key: skill.name, style: S.card },
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'baseline' } },
            h('span', { style: { fontWeight: 600 } }, skill.name),
            h('span', { style: { ...S.code, marginLeft: 'auto' } }, `${skill.files} 个文件`),
          ),
          h('div', { style: { ...S.hint, marginTop: 3 } }, skill.description),
          skill.whenToUse ? h('div', { style: { ...S.hint, marginTop: 3, fontSize: 11.5 } }, `适用：${skill.whenToUse}`) : null,
        )),
      )
    }

    // ------------------------------------------------------------ Shell

    function CheckpointIcon(props) {
      const size = (props && props.size) || 16
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
        h('circle', { cx: 8, cy: 8, r: 6 }),
        h('path', { d: 'M5.4 8.2l1.8 1.8 3.6-3.8' }),
      )
    }

    const TABS = [
      { id: 'overview', label: '概览' },
      { id: 'heatmap', label: '知识热力树' },
      { id: 'items', label: '题库与作答' },
      { id: 'export', label: '导出与技能' },
    ]

    function initialTab() {
      try {
        const hash = typeof window !== 'undefined' && window.location ? window.location.hash.replace(/^#/, '') : ''
        if (TABS.some((t) => t.id === hash)) return hash
      } catch {
        // Ignore restricted location access.
      }
      return 'overview'
    }

    function CheckpointPanel() {
      const [tab, setTab] = useState(initialTab)
      const [status, setStatus] = useState('loading')
      const [state, setState] = useState(null)
      const [error, setError] = useState('')
      const [tick, setTick] = useState(0)
      const [pendingSheet, setPendingSheet] = useState(null)

      const reload = useCallback(() => setTick((v) => v + 1), [])

      useEffect(() => {
        let alive = true
        setStatus('loading')
        api('/api/checkpoint/state')
          .then((data) => { if (alive) { setState(data); setStatus('ready'); setError('') } })
          .catch((err) => { if (alive) { setStatus('failed'); setError(String(err && err.message ? err.message : err)) } })
        return () => { alive = false }
      }, [tick])

      const triggerTopicSheet = useCallback((topicIds, title) => {
        setPendingSheet({ topicIds, title, mode: 'weak_first' })
        setTab('export')
      }, [])

      const triggerReviewUnitSheet = useCallback((reviewUnitId, title) => {
        setPendingSheet({ reviewUnitId, title, mode: 'weak_first' })
        setTab('export')
      }, [])

      const clearPending = useCallback(() => setPendingSheet(null), [])

      return h('div', { style: S.wrap },
        h('style', null, '@keyframes checkpoint-spin{to{transform:rotate(360deg)}}'),
        h('div', { style: S.head },
          h('div', { style: S.title },
            h(CheckpointIcon, { size: 16 }),
            h('span', null, '知新 知识诊断'),
            h('span', { style: S.badgeMuted }, 'Checkpoint'),
          ),
          h('div', { style: S.tabs }, ...TABS.map((item) => h('button', {
            key: item.id,
            onClick: () => setTab(item.id),
            style: item.id === tab ? { ...S.tab, ...S.tabOn } : S.tab,
          }, item.label))),
        ),
        h('div', { style: S.body },
          status === 'loading' && !state ? h(Loading, { label: '读取知识诊断与掌握数据…' }) : null,
          status === 'failed' ? h(Failure, { message: error, onRetry: reload }) : null,
          state && tab === 'overview' ? h(OverviewTab, { state, onReload: reload, onGenerateForTopic: triggerTopicSheet }) : null,
          state && tab === 'heatmap' ? h(HeatmapTab, { state, onGenerateForTopic: triggerTopicSheet, onGenerateForReviewUnit: triggerReviewUnitSheet }) : null,
          state && tab === 'items' ? h(ItemsTab, { state, onReload: reload }) : null,
          state && tab === 'export' ? h(ExportSkillsTab, { state, pendingSheet, onClearPending: clearPending }) : null,
        ),
      )
    }

    function apply(ctx) {
      ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 44,
        label: '知新 知识诊断',
      }, CheckpointIcon)), 'checkpoint: sidebar entry')

      ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
      }, CheckpointPanel)), 'checkpoint: main panel')
    }

    exports.apply = apply
    exports.inject = ['slots']
    return module.exports
  },
})
