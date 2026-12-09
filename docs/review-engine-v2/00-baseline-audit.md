# 00 — 阶段 0：V1 完整源码审计与 PR #4 真实基线复现报告

- **审计分支基准**：`origin/main`（commit `d9a9536`）切出 `feat/review-engine-v2`
- **基准测试对象**：`a794756267/objection-git` Pull Request #4，严格锁定历史 commit `30eaf9e8d4ad7c48761f210be8e9ff5b03f6cb28`
- **真实测试模型**：`step-5`（OpenAI-Compatible 接口，API Key 严格保存在本地 `.env.local` 并全局脱敏）
- **脱敏原始基线数据**：`docs/review-engine-v2/raw/baseline-pr4-v1.json`

---

## 一、V1 全量源码数据流与架构审计

### 1.1 模块依赖与实际数据流

```mermaid
flowchart LR
    GH["githubFetcher.ts<br/>pulls/{n}/files?per_page=30"] -->|"rawDiff (99,581 chars)"| DP["diffParser.ts<br/>parseUnifiedDiff(maxChars=60,000)"]
    DP -->|"7/21 files (+323/-65)"| FR["forensicRules.ts<br/>runForensicAnalysis()"]
    DP -->|"buildCompactDiffSummary(7,500)"| P["agentEngine.ts<br/>Prosecutor LLM (3/21 files)"]
    FR -->|"13 static exhibits (4 critical FPs)"| P
    P -->|"compactDiff.slice(0, 4,500)"| D["Defense LLM<br/>Roleplay Rebuttal"]
    D --> J["Judge LLM<br/>PROBATION (72/100 · B)"]
    FR -->|"mergedEvidence = [...staticEvidence]"| SCRIPT["TrialScript.evidence"]
    J --> VERDICT["TrialScript.verdict<br/>PROBATION · 72 · B"]
    SCRIPT --> POSTER["VerdictPoster.tsx<br/>Recomputes verdict from script.evidence!"]
    VERDICT --> MD["formatters.ts / AgentPipelineBar<br/>Shows PROBATION · 72 · B"]
    POSTER -->|"Sees hidden critical static FP"| GUILTY["Canvas Poster: 罪名成立 (GUILTY)!"]
```

### 1.2 V1 十大核心模块的架构缺陷清单（基于源码逐行审计）

| 模块文件 | 审计发现的真实缺陷与代码位置 | 实际后果 |
| :--- | :--- | :--- |
| `packages/core/src/githubFetcher.ts` | 1) 第 116 行固定 `?per_page=30` 且不翻页；<br/>2) `commits/{sha}` 接口最多返回 300 文件且超大单文件无 `patch` 字段时被第 79 行 `if (!file.patch) continue;` **静默丢弃**；<br/>3) 未记录 PR 的 `base.sha` 与 `head.sha`，无超时/重试，无法按 commit 版本回源读取完整文件。 | 超过 30 个文件的 PR 直接丢失第 31+ 个文件；缺失 `patch` 的大文件或重命名文件被静默吞掉，用户毫不知情。 |
| `packages/core/src/diffParser.ts` | 1) 第 57–70 行 `parseUnifiedDiff(rawInput, maxChars = 60_000)` 直接在原始字符串层面 `normalized.slice(0, 60_000)` 暴力截断；<br/>2) 第 255 行 `buildCompactDiffSummary(parsed, maxChars = 10_000)` 按文件顺序拼接，一旦超长立即 `return`，**把单次 Prompt 预算与整个 PR 审查范围混为一谈**。 | PR #4 的 `99,581` 字符 Diff 在第 7 个文件 `offlineEngine.ts` 中途被腰斩，第 8–21 个文件（含整个 `packages/web/` 全部 11 个文件）被静默蒸发。 |
| `packages/core/src/forensicRules.ts` | 1) 纯行级正则扫描，不区分**真实可执行代码**与**字符串字面量 / 注释 / 测试夹具（test fixtures）**；<br/>2) 在 `forensicRules.ts`（规则描述文案自身）和 `*.test.ts` 中匹配到文案里的 `` `eval()` ``、`catch (err) {}`、`@ts-ignore` 等，制造大量 `critical` / `major` 级假阳性。 | PR #4 在前 7 个文件里就被误报出 **13 条静态证物（含 4 条 `critical` 级假阳性）**，直接污染后续证据池与海报宣判。 |
| `packages/core/src/agentEngine.ts` | 1) 第 216 行 `buildCompactDiffSummary(parsed, 7500)` 将 Prosecutor 上下文锁死在 `7,500` 字符（Defense 第 361 行更被截到 `4,500` 字符），无分块、无并发、无按需源码读取能力；<br/>2) Prompt 强行规定 `Provide 2 to 4 accusations`，逼迫模型在无致命缺陷の小文件上吹毛求疵凑数；<br/>3) Defense 定位为“搞笑洗地角色扮演”而非事实核验员，Judge 也无确定性位置核验；<br/>4) 第 444 行 `const mergedEvidence = [...staticEvidence]` 将未经 LLM 确认的静态假阳性全部混入最终 `script.evidence`。 | Prosecutor 实际只看到 PR #4 的前 3 个 CLI 文件（`7,161` 字符）；同时推理模型 `step-5` 为凑戏剧化指控与洗地台词空转 `17,772` 个 `reasoning_tokens`、耗时 `151` 秒。 |
| `packages/web/src/components/VerdictPoster.tsx` | 第 73–77 行与第 363–368 行**抛弃了 `script.verdict.verdict`**，自行用 `!script.evidence.some(e => e.severity === 'critical')` 重新计算判决结果！ | Judge 判 `PROBATION`（72 分 B 级）且界面只展示轻微/一般指控，但因 `script.evidence` 里藏着 4 条未被展示的静态 `critical` 误报，海报被强行盖上 **“罪名成立 (GUILTY)”** 红章！ |
| `packages/core/src/formatters.ts` & `packages/cli/src/terminalCourt.ts` | `formatters.ts` 和 `terminalCourt.ts` 直接读取 `script.verdict.verdict`（显示 `PROBATION`），而 Web `VerdictPoster.tsx` 重新计算后显示 `GUILTY`，导致同一份 `TrialScript` 在不同渠道判决结果不一致；且没有任何覆盖率披露（把只看 3/21 文件的局部审查包装成完整审查）。 | 跨渠道判决不一致；对不完整审查给出误导性结论。 |
| `packages/web/src/App.tsx` & `TrialHUD.tsx` | 1) 用户互动仅针对剧情 beat 固定加减 `±8` 分，未绑定具体指控的采信/驳回/严重度调整；<br/>2) 未区分“AI 原始裁决”与“人工复核后最终裁决”；<br/>3) 缺少实时审查文件进度、覆盖率、API 调用次数、Token 消耗与验证状态可观测性。 | 无法作为真正工程级 Human-in-the-loop 代码审查工作台使用。 |

---

## 二、PR #4（锁定 commit `30eaf9e8`）真实 API 基线复现全记录

### 2.1 取证与覆盖率逐层漏斗（100% 复现用户报告现象）

| 阶段 | 文件数 | 新增行 (`+`) | 删除行 (`-`) | 字符数 | 覆盖率 | 说明 |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **GitHub PR 真实变更** | **21** | **+626** | **-149** | **99,581** | **100.0%** | 全部 21 个文件均带完整文本 `patch` |
| **V1 `githubFetcher` 拉取** | 21 | +626 | -149 | 99,581 | 100.0% | 21 ≤ 30，未触发第一层无分页截断 |
| **V1 `parseUnifiedDiff(60,000)`** | **7** | **+323** | **-65** | **60,000** | **33.3%** | 在第 7 个文件 `offlineEngine.ts` 中途硬截断（原 `+92/-32` 剩 `+48/-14`），**第 8–21 个文件全部丢失** |
| **V1 静态规则 `runForensicAnalysis`** | **7** | +323 | -65 | 60,000 | **33.3%** | 产出 **13 条初步证物**（全为测试夹具与规则文案字符串假阳性，含 4 条 `critical`） |
| **V1 Prosecutor LLM 实际输入** | **3** | **+52** | **-17** | **7,161** | **14.3%** | 仅包含 `args.ts`、`terminalCourt.ts`、`cli.test.ts` 三个 CLI 文件！ |
| **V1 Defense LLM 实际 Diff 输入** | **2** | +31 | -16 | **4,500** | **9.5%** | `compactDiff.slice(0, 4500)` 连第 3 个文件都被截断 |

#### 被完全丢弃未进入解析器的 14 个文件（含全部 4 个真实必改 Bug 所在处）
1. `packages/core/src/presetCases.ts` (+16/-13)
2. `packages/core/src/types.ts` (+1/-1)
3. `packages/core/tests/forensicAndOffline.test.ts` (+33/-2)
4. `packages/web/index.html` (+1/-1)
5. `packages/web/src/App.tsx` (+17/-8)
6. `packages/web/src/components/AgentPipelineBar.tsx` (+25/-9) — **[漏检真 Bug #2：混入简体中文 `法医取证`]**
7. `packages/web/src/components/CaseLauncher.tsx` (+7/-3)
8. `packages/web/src/components/EvidenceDrawer.tsx` (+8/-2)
9. `packages/web/src/components/ModelSettingsModal.tsx` (+8/-2)
10. `packages/web/src/components/TrialHUD.tsx` (+1/-1)
11. `packages/web/src/components/VerdictPoster.tsx` (+48/-19) — **[漏检真 Bug #1：无罪绿字越界裁切；真 Bug #4b：Canvas `Noto Sans SC` 字形混排]**
12. `packages/web/src/i18n/translations.ts` (+74/-0)
13. `packages/web/src/index.css` (+1/-1) — **[漏检真 Bug #4a：全局 `Noto Sans JP` 覆盖 `Noto Sans SC`]**
14. `packages/web/src/pixel/StageCanvas.tsx` (+19/-4)

*(此外，`packages/core/src/forensicRules.ts` 第 725 行的 **[真 Bug #3：`レビュイー` 写反]** 虽在前 60,000 字符内被解析器读到，但因排在第 5 个文件，在 `7,500` 字符预算截断时未能进入 Prosecutor LLM 输入！)*

### 2.2 V1 + `step-5` 真实运行输出与判决分裂记录

- **模型调用次数**：3 次（Prosecutor → Defense → Judge 串行）
- **Token 消耗**：Prompt `6,778` + Completion `19,221`（其中 **`reasoning_tokens = 17,772`**）= 总计 **`25,999` Tokens**
- **端到端耗时**：**`151,018 ms`（151.0 秒）** — Prosecutor `65.96s`、Defense `68.33s`、Judge `16.72s`
- **Prosecutor 提出的 4 项指控**（全部局限于仅能看到的前 3 个 CLI 文件）：
  1. `[major] packages/cli/src/terminalCourt.ts:86` — 默认有罪分支落入（注：`VerdictType` 是联合类型 `'GUILTY' | 'NOT_GUILTY' | 'PROBATION'`，三元穷尽分支在类型系统下实际安全，属低价值吹毛求疵）
  2. `[minor] packages/cli/src/args.ts:65` — `--lang javascript` 前缀 `startsWith('ja')` 误判为日语（低影响边界提示）
  3. `[minor] packages/cli/src/terminalCourt.ts:39` — 日语终端输出保留了 `files` 英文单词（与中文版一致，属风格吹毛求疵）
  4. `[minor] packages/cli/src/terminalCourt.ts:28` — **日语全角标题撑爆固定宽度 ASCII 边框**（真实存在的次要 UI 对齐瑕疵 ✓）
- **已知 4 项主要缺陷检出率**：**`0 / 4` (0.0%)**
- **判决不一致实锤**：
  - `Judge Agent` 原始输出：`verdict = "PROBATION"`, `integrityScore = 72`, `grade = "B"`
  - `VerdictPoster.tsx` 实际渲染：**`GUILTY`（罪名成立）** — 因为 `script.evidence` 中残留了 `EX-01` (`cli.test.ts:55` 空 catch 测试字符串)、`EX-02..04` (`forensicRules.ts` 规则描述字符串) 等 4 条 `critical` 静态假阳性！

---

## 三、阶段 0 结论与优化靶向

1. **首要解决覆盖率黑洞（阶段 1）**：彻底废除 `parseUnifiedDiff` 的 `60,000` 字符硬截断、补齐 GitHub API 分页与缺 `patch` 回源抓取，建立显式 `ReviewCoverage` 账本，把单次 Prompt 分块预算与全 PR 覆盖解耦。
2. **彻底重构多智能体职责与证据核验（阶段 2）**：
   - 取消 `Provide 2 to 4 accusations` 的凑数配额，消除空转的 `reasoning_tokens` 和吹毛求疵假阳性；
   - 为静态法医规则增加测试/规则自描述/字符串字面量降噪，静态命中仅作为待核验线索而非直接定罪证据；
   - 支持智能文件分块 + 受控并发（≤ 3）+ 按需只读源码上下文获取（精确锁定 PR `headSha` / `baseSha`）；
   - 将 Defense 从“搞笑洗地演员”升级为**独立证据核验官（Confirmed / Rejected / Uncertain）**，要求核对真实行号与代码语义。
3. **建立唯一确定性评分与判决源（阶段 3）**：所有渠道（庭审界面、海报、CLI、Markdown、Badge）共享同一个经核验后的 `VerifiedFinding[]` 与唯一 `computeCanonicalVerdict()` 函数，彻底消灭“72/74 分 B 级却盖有罪红章”的不一致缺陷。
