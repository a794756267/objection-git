# 01 - Objection.git V2 系统架构设计说明书

## 一、设计目标与核心取舍

Objection.git V1 的本质是一个“面向单次短提示词的角色扮演脚本生成器”：Diff 在拉取、解析和提示词拼接三层被截断，检察官被强制要求凑满 2–4 条指控（`Provide 2 to 4 accusations`），辩护律师与法官仅做戏剧台词润色，而前端判决海报又绕过法官裁决直接使用未经核验的静态正则命中重算“有罪/无罪”，导致**覆盖率低、误报高、耗时久、渠道判决互相矛盾**。

Objection.git V2 在**完整保留像素法庭舞台、角色动画、Chiptune 音乐与分享海报体验**的前提下，将底层内核重构为**确定性程序取证 + 证据驱动多智能体审查 + 统一确定性判决约束**的工程级架构。

### 核心工程原则
1. **确定性工作交给普通代码，语义推理交给大模型**：分页拉取、完整结构化 Diff 解析、非源码/锁文件识别、风险排序、多 Hunk 拆分、静态噪音过滤、行号真实性校验、重复证据去重以及最终分数/判决一致性核算全部由确定性 TypeScript 代码执行，零 Token 消耗。
2. **绝不静默截断，诚实披露覆盖率**：无论 PR 有 21 个文件还是 149 个文件，先完成 100% 拉取与结构化解析；若受单次审查模式（如 `fast` 模式或预算上限）限制未能将全部文件送入 LLM，所有跳过文件均记录明确 `SkipReasonCode`，且对未 100% 覆盖的 PR 严禁签发误导性的完整 `NOT_GUILTY` 认证。
3. **取消强制指控配额，分离事实核验与法庭演出**：检察官面对干净代码必须输出 `{"findings": []}`（当候选缺陷为 0 时直接跳过冗余的辩护与法官 LLM 调用，大幅降低干净 PR 的误报与延迟）；辩护律师首先承担**客观证据质证员**职责（核对代码位置、上下文防护与语义误读，输出 `confirmed` / `rejected` / `uncertain`），随后才生成贴合事实的法庭台词。
4. **程序负责最终一致性约束**：所有展示渠道（庭审舞台 HUD、法官判词、判决海报 Canvas、CLI 终端、Markdown 报告、Shields 徽章及人机交互复核）共享唯一确定性函数 `computeCanonicalVerdict`。

---

## 二、V2 端到端数据流与多智能体架构图

```mermaid
flowchart TD
    A["GitHub PR / Commit / 本地 Git Diff"] --> B["1. Forensic Clerk 书记员 (确定性取证)"]
    B --> B1["分页拉取全部文件 (per_page=100) + 锁定 baseSha/headSha"]
    B1 --> B2["完整结构化 Diff 解析 (无 60KB 截断) + 覆盖率基座"]
    B2 --> B3["静态规则扫描 + 测试/字典/注释噪音抑制 (filterStaticForensicHints)"]
    B3 --> B4["风险评分 + 子系统亲和聚类 + 超长文件多 Hunk 无损拆分 (planReviewChunks)"]

    B4 --> C["2. Prosecutor 检察官 (受控并发分块审查 <=3)"]
    C <-->|"只读受限检索 (head/base 源码窗口 + 跨文件相对导入符号)"| CTX["BoundedContextTracker (SHA 锁定 + 敏感路径拦截 + 防注入封装)"]
    C --> D["确定性行号校验 (verifyAndExtractDiffLocation) + 跨块去重 (deduplicateFindings)"]

    D -->|"候选缺陷 = 0"| FAST_CLEAN["零指控快速通道 (省去冗余辩方/法官调用)"]
    D -->|"候选缺陷 > 0"| E["3. Defense Attorney 辩护律师 (源码上下文交叉质证)"]
    E <-->|"读取涉案位置周边完整源码"| CTX
    E -->|"逐条标记 confirmed / rejected / uncertain"| F["4. Judge 大法官 (分歧裁决 + 修复优先级排序)"]

    FAST_CLEAN --> G["5. Canonical Verdict Engine (唯一确定性评分与判决计算)"]
    F --> G
    G --> H["6. Human-in-the-Loop 人机协同复核 (幂等采纳/驳回/调级/单条重审)"]
    H --> I["全渠道一致输出：庭审舞台 / 判决海报 Canvas / CLI / Markdown / 徽章"]
```

---

## 三、核心模块职责与依赖关系

`packages/core/src/` 采用高内聚、低冲突的模块化拆分（同时最大限度避免与待合并日语本地化 PR #4 产生文件冲突）：

| 模块路径 | 角色/层级 | 核心职责 |
| :--- | :--- | :--- |
| `types.ts` | 核心契约 | 定义 `ReviewCoverage`、`SkippedFileRecord`、`ReviewTelemetry`、`FindingVerificationStatus`、`HumanFindingOverride`、`ContextProvider` 等 V2 类型，向下兼容 V1 字段。 |
| `githubFetcher.ts` | 数据获取 | 多页 PR 文件拉取、超时与退避重试、Rate Limit 提示、缺失 `patch` 分类与有界源码恢复、锁定 `baseSha`/`headSha` 的 `createGitHubContextProvider` 及敏感路径黑名单 `isSensitiveFilePath`。 |
| `diffParser.ts` | 解析引擎 | 完整 Unified Diff 结构化解析，区分源码文件、锁文件/产物、二进制文件与零改动纯重命名文件。 |
| `coverage.ts` | 覆盖率核算 | `buildReviewCoverage` 汇总全链路文件计数、跳过原因、覆盖率比例与 `complete` / `partial` / `degraded_offline` 状态。 |
| `reviewPlanner.ts` | 书记员规划 | `scoreFileRisk` 确定性风险打分、按包/目录亲和度分块、超长多 Hunk 文件顺序切分（防止尾部代码丢失）、生成全 PR 文件索引摘要。 |
| `contextTools.ts` | 上下文与安全 | `BoundedContextTracker`（严格限制读取次数、总字符数与超时）、主动提取周边函数窗口与跨文件相对导入定义（`gatherProactiveChunkContext`）、确定性代码定位核验（`verifyAndExtractDiffLocation`）以及防提示注入隔离封装（`wrapUntrustedCodeBlock`）。 |
| `verdictEngine.ts` | 证据与判决 | `filterStaticForensicHints` 静态误报抑制、`deduplicateFindings` 跨分块/跨来源证据去重、`computeCanonicalVerdict` 唯一确定性判决计算、`applyHumanOverridesToScript` 幂等人机裁量引擎。 |
| `reviewEngineV2.ts` | 多智能体编排 | 实现 `fast` / `deep` 双模式编排、并发限制、单次审查调用预算守卫、推理模型 `reasoning_effort` 自适应回退、结构化 JSON 修复解析、单条问题重审 `reReviewSingleFinding` 及完整 `ReviewTelemetry` 采集。 |
| `packages/cli/src/*` | 终端与本地服务 | 新增 `--llm`、`--mode <fast\|deep>`、`--max-calls`，实现严格限制在仓库根目录内的本地只读 `createLocalGitContextProvider`，升级 `/api/llm-proxy` Token 统计透传与 `/api/local-context` 接口。 |
| `packages/web/src/*` | 像素法庭前端 | 移除 `VerdictPoster.tsx` 独立重算判决的缺陷；新增 Fast/Deep 模式与预算设置、实时审查可观测面板、部分审查警示横幅、完整审计台账抽屉以及 AI 原始结果 vs 人工复核结果的对比展示。 |

---

## 四、统一证据生命周期与确定性判决规则

### 4.1 证据状态机 (`FindingVerificationStatus`)
- `static_hint`：静态正则初步命中（仅作为提供给检察官的线索，在 LLM 模式下不直接扣分或定罪）。
- `llm_candidate`：检察官分块审查提出并通过了确定性文件/行号存在性校验的候选指控。
- `confirmed`：经辩护律师与法官核实证据确凿（或用户人工点击“采纳指控”）的成立缺陷——**唯一参与全额扣分及触发 `critical -> GUILTY` 的状态**。
- `uncertain`：触发条件依赖外部未知调用契约、当前上下文不足以定案的存疑风险（仅计入最多 `-9` 分的谨慎提示分，绝不直接触发有罪判决）。
- `rejected`：被静态过滤器识别为测试固件/字典字符串/注释噪音，或被辩护律师用源码上下文证伪，或被用户人工驳回的误报（保留在 `allFindings` 审计台账中备查，**扣分为 0**）。

### 4.2 唯一确定性量刑公式 (`computeCanonicalVerdict`)
1. **清白指数 (`integrityScore`)**：初始 `100` 分；每个 `confirmed` 指控按严重度扣除 `critical: -26`、`major: -14`、`minor: -6`；每个 `uncertain` 项扣除 `-3`（上限 `-9`）；限制在 `[0, 100]`。
2. **等级 (`grade`)**：`S (>=92)`、`A (>=80)`、`B (>=66)`、`C (>=50)`、`D (>=30)`、`F (<30)`。
3. **最终判决 (`verdict`)**：
   - 若存在任意 **`confirmed` 且 `critical`** 的指控，或 `integrityScore < 52` $\rightarrow$ **`GUILTY`（有罪）**（且该 `critical` 证据必然存在于 `verdict.charges` 与 `script.evidence` 中，彻底消灭“隐藏严重证据导致 74 分判有罪”的矛盾）。
   - 否则若 `integrityScore >= 80`：
     - 若 `coverage.completionStatus === 'complete'` $\rightarrow$ **`NOT_GUILTY`（无罪）**；
     - 若 `coverage.completionStatus !== 'complete'` $\rightarrow$ **`PROBATION`（缓刑复核，标记 `isIncompleteReview: true`）**，严禁对未完整审查的 PR 给出无罪背书。
   - 其余情况（`52 <= integrityScore < 80` 且无已确认高危问题） $\rightarrow$ **`PROBATION`（缓刑合并）**。
