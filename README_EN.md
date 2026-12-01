# dsh-checkpoint (Checkpoint)

[简体中文](README.md) | English

`@louisultra/dsh-checkpoint` is a standalone MIT-licensed open-curriculum mastery diagnosis and targeted review-sheet plugin for DeepSeek Harness (DSH) and EduWork with zero runtime npm dependencies. Curricula are stored as external JSON schemes decoupled from plugin code, with optional dual-axis review mappings.

## Capabilities

The plugin registers 6 deterministic model-facing tools, 1 original bundled skill, and a 4-tab browser sidebar panel:

- `checkpoint_validate_curriculum`: checks custom curriculum JSON schemes for schema validity, duplicate IDs, missing prerequisite targets, dependency cycles, and review-axis topic mappings.
- `checkpoint_load_curriculum`: loads a validated workspace or bundled synthetic example curriculum (`mechanics-curriculum.json`, `calculus-curriculum.json`) into the workspace JSON store via `ctx.fs`.
- `checkpoint_upsert_item`: creates or updates structured problem items (stem, topic tags, difficulty 1-5, answer, solution hint, source) while enforcing curriculum topic invariants.
- `checkpoint_record_attempts`: atomically batch-records practice attempts distinguishing tested topics from root defect topics and mistake causes (`concept`, `method`, `calculation`, `reading`), rolling back the entire batch on any invalid entry.
- `checkpoint_diagnose`: computes defect-priority mastery states (`unpracticed`, `mastered`, `needs_review`, `weak` — flagging non-tested prerequisite defects immediately), propagates prerequisite weakness downstream, and ranks remediation priorities across both syllabus chapters and optional review units.
- `checkpoint_generate_sheet`: selects targeted review items by topic, weakness priority, date window, or review-axis unit, exporting printable Markdown and strictly HTML-escaped A4 print-ready HTML via `ctx.fs`.

The bundled `error-diagnosis` skill guides structured error attribution and review cycles. The left-sidebar panel (`知新 知识诊断`) provides four tabs: Overview, Knowledge Heatmap Tree, Item Bank & Attempts, and Export & Skills.

## Installation and development

Requires Node.js `>=24.22.1`. Dev dependencies lock DSH `0.2.2-rc.3` and `@deepseek-ai/cordis` `4.1.0`; peer ranges accept `0.2.1-rc.5` and `0.2.2-rc.*`.

```sh
npm ci
npm run check
npm pack --dry-run --json
```

See [DEVELOPMENT.md](DEVELOPMENT.md) for verification scope and limitations.
