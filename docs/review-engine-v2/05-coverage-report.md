# 05 - 代码取证与覆盖率验证报告（阶段 1 专项验收）

## 一、V1 覆盖率缺失根因复盘

在升级前的 V1 版本中，针对 `a794756267/objection-git#4`（锁定 commit `30eaf9e8d4ad7c48761f210be8e9ff5b03f6cb28`，共 **21 个变更文件**、`+626 / -149` 行，原始 Unified Diff 大小 `99,581` 字符），系统存在**三级串行静默截断**：

1. **第一级（GitHub 拉取层 `githubFetcher.ts`）**：调用 `/pulls/{pull_number}/files` 时未传递 `per_page=100` 且无 `page` 分页循环，默认单页上限为 30 个文件；对于缺失 `patch` 字段的大文件、二进制文件或重命名文件直接 `.filter(f => Boolean(f.patch))` 静默丢弃，且未提取 `base.sha` 与 `head.sha`。
2. **第二级（Diff 解析层 `diffParser.ts`）**：`parseUnifiedDiff(rawInput, maxChars = 60_000)` 在词法切分前硬编码执行 `normalized.slice(0, 60_000)`。PR #4 的 Diff 在第 7 个文件 `packages/core/src/offlineEngine.ts` 中途被直接腰斩，第 8 至第 21 个文件（包含全部 11 个 `packages/web/*` 前端文件）在进入解析树前全部丢失，导致面板错误显示“7 个文件，`+323 / -65` 行”。
3. **第三级（LLM 单次提示词层 `agentEngine.ts`）**：`buildCompactDiffSummary(parsed, 7500)` 将送入检察官模型的文本进一步压缩至 `7,500` 字符（辩护律师更被截断至 `4,500` 字符），导致大模型实际只看到了前 **3 个 CLI 文件**（`7,161` 字符，文件覆盖率仅 **14.29%**），其余 18 个文件从未进入大模型视野。

---

## 二、V2 完整取证与覆盖率架构升级

V2 在 `packages/core/src/` 中彻底分离了**完整原始 Diff、完整结构化解析、静态分析覆盖范围、单次模型分块预算、整体审查预算**五个概念：

| 层级 | 模块文件 | V2 核心改进 |
| :--- | :--- | :--- |
| **1. GitHub 分页与取证** | `packages/core/src/githubFetcher.ts` | `fetchAllPullRequestFiles` 实现 `per_page=100` 多页自动翻页（最高 30 页 / 3,000 文件）；支持超时控制、5xx 退避重试与 403/429 Rate Limit 明确诊断；锁定 `baseSha` 与 `headSha` 并构建只读 `ContextProvider`（严格读取对应 commit SHA 而非当前 `main` 分支）；对缺失 `patch` 的新增/修改文件支持有界源码恢复（`missing_patch_recovered`），对二进制、锁文件、纯重命名或超大无 patch 文件生成显式 `SkippedFileRecord`。 |
| **2. 结构化完整解析** | `packages/core/src/diffParser.ts` | 移除 `60,000` 字符静默截断（仅保留 `15 MB` 内存安全防爆上限并标记 `truncated`）；完整保留 `allFiles`、`files`、`ignoredFiles`、`binaryFiles`、`emptyRenameFiles` 及每个文件的 `ignoreReason`。 |
| **3. 风险排序与 Hunk 级分块** | `packages/core/src/reviewPlanner.ts` | Forensic Clerk 对所有可审文件进行确定性风险打分（核心业务/安全/并发/UI 渲染高于测试与文档），按子系统亲和度（如 `pkg:web` 将 `index.css` 与 `VerdictPoster.tsx`、`AgentPipelineBar.tsx` 同组）聚类分块；对单个超长多 Hunk 文件（如 PR #4 中 740 行的 `forensicRules.ts`）按 Hunk 顺序拆分为 `[Part 1/2]`、`[Part 2/2]`，彻底杜绝文件尾部行号被截断。 |
| **4. 统一覆盖率核算** | `packages/core/src/coverage.ts` | 输出标准化 `ReviewCoverage` 数据结构，精确记录 `totalFilesInPr`、`fetchedFilesCount`、`parsedFilesCount`、`staticAnalyzedFilesCount`、`llmReviewedFilesCount`、`fullyReviewedFiles`、`partiallyReviewedFiles`、`skippedFiles`（含 `SkipReasonCode`）及 `completionStatus`（`complete` / `partial` / `degraded_offline`）。 |
| **5. 全渠道展示与判决约束** | `verdictEngine.ts` / Web / CLI | Web 流水线栏、判决大厅横幅、判决海报 Canvas、CLI 终端报告与 Markdown 报告同步展示真实覆盖率；当 `completionStatus !== 'complete'` 时，判决引擎强制拦截完整 `NOT_GUILTY` 无罪认证（降为 `PROBATION` 并标记 `isIncompleteReview: true`），严禁将部分审查伪装为完整无罪审查。 |

---

## 三、实机验证数据对比

验证脚本：`scripts/v2-lab/verifyCoveragePhase1.mjs`  
原始验证产物：`docs/review-engine-v2/raw/phase1-coverage-verification.json`

### 3.1 PR #4（锁定 commit `30eaf9e8d4ad7c48761f210be8e9ff5b03f6cb28`）覆盖率对比

| 指标 | V1 原版 | V2 快速模式 (`fast`, 2 Chunks) | V2 深度模式 (`deep`) |
| :--- | :---: | :---: | :---: |
| GitHub PR 总文件数 | 21 | 21 | **21** |
| 实际拉取文件数 | 21 | 21 | **21** |
| 结构化解析文件数 | 7（静默丢弃 14 个） | 21 | **21** |
| 解析新增 / 删除行数 | `+323 / -65`（严重失真） | `+626 / -149` | **`+626 / -149`（100% 吻合 GitHub）** |
| 静态分析覆盖文件数 | 7 (33.3%) | 21 (100%) | **21 (100%)** |
| LLM 完整审查文件数 | 3 (14.3%) | 6（高风险优先） | **21 (100.0%)** |
| LLM 部分截断文件数 | 0（其余直接丢弃） | 0 | **0（多 Hunk 无损拆分）** |
| 跳过文件显式记录 | 0（静默丢失 18 个） | 15（显式标记 `llm_budget_exhausted`） | **0** |
| 审查完成状态 (`completionStatus`) | 无状态（伪装完整审查） | `partial`（禁止签发完整无罪） | **`complete`（5 个分块全量覆盖）** |

#### V2 深度模式对 PR #4 的 5 个智能分块明细

1. **`chunk-1` (`21,978` chars)**：`packages/core/src/offlineEngine.ts`、`packages/web/src/i18n/translations.ts`、`packages/cli/src/args.ts`
2. **`chunk-2` (`21,894` chars)**：`packages/core/src/agentEngine.ts`、`packages/web/src/components/VerdictPoster.tsx`、`packages/cli/src/terminalCourt.ts`
3. **`chunk-3` (`21,499` chars)**：`packages/core/src/forensicRules.ts [Part 1/2]`、`packages/core/src/formatters.ts`、`packages/core/src/types.ts`、`packages/cli/tests/cli.test.ts`
4. **`chunk-4` (`21,724` chars)**：`packages/core/src/forensicRules.ts [Part 2/2]`（完整保留第 725 行 `レビュイー` 缺陷所在 Hunk！）、`packages/core/src/presetCases.ts`
5. **`chunk-5` (`17,418` chars)**：`packages/web/src/components/AgentPipelineBar.tsx`、`packages/web/src/index.css`（二者与前端组件同块，便于交叉识别字体栈与中文残留！）、`StageCanvas.tsx`、`App.tsx`、`CaseLauncher.tsx`、`EvidenceDrawer.tsx`、`ModelSettingsModal.tsx`、`TrialHUD.tsx`、`index.html`、`forensicAndOffline.test.ts`

### 3.2 超大型多页 PR 实机验证（`honojs/hono#5708`，149 个文件）

为了验证超过 GitHub 单页 100 文件上限的真实工程 PR，对 `https://github.com/honojs/hono/pull/5708`（Hono v5 大型重构 PR）进行了实机拉取与分块验证：

- **PR 总文件数**：`149` 个文件（`baseSha: 2b188b91`, `headSha: d2040891`）
- **跨页拉取文件数**：**`149` 个文件**（自动翻页拉取第 1 页 100 个 + 第 2 页 49 个，无一遗漏）
- **非源码/构建锁文件识别**：`3` 个文件（`pnpm-lock.yaml` 及 `build/*` 产物，显式归入 `ignored_lock_or_build`）
- **可审源码文件数**：`146` 个文件（静态规则 100% 扫描全部 `146` 个文件）
- **默认 10 分块预算下的行为**：按风险分从高到低完整覆盖 **86 个核心源码文件**，其余 **60 个低风险测试/边缘文件**逐一写入 `coverage.skippedFiles`（原因码 `llm_budget_exhausted`），并将 `completionStatus` 准确标记为 `partial`，在 Web / CLI / Markdown 中显式提示部分审查比例（`58.9%`），完全杜绝静默漏审。
