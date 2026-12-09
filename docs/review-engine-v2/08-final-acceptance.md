# 08 - Objection.git V2 最终验收测试报告

## 一、工程构建、类型检查与自动化测试验收

| 验收执行项 | 执行命令 / 方式 | 实际结果 | 状态 |
| :--- | :--- | :--- | :---: |
| 全量生产构建 | `pnpm build` (`core` + `web` + `cli` + `sync-web`) | 3 个子包全部编译打包成功，前端产物同步至 `packages/cli/public` | ✅ 通过 |
| 全量类型检查 | `pnpm typecheck` (`tsc --noEmit`) | `core`、`web`、`cli` 零 TypeScript 编译或类型错误 | ✅ 通过 |
| 自动化测试套件 | `pnpm test` (`vitest run`) | **6 个测试文件 / 26 项单元与集成测试全部通过（100%）** | ✅ 通过 |
| CLI 实机验证（离线 & Markdown） | `node packages/cli/dist/index.js --commit d9a9536 --ci` 及 `--pr honojs/hono#5681 --markdown` | 终端庭审框、覆盖率状态徽章与 GitHub PR Markdown 均准确输出且判决一致 | ✅ 通过 |
| CLI 实机验证（真实 GitHub PR + 真实 `step-5` API） | `scripts/v2-lab/verifyCliAndExportCsv.mjs` (`sindresorhus/ky@7d32b1e39c`, `fast` 模式) | 2 次调用、`6,837` tokens、`26.6s` 完成 100% 覆盖审查，准确命中 `test/retry.ts:1690` 真实测试缺陷，终端与 Markdown 分数/判决完全一致 (`NOT_GUILTY 94/100 S`) | ✅ 通过 |
| Web 浏览器实机 E2E 验证 | 本地启动 `http://127.0.0.1:4188` + 独立浏览器实机操作截图 | 验证中英文切换、本地 CLI 横幅、Fast/Deep 模式与预算守卫弹窗、覆盖率可观测栏、海报 Canvas 渲染一致性及人机协同幂等点击（详见下文） | ✅ 通过 |
| 大型 Diff 与跨页覆盖率验证 | `scripts/v2-lab/verifyCoveragePhase1.mjs` (`honojs/hono#5708` 149 文件 & `HOLD-07` 39 文件) | 149 文件跨 2 页 100% 拉取无遗漏，锁文件与超预算跳过文件均带显式 `SkipReasonCode` 且准确标记 `partial` | ✅ 通过 |
| API 失败与降级恢复测试 | `packages/core/tests/agentAndGithub.test.ts` + 保留集 `HOLD-06` 真实超时自适应重试 | 单次 `high` 超时自动降级 `medium` 重试成功；全量上游 500 故障时无损降级为 `degraded_offline` 本地引擎且在 UI/覆盖率明确标注 | ✅ 通过 |
| 证据去重测试 | `packages/core/tests/v2Engine.test.ts` | 同文件邻近行静态线索与多块 LLM 重复指控自动合并为单条 `merged` 证物，绝不重复扣分 | ✅ 通过 |
| 全渠道判决一致性测试 | `packages/core/tests/v2Engine.test.ts` + 浏览器海报实测 | 庭审 HUD、法官结案、海报 Canvas、CLI 终端、Markdown 报告、Shields 徽章均由 `computeCanonicalVerdict` 唯一驱动，`74 分 B 级` 在海报上准确显示 `PROBATION`（彻底消除 `GUILTY` 冲突） | ✅ 通过 |
| 用户交互重复操作（幂等防刷分）测试 | `v2Engine.test.ts` (连点 5 次) + 浏览器实机连点 3 次 `Reject FP` | 在浏览器中对 `EX-01` 连续点击 3 次 `Reject FP`，分数仅幂等恢复一次（`48 D → 74 B PROBATION`），并清晰并列展示 `AI Original: GUILTY (48/100 · D)` 与 `Final Ruling: PROBATION (74/100 · B)` | ✅ 通过 |
| 全仓密钥零泄漏扫描 | 内存读取 `.env.local` 密钥对全仓 253 个文件（含 `dist/`、`public/`、`docs/`、`raw/`）全量字节匹配 | **`leakedFilesCount: 0`**；`.gitignore` 已排除 `.env*` 与 `.v2-cache/`；所有 Git 变更与报告零密钥残留 | ✅ 通过 |

---

## 二、十大首要验收标准逐项核对

1. **PR #4 所有可获取、可审查的文本文件均得到处理**：✅ 全部 **21 / 21** 个文本文件（`+626 / -149` 行）均完整拉取、解析并分入 5 个分块完成深度 LLM 审查（覆盖率 `100.0%`，超长文件 `forensicRules.ts` 通过多 Hunk 拆分实现零尾部截断）。
2. **不再静默遗漏 Diff**：✅ 彻底移除了 30 文件单页上限、`60,000` 字符解析截断与 `7,500` 字符单提示词截断。
3. **无法审查的文件具有明确原因**：✅ 二进制文件、锁文件/构建产物、零行纯重命名、GitHub 省略的超大 patch 以及受预算上限跳过的文件均记录在 `coverage.skippedFiles`（含 9 类精确 `SkipReasonCode`）并在 Web/CLI/Markdown 展示。
4. **所有展示渠道的判决结果一致**：✅ 删除了 `VerdictPoster.tsx` 独立重算逻辑，所有渠道统一读取 `computeCanonicalVerdict` 输出；且对未完整覆盖的 PR 强制禁止签发误导性的完整 `NOT_GUILTY` 无罪认证。
5. **最终指控具有真实代码证据**：✅ 所有候选指控必须通过 `verifyAndExtractDiffLocation` 确定性校验文件与行号真实存在于 Diff 中，并附带真实代码切片与辩方源码核验结论。
6. **多 Agent 审查效果经过真实对照实验验证**：✅ 在 8 个开发集样本与 7 个独立保留测试集样本上完成了 A（静态）、B（单 LLM）、C（原版多 Agent）、D（V2 四轮迭代与终评）的真实 `step-5` API 对照实验。
7. **不破坏已有产品功能**：✅ 完整保留像素法庭角色、音效、动画、预设案件、零 API Key 离线模式、中英文切换、多模型供应商（OpenAI/Anthropic/Gemini/Ollama）配置及 CLI 服务模式，且对 `forensicRules.ts`、`presetCases.ts`、`translations.ts` 保持零侵入修改，最大限度降低与待合并日语 PR #4 的合并冲突。
8. **API 消耗可追踪、可限制**：✅ 内置 `ReviewTelemetry` 实时统计调用次数、输入/输出/推理 Token 与耗时，支持 `maxApiCalls` 与 `maxConcurrency <= 3` 限制。
9. **不泄漏 API Key**：✅ 253 个仓库与构建产物文件扫描结果 0 泄漏。
10. **不通过针对特定 PR 硬编码实现表面上的准确率提升**：✅ 所有改进（分页、Hunk 拆分、逻辑 Hunk 选择、跨文件相对导入符号定位、检辩证据共享、非对称推理、静态测试/字符串过滤、确定性判决）均为通用工程机制，并在从未参与调优的 7 个跨生态保留测试集（Zod、Axios、Ky、Hono、Vite）上取得了 Verified F1 从 `0.250` 到 `0.762`、Precision 从 `16.7%` 到 `88.9%` 的独立泛化验证。

---

## 三、工程与 Git 安全边界核查

- 当前工作分支：`feat/review-engine-v2`（基于 `origin/main` `d9a9536` 创建）。
- 远程仓库与贡献者 PR #4 状态：**未修改、未合并、未关闭 PR #4，未向贡献者发送任何评论，未向远程 `main` 推送，未发布 npm 或部署线上站点**，100% 遵守全部工程安全约束。
