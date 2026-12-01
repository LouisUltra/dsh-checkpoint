---
name: error-diagnosis
description: Structured open-curriculum error diagnosis and targeted review-sheet workflow separating tested topics from root prerequisite defects and mistake causes.
whenToUse: Use when a learner or teacher wants to load a subject curriculum, record practice/exam outcomes, diagnose root weak prerequisite concepts, and export a printable targeted review sheet.
---

# Error Diagnosis and Targeted Review Workflow

Use this four-step discipline with the `checkpoint_*` tools whenever tracking mastery and remediating mistakes.

## Step 1: Validate and Load an Open Curriculum

1. If the learner or course provides a custom curriculum JSON, run `checkpoint_validate_curriculum` first to confirm there are zero duplicate IDs, missing prerequisite targets, or dependency cycles.
2. Call `checkpoint_load_curriculum` (using either a workspace curriculum JSON path or a bundled example such as `mechanics-curriculum.json` or `calculus-curriculum.json`) to initialize the workspace store.

## Step 2: Record Attempts Separating Tested Topics from Root Defects

1. Ensure every problem exists in the store via `checkpoint_upsert_item` (keeping concise stems, accurate `topicIds`, difficulty 1–5, and optional answer/hint).
2. When recording outcomes via `checkpoint_record_attempts`, NEVER collapse every mistake onto the headline topic alone:
   - `testedTopicIds`: what the problem formally tests (defaults to the item's `topicIds`).
   - `defectTopicIds`: the specific step where reasoning broke down — this often points to an earlier **prerequisite topic** (for example, failing a Newton's second law problem because of a sign swap in `mech.vec-decomp`, or failing an integration problem because of a `calc.chain-rule` slip).
   - `mistakeCause`: classify accurately into `concept` (conceptual misunderstanding), `method` (strategy/modeling choice), `calculation` (algebra/arithmetic slip), or `reading` (misread condition/boundary).

## Step 3: Diagnose Root Weak Prerequisites First

1. Run `checkpoint_diagnose` to inspect mastery states (`weak`, `needs_review`, `mastered`, `unpracticed`), mistake-cause distribution, and `rankedRemediation`.
2. Respect the defect-priority and prerequisite-propagation order:
   - A prerequisite topic with recorded defects is flagged `weak` even if it has zero direct standalone attempts.
   - Always remediate high-impact root weak prerequisites BEFORE drilling downstream composite problems that depend on them.
3. Use `reviewAxis` rollups (when defined by the curriculum) to connect syllabus chapters with exam-oriented thematic review units.

## Step 4: Export a Targeted Printable Review Sheet

1. Call `checkpoint_generate_sheet` filtered by the top weak `topicIds`, a `reviewUnitId`, or a recent date window (`sinceDate` / `untilDate`), choosing `mode: "weak_first"` or `"mistakes_only"`.
2. Export both clean Markdown and A4 print-ready HTML via `ctx.fs` so the learner can print or practice offline, then record the re-attempt outcomes in the next cycle to confirm defects are cleared (two consecutive correct attempts redeem prior defect flags).
