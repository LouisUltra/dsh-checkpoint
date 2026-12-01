# Development and Validation / 开发与验证指南

Requires Node.js `>=24.22.1` (verified on `v24.22.2`). Development dependencies pin DSH `0.2.2-rc.3` and `@deepseek-ai/cordis` `4.1.0`; peer ranges accept both `0.2.1-rc.5` and `0.2.2-rc.*`.

要求 Node.js `>=24.22.1`（已在 `v24.22.2` 实测）。开发依赖精确锁定 DSH `0.2.2-rc.3` 与 `@deepseek-ai/cordis` `4.1.0`，peer 范围兼容 `0.2.1-rc.5` 与 `0.2.2-rc.*`。

```sh
npm ci
npm run check
```

`lib/` and `node_modules/` are generated artifacts and excluded from git.

## What `npm run check` covers / 自动化门禁覆盖范围

1. `npm run typecheck`: TypeScript strict check (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
2. `npm run build`: compiles `src/` into `lib/` and copies `client/checkpoint.js` to `lib/client.js` after verifying loader id equality with `package.json.name` and syntax via `node --check`.
3. `npm test`: runs 70 Vitest unit, security, HTTP route, DSH tool integration, and jsdom React panel tests across 10 files (`tests/`), completely offline.
4. `npm run test:runtime`: runs `scripts/probe-runtime.mjs` with 15 real DSH `0.2.2-rc.3` runtime checks (Cordis `Context`, `dsh-system-prompt`, `dsh-tools`, `dsh-tool-executor-native`, `dsh-fs-local`, `SkillRegistry`, `ctx.checkpoint`, bundled skill registration, cycle validation, defect-priority ranking, atomic batch rollback, HTML XSS escaping, concurrent write locking, and symlink/traversal escape blocking).

## Not covered / 未验证范围

- Real LLM multi-turn conversations inside the desktop EduWork Electron app are outside `npm run check`.
- Verified on macOS arm64; Windows and Linux host execution have not been exercised locally (cross-platform path confinement logic is unit-tested only).
- Printable A4 HTML layout has been verified in sandboxed preview and static markup checks; physical printer pagination across browsers has not been tested on paper.

## Package contents / 打包核验

Verify tarball contents before release:

```sh
npm pack --dry-run --json
```

The archive must contain `lib/index.js`, `lib/core/index.js`, `lib/tool/index.js`, `lib/client.js`, `cordis.patch.yml`, `cordis-patch.schema.json`, `skills/error-diagnosis/SKILL.md`, `docs/examples/*`, and the MIT `LICENSE`, with no `tests/`, `node_modules/`, `__pycache__/`, or `.DS_Store` entries.
