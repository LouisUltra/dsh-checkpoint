# Changelog

All notable changes to `@louisultra/dsh-checkpoint` are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.1.0] - 2026-12-02

### Added

- Core capability service `ctx.checkpoint` (`@louisultra/dsh-checkpoint/core`) with bundled skill provider (`CheckpointSkillProvider`), workspace path confinement (`withinWorkspace` with dangling-symlink and macOS `realpath` handling), and per-file write serialization.
- Pure TypeScript open-curriculum validator (`validateCurriculumScheme`) detecting schema errors, duplicate IDs, missing prerequisites, self-prerequisites, prerequisite cycles via 3-color DFS, and invalid dual-axis review mappings.
- Defect-priority mastery diagnosis engine (`diagnoseMastery`) distinguishing tested topics from root defect steps and mistake causes (`concept`, `method`, `calculation`, `reading`), propagating prerequisite weakness downstream, and computing both chapter/section rollups and dual-axis review unit rollups.
- Targeted review-sheet generator (`generateReviewSheet`) supporting `weak_first`, `mistakes_only`, `unpracticed`, and `all` selection modes, topic/review-unit/date filters, and strictly HTML-escaped A4 print-ready HTML plus Markdown exports.
- Six deterministic model-facing tools (`@louisultra/dsh-checkpoint/tool`): `checkpoint_validate_curriculum`, `checkpoint_load_curriculum`, `checkpoint_upsert_item`, `checkpoint_record_attempts`, `checkpoint_diagnose`, and `checkpoint_generate_sheet` (atomic `ctx.fs` writes honoring `sandboxPolicy`).
- Bundled original skill `skills/error-diagnosis/SKILL.md` and two 100% synthetic open curriculum examples (`docs/examples/mechanics-curriculum.json` and `docs/examples/calculus-curriculum.json`).
- Zero-bundler CJS left-sidebar 4-tab panel (`client/checkpoint.js` -> `lib/client.js`, 40.3 KB, `sidebar.panellist` + `main` `id: 'checkpoint'`) backed by 6 buffered `/api/checkpoint/*` HTTP routes (`src/http.ts`).
- Automated verification suite: 70 Vitest tests across 10 files plus 15 real DSH `0.2.2-rc.3` runtime probe checks in `scripts/probe-runtime.mjs`.
