/**
 * Checkpoint (知新 知识诊断) 4-tab browser panel mounted in DSH left sidebar.
 *
 * Plain CJS bundle loaded via `window.__ModuleLoader__.load({ id, factory })`
 * using platform `react` (`React.createElement`) with zero bundler lock-in.
 * Registers on `sidebar.panellist` (`id: 'checkpoint'`) and `main` (`key: 'checkpoint'`).
 *
 * Design system: Editorial Academic Workbench (书院学术工作台), adapting natively
 * to EduWork `--dsw-*` tokens in ECNU Liwa Crimson / DSH Blue across Light & Dark.
 *
 * Tabs:
 *   - 概览: curriculum stats, mastery distribution bar, mistake causes, weakest Top 10
 *   - 知识热力树: native segmented dual-axis switcher, clean left-accented topic cards,
 *                 expandable inline Concept Diagnostic Drawer with jump-to-practice
 *   - 题库与作答: clickable A/B/C/D choice rows, instant misconception attribution callout,
 *                 and live post-attempt mastery delta display
 *   - 导出与技能: elevated A4 paper-on-desk review sheet preview + bundled skills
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

    // ------------------------------------------------------------ Design Tokens & Scoped CSS

    const BRAND = 'var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #9b1c31))'
    const BRAND_HOVER = 'var(--dsw-alias-button-primary-hover, #831628)'
    const BRAND_FG = 'var(--dsw-alias-label-primary-inverted, #ffffff)'
    const GHOST_ACTIVE_BG = 'var(--dsw-alias-button-ghost-active-fill, color-mix(in srgb, var(--dsw-alias-brand-primary, #9b1c31) 10%, transparent))'
    const GHOST_ACTIVE_BORDER = 'var(--dsw-alias-button-ghost-active-border, var(--dsw-alias-brand-primary, #9b1c31))'
    const FONT_SANS = 'var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Helvetica Neue", sans-serif)'
    const FONT_MONO = 'var(--dsw-font-markdown-code-font-family, var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace))'

    const SCOPED_CSS = `
@keyframes checkpoint-spin { to { transform: rotate(360deg); } }
.cp-root { font-family: ${FONT_SANS}; color: var(--dsw-alias-label-primary, inherit); }
.cp-btn { transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, box-shadow 140ms ease; }
.cp-btn:hover:not(:disabled) { border-color: var(--dsw-alias-border-l2, rgba(128,128,128,.38)); background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.1)); }
.cp-btn:focus-visible, .cp-input:focus-visible, .cp-select:focus-visible, .cp-row-btn:focus-visible, .cp-choice:focus-visible {
  outline: 2px solid ${GHOST_ACTIVE_BORDER}; outline-offset: 1px;
}
.cp-btn-primary { transition: background-color 140ms ease, opacity 140ms ease; }
.cp-btn-primary:hover:not(:disabled) { background: ${BRAND_HOVER} !important; }
.cp-row-btn { transition: border-color 150ms ease, background-color 150ms ease, box-shadow 150ms ease; }
.cp-row-btn:hover { border-color: var(--dsw-alias-border-l2, rgba(128,128,128,.35)); }
.cp-choice { transition: border-color 140ms ease, background-color 140ms ease; }
.cp-choice:hover { border-color: var(--dsw-alias-border-l2, rgba(128,128,128,.38)); background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.08)); }
.cp-tabular { font-variant-numeric: tabular-nums; }
`

    const STATUS_META = {
      mastered: { label: '已掌握', color: 'var(--dsw-alias-state-success-primary, #10b981)', bg: 'rgba(16,185,129,.12)', border: 'rgba(16,185,129,.32)' },
      needs_review: { label: '待巩固', color: 'var(--dsw-alias-state-warn-primary, #d97706)', bg: 'rgba(217,119,6,.12)', border: 'rgba(217,119,6,.32)' },
      weak: { label: '薄弱', color: 'var(--dsw-alias-state-error-primary, #dc2626)', bg: 'rgba(220,38,38,.12)', border: 'rgba(220,38,38,.34)' },
      unpracticed: { label: '未练', color: 'var(--dsw-alias-label-secondary, #64748b)', bg: 'var(--dsw-alias-bg-layer-2, rgba(100,116,139,.12))', border: 'var(--dsw-alias-border-l2, rgba(100,116,139,.28))' },
    }

    const CAUSE_LABELS = {
      concept: '概念误解',
      method: '方法策略',
      calculation: '运算失误',
      reading: '审题偏差',
    }

    const SELF_CHECK_CHOICES = [
      { key: 'A', title: '独立做对 · 思路清晰完整', sub: '记录为掌握正向证据，提升知识点掌握度', correct: true, cause: '' },
      { key: 'B', title: '概念或定义混淆导致出错', sub: '归因「概念误解」，建议标定对应前置概念', correct: false, cause: 'concept' },
      { key: 'C', title: '解题方法或关键前置步骤卡壳', sub: '归因「方法策略」，定位卡壳前置知识点', correct: false, cause: 'method' },
      { key: 'D', title: '运算符号或审题细节偏差', sub: '归因「运算失误 / 审题偏差」，核对推导边界', correct: false, cause: 'calculation' },
    ]

    const S = {
      wrap: {
        display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0,
        fontSize: 13, color: 'var(--dsw-alias-label-primary, inherit)',
        background: 'var(--dsw-alias-bg-base, transparent)',
        fontFamily: FONT_SANS,
      },
      head: {
        display: 'flex', alignItems: 'center', gap: 10, padding: '11px 18px', flexWrap: 'wrap',
        borderBottom: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.2))', flexShrink: 0,
      },
      title: { fontSize: 14, fontWeight: 650, display: 'flex', alignItems: 'center', gap: 8 },
      badgeMuted: {
        fontSize: 11, fontWeight: 500, padding: '2px 8px', borderRadius: 99,
        background: 'var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.12))',
        color: 'var(--dsw-alias-label-secondary, inherit)',
        border: '1px solid var(--dsw-alias-border-l1, transparent)',
        fontVariantNumeric: 'tabular-nums',
      },
      tabs: {
        display: 'flex', gap: 2, marginLeft: 'auto',
        background: 'var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.1))',
        border: '1px solid var(--dsw-alias-border-l1, transparent)',
        padding: 3, borderRadius: 'var(--dsw-radius-md, 10px)',
      },
      tab: {
        border: '1px solid transparent', background: 'transparent', cursor: 'pointer', fontSize: 12.5,
        padding: '5px 12px', borderRadius: 7, color: 'var(--dsw-alias-label-secondary, inherit)',
        fontWeight: 500,
      },
      tabOn: {
        background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.18))',
        color: 'var(--dsw-alias-label-primary, inherit)',
        border: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.2))',
        fontWeight: 600, boxShadow: 'var(--dsw-elevation-soft, 0 1px 2px rgba(0,0,0,.1))',
      },
      segTrack: {
        display: 'inline-flex', gap: 2, padding: 3, borderRadius: 'var(--dsw-radius-md, 10px)',
        background: 'var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.12))',
        border: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.18))',
      },
      segBtn: (active) => ({
        border: active ? '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.24))' : '1px solid transparent',
        background: active ? 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.2))' : 'transparent',
        color: active ? 'var(--dsw-alias-label-primary, inherit)' : 'var(--dsw-alias-label-secondary, inherit)',
        boxShadow: active ? 'var(--dsw-elevation-soft, 0 1px 2px rgba(0,0,0,.09))' : 'none',
        cursor: 'pointer', fontSize: 12, fontWeight: active ? 650 : 500,
        padding: '4px 12px', borderRadius: 7, whiteSpace: 'nowrap',
      }),
      body: { overflow: 'auto', padding: '16px 20px 30px', minHeight: 0, flex: 1 },
      toolbar: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 },
      btn: {
        border: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.26))',
        background: 'var(--dsw-alias-bg-layer-1, transparent)',
        cursor: 'pointer', fontSize: 12, fontWeight: 500, padding: '5px 11px',
        borderRadius: 'var(--dsw-radius-md, 8px)', color: 'var(--dsw-alias-label-primary, inherit)',
      },
      btnPrimary: {
        border: '1px solid transparent', background: BRAND, color: BRAND_FG,
        cursor: 'pointer', fontSize: 12, fontWeight: 600, padding: '5px 12px',
        borderRadius: 'var(--dsw-radius-md, 8px)',
      },
      btnGhostActive: {
        border: `1px solid ${GHOST_ACTIVE_BORDER}`,
        background: GHOST_ACTIVE_BG,
        color: 'var(--dsw-alias-label-primary, inherit)',
        cursor: 'pointer', fontSize: 12, fontWeight: 600, padding: '4px 10px',
        borderRadius: 'var(--dsw-radius-md, 8px)',
      },
      hint: { color: 'var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit))', fontSize: 12, lineHeight: 1.55 },
      card: {
        borderTop: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.22))',
        borderRight: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.22))',
        borderBottom: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.22))',
        borderLeft: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.22))',
        borderRadius: 'var(--dsw-radius-md, 10px)', padding: '12px 14px', marginBottom: 10,
        background: 'var(--dsw-alias-bg-layer-1, transparent)',
        boxShadow: 'var(--dsw-elevation-soft, 0 1px 2px rgba(0,0,0,.04))',
      },
      well: {
        border: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.18))',
        borderRadius: 'var(--dsw-radius-md, 10px)', padding: '11px 13px', marginBottom: 10,
        background: 'var(--dsw-alias-card-fill, var(--dsw-alias-bg-layer-2, rgba(128,128,128,.06)))',
      },
      code: {
        fontFamily: FONT_MONO, fontSize: 11.5, fontVariantNumeric: 'tabular-nums',
        color: 'var(--dsw-alias-label-secondary, inherit)',
      },
      select: {
        fontSize: 12, padding: '5px 9px', borderRadius: 8, maxWidth: 340,
        border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.3))',
        background: 'var(--dsw-specific-input-major, var(--dsw-alias-bg-layer-1, transparent))',
        color: 'var(--dsw-alias-label-primary, inherit)',
      },
      input: {
        fontSize: 12, padding: '5px 9px', borderRadius: 8, boxSizing: 'border-box',
        border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.3))',
        background: 'var(--dsw-specific-input-major, var(--dsw-alias-bg-layer-1, transparent))',
        color: 'var(--dsw-alias-label-primary, inherit)', outline: 'none',
      },
      stat: { display: 'flex', gap: 18, flexWrap: 'wrap', marginBottom: 12, alignItems: 'flex-start' },
      statNum: { fontSize: 18, fontWeight: 650, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums' },
      statLabel: { color: 'var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit))', fontSize: 11.5, marginTop: 2 },
      pill: (status) => {
        const m = STATUS_META[status] || STATUS_META.unpracticed
        return {
          display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 600,
          padding: '2px 8px', borderRadius: 99, background: m.bg, color: m.color,
          border: `1px solid ${m.border}`, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
        }
      },
    }

    function Loading(props) {
      return h('div', { style: { ...S.hint, display: 'flex', alignItems: 'center', gap: 8, padding: '12px 0' } },
        h('span', {
          style: {
            width: 12, height: 12, borderRadius: 6, border: '1.5px solid var(--dsw-alias-border-l2, rgba(128,128,128,.35))',
            borderTopColor: BRAND, animation: 'checkpoint-spin .7s linear infinite', display: 'inline-block',
          },
        }),
        props.label || '读取中…')
    }

    function Failure(props) {
      return h('div', {
        style: {
          ...S.card,
          borderTop: '1px solid rgba(220,38,38,.42)',
          borderRight: '1px solid rgba(220,38,38,.42)',
          borderBottom: '1px solid rgba(220,38,38,.42)',
          borderLeft: '3.5px solid rgba(220,38,38,.72)',
          background: 'rgba(220,38,38,.06)',
        },
      },
        h('div', { style: { fontWeight: 600, marginBottom: 3 } }, '读取失败'),
        h('div', { style: { ...S.hint, color: 'inherit' } }, props.message),
        props.onRetry ? h('button', { className: 'cp-btn', onClick: props.onRetry, style: { ...S.btn, marginTop: 8 } }, '重试') : null)
    }

    function Stat(props) {
      return h('div', { style: { minWidth: 68 } },
        h('div', { className: 'cp-tabular', style: { ...S.statNum, ...(props.color ? { color: props.color } : {}) } }, String(props.value)),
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
          width: props.width || 100, height: 6, borderRadius: 99,
          background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.18))',
          overflow: 'hidden', flexShrink: 0,
        },
      }, h('div', { style: { width: `${pct}%`, height: '100%', background: color, borderRadius: 99, transition: 'width 200ms ease' } }))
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

      return h('div', { style: S.well },
        h('div', { style: { ...S.toolbar, marginBottom: err ? 6 : 0 } },
          h('span', { style: { fontWeight: 600, fontSize: 12.5 } }, '加载开放课程大纲'),
          h('select', { className: 'cp-select', 'aria-label': '选择课程大纲', value: source, onChange: (e) => setSource(e.target.value), style: S.select },
            ...options.map((opt) => h('option', { key: opt.value, value: opt.value }, opt.label))),
          h('button', {
            className: 'cp-btn-primary',
            onClick: load,
            disabled: busy,
            style: { ...S.btnPrimary, opacity: busy ? 0.6 : 1 },
          }, busy ? '加载中…' : '加载大纲'),
        ),
        err ? h('div', { style: { ...S.hint, color: 'var(--dsw-alias-state-error-primary, #dc2626)' } }, err) : null,
      )
    }

    // ------------------------------------------------------------ Tab 1: 概览

    function OverviewTab(props) {
      const { state, onReload, onGenerateForTopic, onPracticeTopic } = props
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
              h('div', { style: { ...S.toolbar, marginBottom: 10 } },
                h('span', { style: { fontWeight: 650, fontSize: 14.5 } }, diag.curriculumTitle),
                diag.subject ? h('span', { style: S.badgeMuted }, diag.subject) : null,
                h('button', { className: 'cp-btn', onClick: onReload, style: { ...S.btn, marginLeft: 'auto' } }, '刷新'),
              ),
              h('div', { style: { ...S.card, padding: '14px 16px' } },
                h('div', { style: S.stat },
                  h(Stat, { value: `${sum.masteryPct}%`, label: '综合掌握度', color: BRAND }),
                  h(Stat, { value: sum.mastered, label: '已掌握', color: STATUS_META.mastered.color }),
                  h(Stat, { value: sum.needsReview, label: '待巩固', color: STATUS_META.needs_review.color }),
                  h(Stat, { value: sum.weak, label: '薄弱', color: STATUS_META.weak.color }),
                  h(Stat, { value: sum.unpracticed, label: '未练', color: STATUS_META.unpracticed.color }),
                  h(Stat, { value: `${sum.totalItems} 题 / ${sum.totalAttempts} 次`, label: '题库与作答' }),
                ),
                h('div', {
                  'aria-label': '掌握分布条',
                  style: {
                    display: 'flex', height: 9, borderRadius: 99, overflow: 'hidden', gap: 2,
                    marginBottom: 12, background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.16))',
                  },
                },
                  sum.mastered > 0 ? h('div', { style: { width: `${(sum.mastered / total) * 100}%`, background: STATUS_META.mastered.color, borderRadius: 99 } }) : null,
                  sum.needsReview > 0 ? h('div', { style: { width: `${(sum.needsReview / total) * 100}%`, background: STATUS_META.needs_review.color, borderRadius: 99 } }) : null,
                  sum.weak > 0 ? h('div', { style: { width: `${(sum.weak / total) * 100}%`, background: STATUS_META.weak.color, borderRadius: 99 } }) : null,
                  sum.unpracticed > 0 ? h('div', { style: { width: `${(sum.unpracticed / total) * 100}%`, background: 'var(--dsw-alias-border-l2, rgba(128,128,128,.35))', borderRadius: 99 } }) : null,
                ),
                h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
                  h('span', { style: { fontWeight: 600, fontSize: 12, color: 'var(--dsw-alias-label-secondary, inherit)' } }, '错因分布'),
                  ...Object.entries(CAUSE_LABELS).map(([k, label]) => h('span', { key: k, style: S.badgeMuted },
                    `${label}：${(sum.mistakeCauses && sum.mistakeCauses[k]) || 0}`)),
                ),
              ),

              h('div', { style: { fontWeight: 650, margin: '14px 0 8px' } }, `薄弱与优先补强 Top ${ranked.length}`),
              ranked.length === 0
                ? h('div', { style: S.card }, h('div', { style: S.hint }, '当前无薄弱或待巩固知识点；可在「题库与作答」页签录入练习与错因。'))
                : h('div', null, ...ranked.map((t, idx) => {
                    const accent = STATUS_META[t.status]?.color || STATUS_META.unpracticed.color
                    return h('div', {
                      key: t.topicId,
                      style: { ...S.card, borderLeft: `3.5px solid ${accent}` },
                    },
                      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 5, flexWrap: 'wrap' } },
                        h('span', {
                          className: 'cp-tabular',
                          style: {
                            fontWeight: 700, fontSize: 11.5, padding: '1px 7px', borderRadius: 6,
                            background: GHOST_ACTIVE_BG, color: 'var(--dsw-alias-label-primary, inherit)',
                            border: `1px solid ${GHOST_ACTIVE_BORDER}`,
                          },
                        }, `#${idx + 1}`),
                        h('span', { style: S.pill(t.status) }, STATUS_META[t.status]?.label || t.status),
                        h('span', { style: { fontWeight: 650 } }, t.title),
                        h('code', { style: S.code }, t.topicId),
                        h('div', { style: { marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                          h('span', { className: 'cp-tabular', style: S.code }, `优先级 ${t.remediationPriority}`),
                          h('button', {
                            className: 'cp-btn',
                            onClick: () => onPracticeTopic(t.topicId),
                            style: { ...S.btn, padding: '3px 9px', fontSize: 11.5 },
                          }, '立即针对练习 →'),
                          h('button', {
                            className: 'cp-btn',
                            onClick: () => onGenerateForTopic([t.topicId], `${t.title} 补强复习卷`),
                            style: { ...S.btn, padding: '3px 9px', fontSize: 11.5 },
                          }, '生成补强卷'),
                        ),
                      ),
                      h('div', { style: S.hint }, t.reason),
                      h('div', { className: 'cp-tabular', style: { display: 'flex', gap: 12, marginTop: 6, fontSize: 11.5, color: 'var(--dsw-alias-label-secondary, inherit)', flexWrap: 'wrap' } },
                        h('span', null, `直接作答：${t.testedCount} 次`),
                        h('span', null, `薄弱步骤归因：${t.defectCount} 次`),
                        t.downstreamImpactCount > 0 ? h('span', { style: { color: 'var(--dsw-alias-state-warn-primary, #d97706)', fontWeight: 600 } }, `影响下游 ${t.downstreamImpactCount} 个知识点`) : null,
                      ),
                    )
                  })),
            ),
      )
    }

    // ------------------------------------------------------------ Tab 2: 知识热力树 + Concept Diagnostic Drawer

    function ConceptDiagnosticDrawer(props) {
      const { topic, topicMap, attempts, onPracticeTopic, onGenerateForTopic } = props
      const relatedAttempts = useMemo(() => {
        return (attempts || []).filter((a) =>
          (a.defectTopicIds || []).includes(topic.topicId) || (a.testedTopicIds || []).includes(topic.topicId),
        ).slice(-5).reverse()
      }, [attempts, topic.topicId])

      const prereqs = topic.prerequisites || []
      const dependents = topic.dependents || []

      return h('div', {
        'data-testid': `concept-drawer-${topic.topicId}`,
        style: {
          marginTop: 10, paddingTop: 10,
          borderTop: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.2))',
        },
      },
        // Reason callout
        topic.reason
          ? h('div', {
              style: {
                padding: '8px 10px', borderRadius: 8, marginBottom: 10, fontSize: 12, lineHeight: 1.55,
                background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.07))',
                border: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.16))',
              },
            }, h('strong', null, '诊断归因：'), topic.reason)
          : null,

        // Prerequisites & Downstream impact grid
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginBottom: 10 } },
          h('div', {
            style: {
              padding: '8px 10px', borderRadius: 8,
              background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.05))',
              border: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.14))',
            },
          },
            h('div', { style: { fontSize: 11.5, fontWeight: 600, color: 'var(--dsw-alias-label-secondary, inherit)', marginBottom: 6 } },
              `前置先修依赖（${prereqs.length}）`),
            prereqs.length === 0
              ? h('div', { style: S.hint }, '基础起始知识点，无先修前置。')
              : h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 5 } },
                  ...prereqs.map((pid) => {
                    const p = topicMap.get(pid)
                    const st = p ? p.status : 'unpracticed'
                    return h('span', { key: pid, style: S.pill(st) }, p ? `${p.title} (${p.masteryScore}%)` : pid)
                  })),
          ),
          h('div', {
            style: {
              padding: '8px 10px', borderRadius: 8,
              background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.05))',
              border: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.14))',
            },
          },
            h('div', { style: { fontSize: 11.5, fontWeight: 600, color: 'var(--dsw-alias-label-secondary, inherit)', marginBottom: 6 } },
              `下游波及范围（影响 ${topic.downstreamImpactCount || dependents.length} 个后续知识点）`),
            dependents.length === 0
              ? h('div', { style: S.hint }, '当前为末端综合知识点。')
              : h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 5 } },
                  ...dependents.slice(0, 6).map((did) => {
                    const d = topicMap.get(did)
                    return h('span', { key: did, style: S.badgeMuted }, d ? d.title : did)
                  })),
          ),
        ),

        // Recorded misconceptions / attempt history
        h('div', { style: { marginBottom: 10 } },
          h('div', { style: { fontSize: 11.5, fontWeight: 600, color: 'var(--dsw-alias-label-secondary, inherit)', marginBottom: 5 } },
            `已记录错因与作答轨迹（最近 ${relatedAttempts.length} 条）`),
          relatedAttempts.length === 0
            ? h('div', { style: S.hint }, '尚无该知识点的直接作答或薄弱归因记录，可点击下方按钮立即针对练习。')
            : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
                ...relatedAttempts.map((att) => {
                  const isDefectHit = (att.defectTopicIds || []).includes(topic.topicId)
                  return h('div', {
                    key: att.id,
                    style: {
                      display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
                      padding: '5px 9px', borderRadius: 7, fontSize: 11.5,
                      background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.06))',
                    },
                  },
                    h('span', { style: S.pill(att.correct ? 'mastered' : 'weak') }, att.correct ? '做对' : (isDefectHit ? '根因归因' : '做错')),
                    h('code', { style: S.code }, att.itemId),
                    att.mistakeCause ? h('span', { style: S.badgeMuted }, CAUSE_LABELS[att.mistakeCause] || att.mistakeCause) : null,
                    att.note ? h('span', { style: { color: 'var(--dsw-alias-label-primary, inherit)' } }, att.note) : null,
                    h('span', { className: 'cp-tabular', style: { ...S.hint, marginLeft: 'auto', fontSize: 11 } }, att.date || ''),
                  )
                })),
        ),

        // Action strip
        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
          h('button', {
            className: 'cp-btn-primary',
            onClick: (e) => { e.stopPropagation(); onPracticeTopic(topic.topicId) },
            style: S.btnPrimary,
          }, '立即针对练习 →'),
          h('button', {
            className: 'cp-btn',
            onClick: (e) => { e.stopPropagation(); onGenerateForTopic([topic.topicId], `${topic.title} 针对性复习卷`) },
            style: S.btn,
          }, '生成复习卷'),
        ),
      )
    }

    function HeatmapTab(props) {
      const { state, onGenerateForTopic, onGenerateForReviewUnit, onPracticeTopic } = props
      const diag = state.diagnosis || {}
      const chapters = diag.chapters || []
      const topics = diag.topics || []
      const attempts = (state.store && state.store.attempts) || []
      const topicMap = useMemo(() => new Map(topics.map((t) => [t.topicId, t])), [topics])
      const [axisMode, setAxisMode] = useState('syllabus')
      const [collapsed, setCollapsed] = useState({})
      const [expandedTopicId, setExpandedTopicId] = useState('')

      if (!diag.curriculumTitle) {
        return h('div', { style: S.card }, h('div', { style: S.hint }, '请先在「概览」页签加载课程大纲。'))
      }

      const toggleChapter = (id) => setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }))
      const toggleDrawer = (tid) => setExpandedTopicId((cur) => (cur === tid ? '' : tid))

      const renderTopicRow = (t) => {
        const meta = STATUS_META[t.status] || STATUS_META.unpracticed
        const isOpen = expandedTopicId === t.topicId
        const edgeBorder = isOpen ? `1px solid ${GHOST_ACTIVE_BORDER}` : '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.22))'
        return h('div', {
          key: t.topicId,
          className: 'cp-row-btn',
          style: {
            padding: '10px 12px',
            marginBottom: 7,
            borderRadius: 'var(--dsw-radius-md, 10px)',
            borderTop: edgeBorder,
            borderRight: edgeBorder,
            borderBottom: edgeBorder,
            borderLeft: `3.5px solid ${meta.color}`,
            background: 'var(--dsw-alias-bg-layer-1, transparent)',
            boxShadow: 'var(--dsw-elevation-soft, 0 1px 2px rgba(0,0,0,.04))',
          },
        },
          h('div', {
            role: 'button',
            tabIndex: 0,
            'aria-expanded': isOpen,
            onClick: () => toggleDrawer(t.topicId),
            onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleDrawer(t.topicId) } },
            style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', cursor: 'pointer' },
          },
            h('span', { style: S.pill(t.status) }, meta.label),
            h('div', { style: { minWidth: 165, flex: 1 } },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' } },
                h('span', { style: { fontWeight: 650, fontSize: 13 } }, t.title),
                h('code', { style: S.code }, t.topicId),
              ),
              h('div', { className: 'cp-tabular', style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary, inherit)', marginTop: 2 } },
                [
                  t.prerequisites.length > 0 ? `前置：${t.prerequisites.join(', ')}` : '基础起始点',
                  t.downstreamImpactCount > 0 ? `下游影响：${t.downstreamImpactCount}` : '',
                  t.defectCount > 0 ? `薄弱归因：${t.defectCount}` : '',
                ].filter(Boolean).join(' · ')),
            ),
            h(MasteryBar, { pct: t.masteryScore, status: t.status, width: 92 }),
            h('span', { className: 'cp-tabular', style: { ...S.code, width: 36, textAlign: 'right', fontWeight: 600 } }, `${t.masteryScore}%`),
            h('button', {
              className: 'cp-btn',
              onClick: (e) => { e.stopPropagation(); onGenerateForTopic([t.topicId], `${t.title} 针对性复习卷`) },
              style: { ...S.btn, padding: '3px 9px', fontSize: 11.5 },
            }, '生成复习卷'),
            h('span', {
              'aria-hidden': 'true',
              style: { fontSize: 13, color: 'var(--dsw-alias-label-secondary, inherit)', width: 14, textAlign: 'center', lineHeight: 1 },
            }, isOpen ? '▴' : '▾'),
          ),
          isOpen
            ? h(ConceptDiagnosticDrawer, {
                topic: t,
                topicMap,
                attempts,
                onPracticeTopic,
                onGenerateForTopic,
              })
            : null,
        )
      }

      return h('div', null,
        h('div', { style: S.toolbar },
          h('div', null,
            h('div', { style: { fontWeight: 650, fontSize: 14 } }, `${diag.curriculumTitle} · 掌握热力视图`),
            h('div', { style: S.hint }, '点击任意知识点展开前置依赖、错因轨迹与一键针对练习'),
          ),
          diag.reviewAxis
            ? h('div', {
                role: 'group',
                'aria-label': '复习视图切换',
                style: { ...S.segTrack, marginLeft: 'auto' },
              },
                h('button', {
                  type: 'button',
                  'aria-pressed': axisMode === 'syllabus',
                  onClick: () => setAxisMode('syllabus'),
                  style: S.segBtn(axisMode === 'syllabus'),
                }, '主课程大纲轴'),
                h('button', {
                  type: 'button',
                  'aria-pressed': axisMode === 'review',
                  onClick: () => setAxisMode('review'),
                  style: S.segBtn(axisMode === 'review'),
                }, diag.reviewAxis.title || '专题复习轴'),
              )
            : null,
        ),

        axisMode === 'review' && diag.reviewAxis
          ? h('div', null, ...(diag.reviewAxis.units || []).map((unit) => h('div', { key: unit.id, style: S.card },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' } },
                h('span', { style: { fontWeight: 650, fontSize: 13.5 } }, unit.title),
                h(MasteryBar, { pct: unit.masteryPct, width: 110 }),
                h('span', { className: 'cp-tabular', style: { ...S.code, fontWeight: 600 } }, `${unit.masteryPct}%`),
                h('span', { className: 'cp-tabular', style: S.hint }, `薄弱 ${unit.weak} · 待巩固 ${unit.needsReview} · 掌握 ${unit.mastered}`),
                h('button', {
                  className: 'cp-btn-primary',
                  onClick: () => onGenerateForReviewUnit(unit.id, `${unit.title} 复习卷`),
                  style: { ...S.btnPrimary, marginLeft: 'auto', padding: '4px 10px' },
                }, '一键生成专题卷'),
              ),
              unit.description ? h('div', { style: { ...S.hint, marginBottom: 10 } }, unit.description) : null,
              h('div', null,
                ...(unit.topicIds || []).map((tid) => {
                  const t = topicMap.get(tid)
                  return t ? renderTopicRow(t) : null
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
                  onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleChapter(ch.id) } },
                  style: { display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', flexWrap: 'wrap' },
                },
                  h('span', { style: { fontFamily: FONT_MONO, fontWeight: 700, width: 14, color: 'var(--dsw-alias-label-secondary, inherit)' } }, isCollapsed ? '+' : '-'),
                  h('span', { style: { fontWeight: 650, fontSize: 13.5 } }, ch.title),
                  h(MasteryBar, { pct: ch.masteryPct, width: 106 }),
                  h('span', { className: 'cp-tabular', style: { ...S.code, fontWeight: 600 } }, `${ch.masteryPct}%`),
                  h('span', { className: 'cp-tabular', style: S.hint }, `掌握 ${ch.mastered} · 待巩固 ${ch.needsReview} · 薄弱 ${ch.weak} · 未练 ${ch.unpracticed}`),
                ),
                !isCollapsed
                  ? h('div', { style: { marginTop: 12, paddingLeft: 12, borderLeft: '2px solid var(--dsw-alias-border-l1, rgba(128,128,128,.2))' } },
                      ...(ch.sections || []).map((sec) => h('div', { key: sec.id, style: { marginBottom: 12 } },
                        h('div', { className: 'cp-tabular', style: { fontSize: 12, fontWeight: 600, color: 'var(--dsw-alias-label-secondary, inherit)', marginBottom: 7 } },
                          `${sec.title}（${sec.masteryPct}%）`),
                        ...(sec.topicIds || []).map((tid) => {
                          const t = topicMap.get(tid)
                          return t ? renderTopicRow(t) : null
                        }),
                      )),
                    )
                  : null,
              )
            })),
      )
    }

    // ------------------------------------------------------------ Tab 3: 题库与作答 (Clickable A/B/C/D + Attribution Callout + Mastery Delta)

    function ItemsTab(props) {
      const { state, onReload, focusTopicId, onClearFocus, deltaBanner, onSetDeltaBanner } = props
      const store = state.store || { items: [], attempts: [] }
      const topics = (state.diagnosis && state.diagnosis.topics) || []
      const topicMap = useMemo(() => new Map(topics.map((t) => [t.topicId, t])), [topics])
      const [filterTopic, setFilterTopic] = useState(() => focusTopicId || '')
      const [showNew, setShowNew] = useState(false)
      const [newStem, setNewStem] = useState('')
      const [newTopicId, setNewTopicId] = useState(() => (topics[0] ? topics[0].topicId : ''))
      const [newDiff, setNewDiff] = useState('3')
      const [newAnswer, setNewAnswer] = useState('')
      const [activeItemId, setActiveItemId] = useState('')
      const [selectedChoiceKey, setSelectedChoiceKey] = useState('B')
      const [attCorrect, setAttCorrect] = useState(false)
      const [attDefect, setAttDefect] = useState('')
      const [attCause, setAttCause] = useState('concept')
      const [attNote, setAttNote] = useState('')
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState('')
      const [err, setErr] = useState('')

      useEffect(() => {
        if (focusTopicId) setFilterTopic(focusTopicId)
      }, [focusTopicId])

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

      const chooseDiagnosticRow = (choice, item) => {
        setSelectedChoiceKey(choice.key)
        setAttCorrect(choice.correct)
        if (!choice.correct && choice.cause) {
          setAttCause(choice.cause)
          // Auto-suggest first prerequisite if choice C (prerequisite defect) and not manually chosen yet
          if (choice.key === 'C' && !attDefect) {
            const firstTopic = topicMap.get((item.topicIds || [])[0])
            if (firstTopic && firstTopic.prerequisites && firstTopic.prerequisites[0]) {
              setAttDefect(firstTopic.prerequisites[0])
            }
          }
        } else if (choice.correct) {
          setAttDefect('')
        }
      }

      const submitAttempt = async (item) => {
        setBusy(true); setErr(''); setMsg('')
        // Snapshot pre-attempt mastery scores for touched topics
        const beforeScores = new Map(topics.map((t) => [t.topicId, { title: t.title, score: t.masteryScore, status: t.status }]))
        try {
          const res = await postJson('/api/checkpoint/attempts', {
            attempts: [{
              itemId: item.id,
              correct: attCorrect,
              ...(!attCorrect && attDefect ? { defectTopicIds: [attDefect] } : {}),
              ...(!attCorrect ? { mistakeCause: attCause } : {}),
              ...(attNote.trim() ? { note: attNote.trim() } : {}),
            }],
          })
          const afterTopics = (res && res.diagnosis && res.diagnosis.topics) || []
          const touchedIds = Array.from(new Set([...(item.topicIds || []), ...(attDefect ? [attDefect] : [])]))
          const deltas = touchedIds.map((tid) => {
            const pre = beforeScores.get(tid)
            const post = afterTopics.find((t) => t.topicId === tid)
            if (!pre || !post) return null
            return {
              topicId: tid,
              title: post.title,
              before: pre.score,
              after: post.masteryScore,
              diff: post.masteryScore - pre.score,
              status: post.status,
              isDefect: tid === attDefect,
            }
          }).filter(Boolean)
          if (onSetDeltaBanner) {
            onSetDeltaBanner({
              itemId: item.id,
              correct: attCorrect,
              cause: !attCorrect ? (CAUSE_LABELS[attCause] || attCause) : '',
              deltas,
            })
          }
          setMsg(`已记录 ${item.id} 的作答结果并更新掌握诊断`)
          setActiveItemId(''); setAttNote(''); setAttDefect('')
          onReload()
        } catch (cause) {
          setErr(String(cause && cause.message ? cause.message : cause))
        } finally {
          setBusy(false)
        }
      }

      const focusedTopicObj = filterTopic ? topicMap.get(filterTopic) : null

      return h('div', null,
        h('div', { style: S.toolbar },
          h('span', { className: 'cp-tabular', style: { fontWeight: 650 } }, `题库（${visibleItems.length} / ${(store.items || []).length}）`),
          h('select', {
            className: 'cp-select',
            'aria-label': '按知识点筛选',
            value: filterTopic,
            onChange: (e) => { setFilterTopic(e.target.value); if (!e.target.value && onClearFocus) onClearFocus() },
            style: S.select,
          },
            h('option', { value: '' }, '全部知识点'),
            ...topics.map((t) => h('option', { key: t.topicId, value: t.topicId }, `${t.title} (${t.topicId})`))),
          focusedTopicObj
            ? h('button', {
                className: 'cp-btn',
                onClick: () => { setFilterTopic(''); if (onClearFocus) onClearFocus() },
                style: { ...S.btnGhostActive, fontSize: 11.5 },
              }, `聚焦：${focusedTopicObj.title} ×`)
            : null,
          h('button', {
            className: 'cp-btn-primary',
            onClick: () => setShowNew((v) => !v),
            style: { ...S.btnPrimary, marginLeft: 'auto' },
          }, showNew ? '收起表单' : '新增题目'),
        ),

        // Mastery Delta Display Banner after submitting an attempt
        deltaBanner
          ? h('div', {
              'data-testid': 'checkpoint-mastery-delta',
              style: {
                ...S.card,
                borderLeft: `3.5px solid ${deltaBanner.correct ? STATUS_META.mastered.color : STATUS_META.weak.color}`,
                marginBottom: 10,
              },
            },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: deltaBanner.deltas.length > 0 ? 7 : 0 } },
                h('span', { style: S.pill(deltaBanner.correct ? 'mastered' : 'weak') }, deltaBanner.correct ? '✓ 做对更新' : `× 错因归因：${deltaBanner.cause}`),
                h('span', { style: { fontWeight: 600, fontSize: 12.5 } }, msg || `已记录 ${deltaBanner.itemId}`),
                h('button', {
                  className: 'cp-btn',
                  onClick: () => { if (onSetDeltaBanner) onSetDeltaBanner(null) },
                  style: { ...S.btn, marginLeft: 'auto', padding: '1px 7px', fontSize: 11 },
                }, '关闭'),
              ),
              deltaBanner.deltas.length > 0
                ? h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                    ...deltaBanner.deltas.map((d) => {
                      const sign = d.diff > 0 ? `+${d.diff}%` : d.diff < 0 ? `${d.diff}%` : '±0%'
                      const diffColor = d.diff > 0 ? STATUS_META.mastered.color : d.diff < 0 ? STATUS_META.weak.color : 'var(--dsw-alias-label-secondary, inherit)'
                      return h('div', {
                        key: d.topicId,
                        className: 'cp-tabular',
                        style: {
                          display: 'inline-flex', alignItems: 'center', gap: 6,
                          padding: '4px 9px', borderRadius: 7, fontSize: 11.5,
                          background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.08))',
                          border: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.16))',
                        },
                      },
                        h('span', { style: { fontWeight: 600 } }, d.title),
                        d.isDefect ? h('span', { style: S.badgeMuted }, '前置根因') : null,
                        h('code', { style: S.code }, `${d.before}% → ${d.after}%`),
                        h('span', { style: { fontWeight: 700, color: diffColor } }, `(${sign})`),
                      )
                    }))
                : null,
            )
          : msg
            ? h('div', { style: { ...S.hint, color: STATUS_META.mastered.color, marginBottom: 8 } }, msg)
            : null,
        err ? h('div', { style: { ...S.hint, color: STATUS_META.weak.color, marginBottom: 8 } }, err) : null,

        showNew
          ? h('div', { style: S.well },
              h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '新增诊断题'),
              h('textarea', {
                className: 'cp-input',
                placeholder: '输入题干内容…',
                value: newStem,
                onChange: (e) => setNewStem(e.target.value),
                rows: 3,
                style: { ...S.input, width: '100%', marginBottom: 8, fontFamily: 'inherit' },
              }),
              h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
                h('select', { className: 'cp-select', 'aria-label': '考察知识点', value: newTopicId, onChange: (e) => setNewTopicId(e.target.value), style: S.select },
                  ...topics.map((t) => h('option', { key: t.topicId, value: t.topicId }, `${t.title} (${t.topicId})`))),
                h('select', { className: 'cp-select', 'aria-label': '难度', value: newDiff, onChange: (e) => setNewDiff(e.target.value), style: S.select },
                  ...[1, 2, 3, 4, 5].map((n) => h('option', { key: n, value: String(n) }, `难度 ${n}/5`))),
                h('input', {
                  className: 'cp-input',
                  placeholder: '参考答案（可选）',
                  value: newAnswer,
                  onChange: (e) => setNewAnswer(e.target.value),
                  style: { ...S.input, flex: 1, minWidth: 160 },
                }),
                h('button', { className: 'cp-btn-primary', onClick: saveNewItem, disabled: busy, style: S.btnPrimary }, '保存题目'),
              ),
            )
          : null,

        ...visibleItems.map((item) => {
          const recording = activeItemId === item.id
          const primaryTopic = topicMap.get((item.topicIds || [])[0])
          const suggestedPrereqs = primaryTopic ? (primaryTopic.prerequisites || []).map((pid) => topicMap.get(pid)).filter(Boolean) : []

          return h('div', { key: item.id, style: S.card },
            h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap' } },
              h('code', { style: { ...S.code, fontWeight: 700, color: 'var(--dsw-alias-label-primary, inherit)' } }, item.id),
              h('span', { style: S.badgeMuted }, `难度 ${item.difficulty}/5`),
              ...(item.topicIds || []).map((tid) => {
                const t = topicMap.get(tid)
                return h('span', { key: tid, style: t ? S.pill(t.status) : S.badgeMuted }, t ? `${t.title}` : tid)
              }),
              h('button', {
                className: recording ? 'cp-btn' : 'cp-btn',
                onClick: () => {
                  setActiveItemId(recording ? '' : item.id)
                  setSelectedChoiceKey('B')
                  setAttCorrect(false)
                  setAttCause('concept')
                  setAttDefect('')
                },
                style: { ...(recording ? S.btnGhostActive : S.btn), marginLeft: 'auto', padding: '3px 10px' },
              }, recording ? '收起作答' : '记录作答'),
            ),
            h('div', { style: { lineHeight: 1.6, fontSize: 13.2, marginBottom: item.solutionHint ? 5 : 0 } }, item.stem),
            item.solutionHint ? h('div', { style: S.hint }, `解题提示：${item.solutionHint}`) : null,

            recording
              ? h('div', {
                  style: {
                    marginTop: 12, padding: '12px 13px', borderRadius: 'var(--dsw-radius-md, 10px)',
                    background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.06))',
                    border: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.18))',
                  },
                },
                  h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 8, color: 'var(--dsw-alias-label-secondary, inherit)' } },
                    '选择本次作答诊断情形（点击 A / B / C / D 卡片）：'),
                  // Clickable A/B/C/D choice rows
                  h('div', {
                    role: 'radiogroup',
                    'aria-label': '作答诊断选项',
                    style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 7, marginBottom: 10 },
                  }, ...SELF_CHECK_CHOICES.map((ch) => {
                    const active = selectedChoiceKey === ch.key
                    return h('button', {
                      key: ch.key,
                      type: 'button',
                      role: 'radio',
                      'aria-checked': active,
                      className: 'cp-choice',
                      onClick: () => chooseDiagnosticRow(ch, item),
                      style: {
                        textAlign: 'left', cursor: 'pointer', padding: '8px 10px', borderRadius: 9,
                        display: 'flex', alignItems: 'flex-start', gap: 9,
                        border: active ? `1.5px solid ${GHOST_ACTIVE_BORDER}` : '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.22))',
                        background: active ? GHOST_ACTIVE_BG : 'var(--dsw-alias-bg-layer-1, transparent)',
                        color: 'var(--dsw-alias-label-primary, inherit)',
                      },
                    },
                      h('span', {
                        style: {
                          width: 22, height: 22, borderRadius: 6, flexShrink: 0,
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                          fontFamily: FONT_MONO, fontSize: 12, fontWeight: 700,
                          background: active ? BRAND : 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.14))',
                          color: active ? BRAND_FG : 'var(--dsw-alias-label-secondary, inherit)',
                          border: active ? 'none' : '1px solid var(--dsw-alias-border-l1, transparent)',
                        },
                      }, ch.key),
                      h('div', { style: { minWidth: 0 } },
                        h('div', { style: { fontWeight: 600, fontSize: 12.2, lineHeight: 1.35 } }, ch.title),
                        h('div', { style: { ...S.hint, fontSize: 11, marginTop: 2 } }, ch.sub),
                      ),
                    )
                  })),

                  // Instant Misconception Attribution Callout Card when incorrect
                  !attCorrect
                    ? h('div', {
                        'data-testid': 'checkpoint-attribution-callout',
                        style: {
                          padding: '9px 11px', borderRadius: 8, marginBottom: 10,
                          background: 'var(--dsw-alias-bg-layer-1, transparent)',
                          borderTop: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.22))',
                          borderRight: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.22))',
                          borderBottom: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.22))',
                          borderLeft: `3px solid ${STATUS_META.weak.color}`,
                        },
                      },
                        h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 6 } }, '即时薄弱步骤与错因归因'),
                        suggestedPrereqs.length > 0
                          ? h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 } },
                              h('span', { style: S.hint }, '推荐前置排查点：'),
                              ...suggestedPrereqs.map((pre) => {
                                const picked = attDefect === pre.topicId
                                return h('button', {
                                  key: pre.topicId,
                                  type: 'button',
                                  className: 'cp-btn',
                                  onClick: () => setAttDefect(picked ? '' : pre.topicId),
                                  style: {
                                    ...(picked ? S.btnGhostActive : S.btn),
                                    padding: '2px 8px', fontSize: 11.5, borderRadius: 99,
                                  },
                                }, `${pre.title} (${pre.masteryScore}%)`)
                              }),
                            )
                          : null,
                        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
                          h('select', { className: 'cp-select', 'aria-label': '错因分类', value: attCause, onChange: (e) => setAttCause(e.target.value), style: S.select },
                            ...Object.entries(CAUSE_LABELS).map(([k, v]) => h('option', { key: k, value: k }, `错因：${v}`))),
                          h('select', { className: 'cp-select', 'aria-label': '薄弱步骤知识点', value: attDefect, onChange: (e) => setAttDefect(e.target.value), style: S.select },
                            h('option', { value: '' }, '薄弱步骤归因（可选前置点）'),
                            ...topics.map((t) => h('option', { key: t.topicId, value: t.topicId }, `${t.title} (${t.topicId})`))),
                        ),
                      )
                    : null,

                  h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
                    h('input', {
                      className: 'cp-input',
                      placeholder: '简短复盘备注（可选）',
                      value: attNote,
                      onChange: (e) => setAttNote(e.target.value),
                      style: { ...S.input, flex: 1, minWidth: 180 },
                    }),
                    h('button', {
                      className: 'cp-btn-primary',
                      onClick: () => submitAttempt(item),
                      disabled: busy,
                      style: S.btnPrimary,
                    }, busy ? '提交中…' : '提交记录'),
                  ),
                )
              : null,
          )
        }),
      )
    }

    // ------------------------------------------------------------ Tab 4: 导出与技能 (Elevated A4 Paper-on-Desk Preview)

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
          h('div', { style: { fontWeight: 650, marginBottom: 8 } }, '生成可打印针对性复习卷（Markdown + A4 HTML）'),
          h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 } },
            h('select', { className: 'cp-select', 'aria-label': '选题策略', value: mode, onChange: (e) => setMode(e.target.value), style: S.select },
              h('option', { value: 'weak_first' }, '薄弱优先（含前置根因）'),
              h('option', { value: 'mistakes_only' }, '仅历史错题'),
              h('option', { value: 'unpracticed' }, '仅未练题'),
              h('option', { value: 'all' }, '全部匹配题'),
            ),
            h('select', { className: 'cp-select', 'aria-label': '限定知识点', value: topicId, onChange: (e) => { setTopicId(e.target.value); if (e.target.value) setReviewUnitId('') }, style: S.select },
              h('option', { value: '' }, '不限知识点'),
              ...topics.map((t) => h('option', { key: t.topicId, value: t.topicId }, `${t.title} (${t.topicId})`))),
            reviewUnits.length > 0
              ? h('select', { className: 'cp-select', 'aria-label': '限定复习专题', value: reviewUnitId, onChange: (e) => { setReviewUnitId(e.target.value); if (e.target.value) setTopicId('') }, style: S.select },
                  h('option', { value: '' }, '不限专题轴'),
                  ...reviewUnits.map((u) => h('option', { key: u.id, value: u.id }, u.title)))
              : null,
          ),
          h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
            h('input', {
              className: 'cp-input',
              'aria-label': '复习卷标题',
              placeholder: '自定义标题（可选）',
              value: title,
              onChange: (e) => setTitle(e.target.value),
              style: { ...S.input, width: 180 },
            }),
            h('input', {
              className: 'cp-input',
              'aria-label': '输出路径前缀',
              value: outputBase,
              onChange: (e) => setOutputBase(e.target.value),
              style: { ...S.input, width: 210 },
            }),
            h('input', {
              className: 'cp-input cp-tabular',
              'aria-label': '题数上限',
              value: limit,
              onChange: (e) => setLimit(e.target.value),
              style: { ...S.input, width: 56 },
            }),
            h('button', { className: 'cp-btn-primary', onClick: () => runGenerate(), disabled: busy, style: S.btnPrimary },
              busy ? '生成中…' : '生成并保存复习卷'),
          ),
          err ? h('div', { style: { ...S.hint, color: STATUS_META.weak.color, marginTop: 6 } }, err) : null,
        ),

        sheet
          ? h('div', { style: S.card },
              h('div', { style: { ...S.toolbar, marginBottom: 10 } },
                h('span', { style: { fontWeight: 650 } }, `${sheet.title}（${sheet.itemCount} 题）`),
                h('code', { style: S.code }, `${sheet.markdownPath} · ${sheet.htmlPath}`),
                h('div', { role: 'group', 'aria-label': '预览格式', style: { ...S.segTrack, marginLeft: 'auto' } },
                  h('button', { type: 'button', onClick: () => setPreviewMode('html'), style: S.segBtn(previewMode === 'html') }, 'A4 打印预览'),
                  h('button', { type: 'button', onClick: () => setPreviewMode('md'), style: S.segBtn(previewMode === 'md') }, 'Markdown'),
                ),
              ),
              previewMode === 'html'
                ? h('div', {
                    'data-testid': 'checkpoint-a4-desk',
                    style: {
                      background: 'var(--dsw-alias-card-fill, var(--dsw-alias-bg-layer-2, rgba(128,128,128,.1)))',
                      border: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.18))',
                      borderRadius: 'var(--dsw-radius-lg, 12px)',
                      padding: '18px 20px 22px',
                    },
                  },
                    h('div', {
                      style: {
                        maxWidth: 740,
                        margin: '0 auto',
                        background: '#ffffff',
                        borderRadius: 6,
                        border: '1px solid rgba(15, 23, 42, 0.14)',
                        boxShadow: '0 8px 28px rgba(0, 0, 0, 0.14)',
                        overflow: 'hidden',
                      },
                    },
                      h('div', {
                        className: 'cp-tabular',
                        style: {
                          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                          padding: '6px 14px', fontSize: 11, color: '#64748b',
                          background: '#f8fafc', borderBottom: '1px solid rgba(15, 23, 42, 0.08)',
                        },
                      },
                        h('span', null, 'A4 · 210 × 297 mm · 纸面打印预览'),
                        h('span', null, `${sheet.itemCount} 题 · 含参考解析`),
                      ),
                      h('iframe', {
                        title: 'A4 复习卷预览',
                        sandbox: '',
                        srcDoc: sheet.html,
                        style: {
                          width: '100%', height: 370, border: 'none', display: 'block',
                          background: '#ffffff',
                        },
                      }),
                    ),
                  )
                : h('pre', {
                    style: {
                      ...S.code, whiteSpace: 'pre-wrap', maxHeight: 340, overflow: 'auto',
                      padding: 12, borderRadius: 8, background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.06))',
                      border: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.16))',
                    },
                  }, sheet.markdown),
            )
          : null,

        h('div', { style: { fontWeight: 650, margin: '14px 0 8px' } }, `随包技能（${skills.length}）`),
        ...skills.map((skill) => h('div', { key: skill.name, style: S.card },
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'baseline' } },
            h('span', { style: { fontWeight: 650 } }, skill.name),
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
      const [focusTopicId, setFocusTopicId] = useState('')
      const [deltaBanner, setDeltaBanner] = useState(null)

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

      const jumpToPractice = useCallback((tid) => {
        setFocusTopicId(tid)
        setTab('items')
      }, [])

      const clearPending = useCallback(() => setPendingSheet(null), [])
      const clearFocus = useCallback(() => setFocusTopicId(''), [])

      return h('div', { className: 'cp-root', style: S.wrap },
        h('style', { 'data-checkpoint-styles': '' }, SCOPED_CSS),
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
          state && tab === 'overview' ? h(OverviewTab, { state, onReload: reload, onGenerateForTopic: triggerTopicSheet, onPracticeTopic: jumpToPractice }) : null,
          state && tab === 'heatmap' ? h(HeatmapTab, { state, onGenerateForTopic: triggerTopicSheet, onGenerateForReviewUnit: triggerReviewUnitSheet, onPracticeTopic: jumpToPractice }) : null,
          state && tab === 'items' ? h(ItemsTab, { state, onReload: reload, focusTopicId, onClearFocus: clearFocus, deltaBanner, onSetDeltaBanner: setDeltaBanner }) : null,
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
