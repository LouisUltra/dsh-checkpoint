# dsh-checkpoint（Checkpoint / 知新）

简体中文 | [English](README_EN.md)

`@louisultra/dsh-checkpoint` 是面向 DeepSeek Harness（DSH）与 EduWork 的开放课程知识诊断与针对性复习卷插件，纯 MIT 许可、零外部运行时依赖。课程大纲与插件代码解耦，学校、教师或学习者可按 JSON 规范加载任意学科大纲与可选双轴复习映射。

## 能力范围

插件注册 6 个确定性模型工具、1 个随包原创技能与 1 个左栏四页签面板：

- `checkpoint_validate_curriculum`：校验自定义课程大纲 JSON 的结构完整性、重复 ID、缺失前置引用、环依赖与双轴复习映射。
- `checkpoint_load_curriculum`：将通过校验的课程大纲（含工作区自定义文件或内置合成物理力学/微积分示例）及可选示例题写入工作区 JSON 存储。
- `checkpoint_upsert_item`：新增或更新结构化诊断题（题干、考察知识点、难度 1-5、参考答案与思路提示），校验知识点合法性并保持有序不变量。
- `checkpoint_record_attempts`：按原子批次记录练习结果，显式区分「考察知识点」与「薄弱步骤归因」（含前置知识点）及四类错因（概念、方法、计算、审题），任一记录非法时整批回滚。
- `checkpoint_diagnose`：按薄弱归因优先规则计算各知识点状态（未练、掌握、待巩固、薄弱），即使前置知识点未被单独考察也会因归因记录置为薄弱，并沿先修有向无环图传播影响、按补强优先级排序。
- `checkpoint_generate_sheet`：按薄弱优先级、指定知识点、日期窗口或复习专题轴选题，经 `ctx.fs` 导出可打印 Markdown 与严格 HTML 转义的 A4 打印复习卷。

随包技能 `error-diagnosis` 约定大纲校验、错因拆解与分阶段复盘流程；左栏面板「知新 知识诊断」提供概览、知识热力树、题库与作答、导出与技能四个页签。

## 安装与开发

要求 Node.js `>=24.22.1`，开发依赖锁定 DSH `0.2.2-rc.3` 与 `@deepseek-ai/cordis` `4.1.0`，peer 范围兼容 `0.2.1-rc.5` 与 `0.2.2-rc.*`。

```sh
npm ci
npm run check
npm pack --dry-run --json
```

详细测试范围、打包核验与已知限制见 [DEVELOPMENT.md](DEVELOPMENT.md)。
