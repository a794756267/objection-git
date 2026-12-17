import {
  createBoundedContextTracker,
  gatherProactiveChunkContext,
  PROMPT_INJECTION_GUARD_NOTICE,
  verifyAndExtractDiffLocation,
  wrapUntrustedCodeBlock,
} from './contextTools.js';
import { buildReviewCoverage } from './coverage.js';
import { parseUnifiedDiff } from './diffParser.js';
import { runForensicAnalysis } from './forensicRules.js';
import { buildOfflineTrialScript, generateCaseNumber, getRoleNames } from './offlineEngine.js';
import { getEffectiveFilePath, planReviewChunks } from './reviewPlanner.js';
import type {
  AgentTraceEntry,
  ApiCallMetric,
  AttributionType,
  CaseInput,
  CaseMetadata,
  EvidenceCategory,
  EvidenceItem,
  EvidenceSeverity,
  FindingVerificationStatus,
  Locale,
  MultiAgentConfig,
  ReviewMode,
  ReviewTelemetry,
  RoleModelConfig,
  SkippedFileRecord,
  TrialBeat,
  TrialScript,
} from './types.js';
import {
  computeCanonicalVerdict,
  deduplicateFindings,
  filterStaticForensicHints,
} from './verdictEngine.js';

export interface V2ProgressCallback {
  (trace: AgentTraceEntry[], telemetry?: ReviewTelemetry): void;
}

interface LLMMessage {
  role: 'system' | 'user';
  content: string;
}

interface RawLLMCallResult {
  text: string;
  metric: ApiCallMetric;
}

export function extractJsonFromLlm<T>(rawText: string): T | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const candidates: string[] = [];
  const fenceMatches = trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi);
  for (const m of fenceMatches) {
    if (m[1]?.trim()) candidates.push(m[1].trim());
  }
  candidates.push(trimmed);

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const cand of candidates) {
    try {
      return JSON.parse(cand) as T;
    } catch {
      // Attempt light trailing-comma cleanup
      try {
        const repaired = cand.replace(/,\s*([}\]])/g, '$1');
        return JSON.parse(repaired) as T;
      } catch {
        // continue
      }
    }
  }
  return null;
}

function resolveRoleModel(
  config: MultiAgentConfig,
  role: 'prosecutor' | 'defense' | 'judge',
): RoleModelConfig {
  if (!config.perRoleOverride) return config.defaultModel;
  if (role === 'prosecutor' && config.prosecutorModel?.model) return config.prosecutorModel;
  if (role === 'defense' && config.defenseModel?.model) return config.defenseModel;
  if (role === 'judge' && config.judgeModel?.model) return config.judgeModel;
  return config.defaultModel;
}

export async function callLLMWithTelemetry(params: {
  stage: string;
  cfg: RoleModelConfig;
  messages: LLMMessage[];
  temperature: number;
  timeoutMs: number;
  reasoningEffort?: 'low' | 'medium' | 'high';
  proxyUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<RawLLMCallResult> {
  const { stage, cfg, messages, temperature, timeoutMs, reasoningEffort, proxyUrl } = params;
  const doFetch = params.fetchImpl ?? fetch;
  const t0 = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (proxyUrl) {
      const res = await doFetch(proxyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: cfg, messages, temperature }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`LLM proxy HTTP ${res.status}: ${errText.slice(0, 200)}`);
      }
      const data = (await res.json()) as {
        text?: string;
        error?: string;
        usage?: {
          promptTokens?: number;
          completionTokens?: number;
          reasoningTokens?: number;
          cachedTokens?: number;
          totalTokens?: number;
        };
      };
      if (data.error) throw new Error(data.error);
      const text = data.text ?? '';
      return {
        text,
        metric: {
          stage,
          model: cfg.model,
          durationMs: Date.now() - t0,
          promptTokens: data.usage?.promptTokens ?? 0,
          completionTokens: data.usage?.completionTokens ?? 0,
          reasoningTokens: data.usage?.reasoningTokens ?? 0,
          cachedTokens: data.usage?.cachedTokens ?? 0,
          totalTokens: data.usage?.totalTokens ?? 0,
          success: true,
        },
      };
    }

    const base = cfg.baseUrl.replace(/\/+$/, '');

    if (cfg.provider === 'anthropic') {
      const systemPrompt = messages.find((m) => m.role === 'system')?.content ?? '';
      const userPrompt = messages
        .filter((m) => m.role === 'user')
        .map((m) => m.content)
        .join('\n\n');

      const res = await doFetch(`${base}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': cfg.apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model: cfg.model,
          max_tokens: 2800,
          temperature,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`Anthropic HTTP ${res.status}: ${txt.slice(0, 220)}`);
      }
      const json = (await res.json()) as {
        content?: Array<{ type: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const pTok = json.usage?.input_tokens ?? 0;
      const cTok = json.usage?.output_tokens ?? 0;
      return {
        text: json.content?.map((c) => c.text ?? '').join('\n') ?? '',
        metric: {
          stage,
          model: cfg.model,
          durationMs: Date.now() - t0,
          promptTokens: pTok,
          completionTokens: cTok,
          reasoningTokens: 0,
          cachedTokens: 0,
          totalTokens: pTok + cTok,
          success: true,
        },
      };
    }

    if (cfg.provider === 'gemini') {
      const systemPrompt = messages.find((m) => m.role === 'system')?.content ?? '';
      const userPrompt = messages
        .filter((m) => m.role === 'user')
        .map((m) => m.content)
        .join('\n\n');
      const url = `${base}/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
      const res = await doFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature, responseMimeType: 'application/json' },
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`Gemini HTTP ${res.status}: ${txt.slice(0, 220)}`);
      }
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          thoughtsTokenCount?: number;
          totalTokenCount?: number;
        };
      };
      const pTok = json.usageMetadata?.promptTokenCount ?? 0;
      const cTok = json.usageMetadata?.candidatesTokenCount ?? 0;
      const rTok = json.usageMetadata?.thoughtsTokenCount ?? 0;
      return {
        text: json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('\n') ?? '',
        metric: {
          stage,
          model: cfg.model,
          durationMs: Date.now() - t0,
          promptTokens: pTok,
          completionTokens: cTok,
          reasoningTokens: rTok,
          cachedTokens: 0,
          totalTokens: json.usageMetadata?.totalTokenCount ?? pTok + cTok,
          success: true,
        },
      };
    }

    // OpenAI-compatible (including step-5, OpenAI, DeepSeek, Ollama /v1, OpenRouter)
    const endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (cfg.apiKey.trim()) {
      headers.Authorization = `Bearer ${cfg.apiKey.trim()}`;
    }

    const reqPayload: Record<string, unknown> = {
      model: cfg.model,
      temperature,
      messages,
    };
    if (reasoningEffort) {
      reqPayload.reasoning_effort = reasoningEffort;
    }

    let res = await doFetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(reqPayload),
      signal: controller.signal,
    });

    // If a non-reasoning OpenAI-compatible provider rejects `reasoning_effort` with HTTP 400, retry cleanly without it
    if (!res.ok && res.status === 400 && reasoningEffort) {
      const errTxt = await res.text().catch(() => '');
      if (/reasoning_effort|unknown|unrecognized|extra_forbidden/i.test(errTxt)) {
        delete reqPayload.reasoning_effort;
        res = await doFetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(reqPayload),
          signal: controller.signal,
        });
      } else {
        clearTimeout(timer);
        throw new Error(`LLM HTTP ${res.status}: ${errTxt.slice(0, 220)}`);
      }
    }
    clearTimeout(timer);

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`LLM HTTP ${res.status}: ${txt.slice(0, 220)}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
        prompt_tokens_details?: { cached_tokens?: number };
        completion_tokens_details?: { reasoning_tokens?: number };
      };
    };

    const pTok = json.usage?.prompt_tokens ?? 0;
    const cTok = json.usage?.completion_tokens ?? 0;
    const rTok = json.usage?.completion_tokens_details?.reasoning_tokens ?? 0;
    const cachedTok = json.usage?.prompt_tokens_details?.cached_tokens ?? 0;

    return {
      text: json.choices?.[0]?.message?.content ?? '',
      metric: {
        stage,
        model: cfg.model,
        durationMs: Date.now() - t0,
        promptTokens: pTok,
        completionTokens: cTok,
        reasoningTokens: rTok,
        cachedTokens: cachedTok,
        totalTokens: json.usage?.total_tokens ?? pTok + cTok,
        success: true,
      },
    };
  } catch (err) {
    clearTimeout(timer);
    const errMsg = err instanceof Error ? err.message : String(err);
    throw Object.assign(new Error(errMsg), {
      failedMetric: {
        stage,
        model: cfg.model,
        durationMs: Date.now() - t0,
        promptTokens: 0,
        completionTokens: 0,
        reasoningTokens: 0,
        cachedTokens: 0,
        totalTokens: 0,
        success: false,
        error: errMsg.slice(0, 200),
      } satisfies ApiCallMetric,
    });
  }
}

async function runWithConcurrencyLimit<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const limit = Math.max(1, Math.min(concurrency, items.length));

  const runners = Array.from({ length: limit }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

const VALID_CATEGORIES = new Set<EvidenceCategory>([
  'security',
  'reliability',
  'maintainability',
  'testing',
  'vibe_sin',
  'logic',
  'concurrency',
  'resource_leak',
  'boundary',
  'i18n',
  'cross_file',
]);

function coerceCategory(raw?: string): EvidenceCategory {
  if (raw && VALID_CATEGORIES.has(raw as EvidenceCategory)) {
    return raw as EvidenceCategory;
  }
  return 'logic';
}

function coerceSeverity(raw?: string): EvidenceSeverity {
  if (raw === 'critical' || raw === 'major' || raw === 'minor') return raw;
  return 'major';
}

function coerceAttribution(raw?: string): AttributionType {
  if (raw === 'introduced_by_pr' || raw === 'pre_existing' || raw === 'uncertain') return raw;
  return 'introduced_by_pr';
}

interface ProsecutorChunkResponse {
  findings?: Array<{
    filePath: string;
    lineStart: number;
    lineEnd?: number;
    category?: string;
    severity: string;
    attribution?: string;
    title: string;
    rootCause?: string;
    triggerCondition?: string;
    impact?: string;
    remediation?: string;
    prosecutorSpeech?: string;
    speech?: string;
    confidence?: number;
    needsMoreContext?: boolean;
    requestedContextFile?: string;
  }>;
  accusations?: ProsecutorChunkResponse['findings'];
}

interface DefenseVerificationResponse {
  witnessExcuse?: string;
  verifications?: Array<{
    findingId: string;
    status: 'confirmed' | 'rejected' | 'uncertain';
    adjustedSeverity?: 'critical' | 'major' | 'minor';
    technicalReason: string;
    defenseSpeech: string;
  }>;
  rebuttals?: Array<{
    targetTitle?: string;
    speech: string;
    isValidDefense?: boolean;
  }>;
  signatureQuote?: string;
}

interface JudgeDeliberationResponse {
  rulings?: Array<{
    findingId: string;
    finalStatus: 'confirmed' | 'rejected' | 'uncertain';
    finalSeverity?: 'critical' | 'major' | 'minor';
  }>;
  closingSpeech: string;
  remediationOrder?: string[];
  prosecutorQuote?: string;
}

function buildCourtroomBeatsV2(params: {
  locale: Locale;
  metadata: CaseMetadata;
  caseNumber: string;
  prosecutorModelName: string;
  defenseModelName: string;
  judgeModelName: string;
  activeEvidence: EvidenceItem[];
  rejectedCount: number;
  witnessExcuse?: string;
  verdictSummary: TrialScript['verdict'];
}): TrialBeat[] {
  const {
    locale,
    metadata,
    caseNumber,
    prosecutorModelName,
    defenseModelName,
    judgeModelName,
    activeEvidence,
    rejectedCount,
    witnessExcuse,
    verdictSummary,
  } = params;
  const names = getRoleNames(locale);
  const beats: TrialBeat[] = [];
  let idx = 1;
  const push = (b: Omit<TrialBeat, 'id'>) => beats.push({ id: `v2-beat-${idx++}`, ...b });

  push({
    speaker: 'judge',
    speakerName: names.judge,
    pose: 'gavel',
    camera: 'judge',
    sfx: 'gavel',
    bgm: 'lobby',
    text:
      locale === 'zh'
        ? `肃静！最高代码法院 V2 合议庭现开庭审理 [${caseNumber}]：《${metadata.title}》（共 ${metadata.filesChanged} 个文件，+${metadata.additions} / -${metadata.deletions} 行）。`
        : locale === 'ja'
          ? `粛静！最高コード裁判所 V2 合議法廷、ただいま開廷します。事件番号 [${caseNumber}]「${metadata.title}」（全 ${metadata.filesChanged} ファイル、+${metadata.additions} / -${metadata.deletions} 行）。`
          : `Order! Supreme Code Court V2 is in session for [${caseNumber}]: "${metadata.title}" (${metadata.filesChanged} files, +${metadata.additions} / -${metadata.deletions}).`,
  });

  push({
    speaker: 'witness',
    speakerName: `${names.witness} (@${metadata.author})`,
    pose: 'sweating',
    camera: 'witness',
    text:
      witnessExcuse ||
      (locale === 'zh'
        ? `法官大人，这次提交 "${metadata.commitMessage}" 所有构建和测试都通过了，请明察！`
        : locale === 'ja'
          ? `裁判長、今回のコミット「${metadata.commitMessage}」はビルドもテストもすべて通っています。どうかご明察を！`
          : `Your Honor, "${metadata.commitMessage}" compiled cleanly and passed local checks!`),
  });

  if (activeEvidence.length === 0) {
    push({
      speaker: 'prosecutor',
      speakerName: `${names.prosecutor} [${prosecutorModelName}]`,
      pose: 'sweating',
      camera: 'prosecutor',
      bgm: 'examination',
      sfx: 'shock',
      text:
        locale === 'zh'
          ? rejectedCount > 0
            ? `哼……检方原本提出了 ${rejectedCount} 项疑点，但在完整代码上下文核验面前均未构成实质缺陷……`
            : '法医书记员与检方已逐块核查全部变更代码……居然没有抓到任何确凿的逻辑漏洞或安全隐患？！'
          : locale === 'ja'
            ? rejectedCount > 0
              ? `ふん……検察は当初 ${rejectedCount} 件の疑いを提起しましたが、完全なコード文脈での検証を前に、いずれも実質的な欠陥には至りませんでした……`
              : '法医書記官と検察はすべての変更 hunk を一件ずつ精査しました……それなのに、確たる論理バグもセキュリティ欠陥も一件も挙がらないとは？！'
            : rejectedCount > 0
            ? `Hmph... Prosecution raised ${rejectedCount} initial suspicion(s), yet full code context verification cleared every single one...`
            : 'Forensics and Prosecution audited every changed hunk... and found zero concrete bugs or security flaws?!',
    });

    push({
      speaker: 'defense',
      speakerName: `${names.defense} [${defenseModelName}]`,
      pose: 'pointing',
      camera: 'defense',
      cutIn: 'OBJECTION',
      sfx: 'objection',
      bgm: 'pursuit',
      speedlines: true,
      text:
        locale === 'zh'
          ? '异议！没有事实依据的臆测在 V2 法庭上绝不成立！我方当事人的代码经受住了全量证据链检验！'
          : locale === 'ja'
            ? '異議あり！根拠なき憶測はこの V2 法廷では一切認められません！被告のコードは全量の証拠連鎖による検証に耐え抜きました！'
            : 'OBJECTION! Speculation without code proof has no standing in this court! My client’s diff withstood full forensic verification!',
    });
  } else {
    push({
      speaker: 'prosecutor',
      speakerName: `${names.prosecutor} [${prosecutorModelName}]`,
      pose: 'smug',
      camera: 'prosecutor',
      bgm: 'examination',
      text:
        locale === 'zh'
          ? `检方已完成全量分块取证！经去重与交叉质证，现就 ${activeEvidence.length} 项具有真实代码证据的问题提起公诉${rejectedCount > 0 ? `（另有 ${rejectedCount} 项无根据疑点已当庭撤回）` : ''}！`
          : locale === 'ja'
            ? `検察は全量のチャンク取証を完了しました！重複排除と交叉尋問を経て、実際のコード証拠を伴う ${activeEvidence.length} 件の問題を公訴します${rejectedCount > 0 ? `（ほかに根拠のない疑い ${rejectedCount} 件は当廷で撤回済み）` : ''}！`
            : `Prosecution completed full chunked forensics! Presenting ${activeEvidence.length} evidence-backed finding(s)${rejectedCount > 0 ? ` (${rejectedCount} false alarm(s) dismissed)` : ''}!`,
    });

    const showcased = activeEvidence.slice(0, 6);
    showcased.forEach((item, i) => {
      const damage =
        item.verificationStatus === 'uncertain'
          ? 3
          : item.severity === 'critical'
            ? 26
            : item.severity === 'major'
              ? 14
              : 6;

      push({
        speaker: 'prosecutor',
        speakerName: `${names.prosecutor} [${prosecutorModelName}]`,
        pose: i % 2 === 0 ? 'pointing' : 'desk_slam',
        camera: 'prosecutor',
        cutIn: i === 0 ? 'OBJECTION' : item.severity === 'critical' ? 'HOLD_IT' : undefined,
        evidenceId: item.id,
        damageToIntegrity: damage,
        sfx: i === 0 ? 'objection' : 'desk_slam',
        bgm: i >= 1 ? 'pursuit' : undefined,
        speedlines: item.severity === 'critical',
        text: `[${item.id} · ${item.filePath}:${item.lineStart}] ${item.prosecutorArgument}`,
      });

      push({
        speaker: 'defense',
        speakerName: `${names.defense} [${defenseModelName}]`,
        pose: item.verificationStatus === 'uncertain' ? 'pointing' : 'sweating',
        camera: 'defense',
        cutIn: item.verificationStatus === 'uncertain' ? 'HOLD_IT' : 'TAKE_THAT',
        evidenceId: item.id,
        sfx: 'desk_slam',
        text: item.defenseExcuse,
        interactiveDecision: {
          findingId: item.id,
          prompt:
            locale === 'zh'
              ? `主审法官复核 [${item.id}]「${item.title}」（${item.filePath}:${item.lineStart}）：是否维持该指控？`
              : locale === 'ja'
                ? `主審裁判官による再確認 [${item.id}]「${item.title}」（${item.filePath}:${item.lineStart}）：この告発を維持しますか？`
                : `Presiding Judge review for [${item.id}] "${item.title}" (${item.filePath}:${item.lineStart}):`,
          sustainLabel:
            locale === 'zh' ? '维持指控 (Confirmed)' : locale === 'ja' ? '告発を維持 (Confirmed)' : 'Confirm Finding',
          overruleLabel:
            locale === 'zh'
              ? '驳回误报 (Reject FP)'
              : locale === 'ja'
                ? '誤検知として棄却 (Reject FP)'
                : 'Dismiss as False Positive',
          sustainDelta: 0,
          overruleDelta: 0,
          sustainReply:
            locale === 'zh'
              ? `已锁定 [${item.id}] 为成立缺陷，计入最终判决清单。`
              : locale === 'ja'
                ? `[${item.id}] を確定した欠陥として登録し、最終判決リストに計上しました。`
                : `[${item.id}] locked as Confirmed defect in the final verdict.`,
          overruleReply:
            locale === 'zh'
              ? `已将 [${item.id}] 标记为驳回（误报），扣分已实时返还。`
              : locale === 'ja'
                ? `[${item.id}] を棄却（誤検知）として処理し、減点をリアルタイムで返還しました。`
                : `[${item.id}] dismissed as False Positive; integrity score restored.`,
        },
      });
    });
  }

  push({
    speaker: 'judge',
    speakerName: `${names.judge} [${judgeModelName}]`,
    pose: 'gavel',
    camera: 'judge',
    cutIn: verdictSummary.verdict === 'NOT_GUILTY' ? 'NOT_GUILTY' : 'GUILTY',
    sfx: 'verdict',
    bgm: 'verdict',
    text: verdictSummary.judgeClosing,
  });

  return beats;
}

/**
 * Objection.git V2 Intelligent Code Review Engine:
 * - Complete diff parsing & deterministic risk-ranked chunk planning
 * - Bounded proactive & on-demand code context lookup (pinned to baseSha/headSha)
 * - Controlled concurrent Prosecutor chunk analysis (zero forced accusation quotas!)
 * - Deterministic location verification + Defense Attorney evidence validation
 * - Judge deliberation + Canonical deterministic verdict engine
 */
export async function runReviewEngineV2(
  input: CaseInput,
  locale: Locale,
  config: MultiAgentConfig,
  options?: { onProgress?: V2ProgressCallback; fetchImpl?: typeof fetch },
): Promise<TrialScript> {
  const reviewStartMs = Date.now();
  const reviewMode: ReviewMode = config.reviewMode ?? 'deep';
  const parsed = parseUnifiedDiff(input.diff);

  // Offline path when LLM is disabled or unconfigured
  if (!config.enabled || !config.defaultModel.model.trim()) {
    return buildOfflineTrialScript(input, locale);
  }

  const totalKnownFiles =
    input.totalFilesInPr ??
    Math.max(
      (parsed.allFiles ?? parsed.files).length + (input.preSkippedFiles?.length ?? 0),
      parsed.files.length,
    );

  const metadata: CaseMetadata = {
    id: `case-${Date.now()}`,
    title:
      input.title?.trim() ||
      (locale === 'zh' ? '代码审查公诉案' : locale === 'ja' ? 'コードレビュー公訴事件' : 'Code Review Indictment'),
    source: input.source,
    repoName: input.repoName?.trim() || 'local/repository',
    refLabel: input.refLabel?.trim() || 'HEAD',
    author: input.author?.trim() || 'anonymous-dev',
    commitMessage: input.commitMessage?.trim() || input.title?.trim() || 'commit',
    url: input.url,
    baseSha: input.baseSha,
    headSha: input.headSha,
    filesChanged: totalKnownFiles,
    additions: parsed.totalAdditions,
    deletions: parsed.totalDeletions,
    timestamp: new Date().toISOString(),
  };

  const caseNumber = generateCaseNumber(
    `${metadata.repoName}:${metadata.refLabel}:${metadata.headSha ?? metadata.commitMessage}`,
  );
  const names = getRoleNames(locale);
  const langName = locale === 'zh' ? 'Simplified Chinese (简体中文)' : locale === 'ja' ? 'Japanese (日本語)' : 'English';

  const maxApiCalls = config.maxApiCalls ?? (reviewMode === 'fast' ? 4 : 12);
  const maxConcurrency = Math.max(1, Math.min(3, config.maxConcurrency ?? 3));
  const requestTimeoutMs = config.requestTimeoutMs ?? 180_000;
  const analyticalTemp = config.temperature ?? 0.2;

  const pModel = resolveRoleModel(config, 'prosecutor');
  const dModel = resolveRoleModel(config, 'defense');
  const jModel = resolveRoleModel(config, 'judge');

  // Stage 1: Forensic Clerk (deterministic parse + static noise filter + chunk plan)
  const clerkStart = Date.now();
  const rawStatic = runForensicAnalysis(parsed, metadata, locale);
  const filteredStatic = filterStaticForensicHints(rawStatic, parsed, {
    promoteRemainingToConfirmed: false,
  });
  const activeStaticHints = filteredStatic.filter((s) => s.verificationStatus === 'static_hint');
  const staticAnalyzedFiles = parsed.files.map((f) => getEffectiveFilePath(f));

  // Reserve up to 2 calls for Defense + Judge when planning Prosecutor chunk cap
  const maxProsecutorChunks =
    reviewMode === 'fast'
      ? Math.min(2, Math.max(1, maxApiCalls - 1))
      : Math.max(1, maxApiCalls - 2);

  const plan = planReviewChunks(parsed, {
    mode: reviewMode,
    maxChunks: maxProsecutorChunks,
    maxChunkChars: reviewMode === 'fast' ? 16_000 : 22_000,
    maxSingleFileChars: reviewMode === 'fast' ? 12_000 : 16_500,
  });

  const contextTracker = createBoundedContextTracker(input.contextProvider, {
    maxReads: reviewMode === 'fast' ? 4 : 32,
    maxTotalChars: reviewMode === 'fast' ? 12_000 : 60_000,
    timeoutMs: 8_000,
  });

  const telemetry: ReviewTelemetry = {
    reviewMode,
    totalDurationMs: 0,
    apiCallsCount: 0,
    failedCallsCount: 0,
    promptTokens: 0,
    completionTokens: 0,
    reasoningTokens: 0,
    cachedTokens: 0,
    totalTokens: 0,
    contextFilesRead: [],
    chunksProcessed: 0,
    chunksTotal: plan.chunks.length,
    currentStage: 'clerk',
    calls: [],
  };

  const trace: AgentTraceEntry[] = [
    {
      stage: 'clerk',
      roleLabel:
        locale === 'zh'
          ? '法医书记员 (全量取证)'
          : locale === 'ja'
            ? '法医書記官 (全量取証)'
            : 'Forensic Clerk (Full Intake)',
      modelLabel: `Deterministic Parser + ${plan.chunks.length} Chunk(s)`,
      status: 'done',
      summary:
        locale === 'zh'
          ? `解析 ${parsed.files.length}/${totalKnownFiles} 个可审文件，规划 ${plan.chunks.length} 个审查分块，过滤静态噪音 ${rawStatic.length - activeStaticHints.length} 条`
          : locale === 'ja'
            ? `審査対象 ${parsed.files.length}/${totalKnownFiles} ファイルを解析し、${plan.chunks.length} 個の審査チャンクに分割、静的なノイズ ${rawStatic.length - activeStaticHints.length} 件を除外`
            : `Parsed ${parsed.files.length}/${totalKnownFiles} reviewable files into ${plan.chunks.length} chunk(s); suppressed ${rawStatic.length - activeStaticHints.length} static noise hit(s)`,
      durationMs: Math.max(1, Date.now() - clerkStart),
      filesProcessed: parsed.files.length,
      filesTotal: totalKnownFiles,
    },
    {
      stage: 'prosecutor',
      roleLabel: names.prosecutor,
      modelLabel: `${pModel.provider}:${pModel.model}`,
      status: 'pending',
      summary:
        locale === 'zh'
          ? '等待并发分块审查...'
          : locale === 'ja'
            ? 'チャンク並列審査の開始待ち...'
            : 'Queued for chunked defect analysis...',
      filesProcessed: 0,
      filesTotal: plan.fullyPlannedFiles.length + plan.partiallyPlannedFiles.length,
    },
    {
      stage: 'defense',
      roleLabel: names.defense,
      modelLabel: `${dModel.provider}:${dModel.model}`,
      status: 'pending',
      summary:
        locale === 'zh'
          ? '等待交叉核验证据...'
          : locale === 'ja'
            ? '証拠の交叉検証待ち...'
            : 'Waiting to verify candidate findings...',
    },
    {
      stage: 'judge',
      roleLabel: names.judge,
      modelLabel: `${jModel.provider}:${jModel.model}`,
      status: 'pending',
      summary:
        locale === 'zh'
          ? '等待合议与确定性宣判...'
          : locale === 'ja'
            ? '合議と確定判決の待機中...'
            : 'Waiting for final adjudication...',
    },
  ];

  const emitProgress = () => {
    telemetry.totalDurationMs = Date.now() - reviewStartMs;
    telemetry.contextFilesRead = contextTracker.getFilesRead();
    options?.onProgress?.(
      trace.map((t) => ({ ...t })),
      { ...telemetry, calls: [...telemetry.calls] },
    );
  };
  emitProgress();

  const recordMetric = (metric: ApiCallMetric) => {
    telemetry.calls.push(metric);
    telemetry.apiCallsCount += 1;
    if (!metric.success) telemetry.failedCallsCount += 1;
    telemetry.promptTokens += metric.promptTokens;
    telemetry.completionTokens += metric.completionTokens;
    telemetry.reasoningTokens += metric.reasoningTokens;
    telemetry.cachedTokens += metric.cachedTokens;
    telemetry.totalTokens += metric.totalTokens;
  };

  const invokeBoundedLLM = async <T>(
    stage: string,
    cfg: RoleModelConfig,
    messages: LLMMessage[],
    temp: number,
    stageReasoningEffort?: 'low' | 'medium' | 'high',
  ): Promise<{ parsed: T | null; rawText: string; error?: string }> => {
    const maxAttempts = 2; // 1 initial + 1 retry on transient failure / malformed JSON
    let lastErr = 'Unknown LLM error';

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (telemetry.apiCallsCount >= maxApiCalls) {
        return {
          parsed: null,
          rawText: '',
          error: `Per-review API call budget reached (${maxApiCalls})`,
        };
      }

      const effectiveEffort =
        attempt === 0 ? (stageReasoningEffort ?? config.reasoningEffort) : 'medium';
      try {
        const { text, metric } = await callLLMWithTelemetry({
          stage: attempt === 0 ? stage : `${stage}:retry`,
          cfg,
          messages,
          temperature: temp,
          timeoutMs: requestTimeoutMs,
          reasoningEffort: effectiveEffort,
          proxyUrl: config.proxyUrl,
          fetchImpl: options?.fetchImpl,
        });
        recordMetric(metric);
        const obj = extractJsonFromLlm<T>(text);
        if (obj !== null) {
          return { parsed: obj, rawText: text };
        }
        lastErr = 'Invalid JSON structure from model';
      } catch (err) {
        const failedMetric = (err as { failedMetric?: ApiCallMetric })?.failedMetric;
        if (failedMetric) {
          recordMetric(failedMetric);
        } else {
          telemetry.apiCallsCount += 1;
          telemetry.failedCallsCount += 1;
        }
        lastErr = err instanceof Error ? err.message : String(err);
      }
    }

    return { parsed: null, rawText: '', error: lastErr };
  };

  // Edge case: PR contains only binary/lockfiles (0 reviewable diff chunks)
  if (plan.chunks.length === 0) {
    const coverage = buildReviewCoverage({
      input,
      parsed,
      staticAnalyzedFiles,
      fullyReviewedByLlm: [],
      partiallyReviewedByLlm: [],
      extraSkippedFiles: plan.budgetSkippedFiles,
      isOfflineMode: false,
      locale,
    });
    const { verdictSummary, activeEvidence } = computeCanonicalVerdict({
      allFindings: filteredStatic,
      coverage,
      caseNumber,
      locale,
    });
    trace[1].status = 'done';
    trace[1].summary =
      locale === 'zh'
        ? '无可审文本变更分块'
        : locale === 'ja'
          ? '審査対象となるテキスト変更のチャンクがありません'
          : 'No textual diff chunks to review';
    trace[2].status = 'done';
    trace[3].status = 'done';
    trace[3].summary = `${verdictSummary.verdict} (${verdictSummary.integrityScore}/100 · ${verdictSummary.grade})`;
    emitProgress();
    return {
      version: '2.0',
      locale,
      engineMode: 'multi_agent_llm',
      reviewMode,
      metadata,
      evidence: activeEvidence,
      allFindings: filteredStatic,
      coverage,
      telemetry,
      aiOriginalVerdict: structuredClone(verdictSummary),
      beats: buildCourtroomBeatsV2({
        locale,
        metadata,
        caseNumber,
        prosecutorModelName: pModel.model,
        defenseModelName: dModel.model,
        judgeModelName: jModel.model,
        activeEvidence,
        rejectedCount: 0,
        verdictSummary,
      }),
      verdict: verdictSummary,
      agentTrace: trace,
      rawDiff: input.diff,
    };
  }

  // Stage 2: Concurrent Prosecutor Chunk Review
  const prosecutorStart = Date.now();
  telemetry.currentStage = 'prosecutor';
  trace[1].status = 'running';
  trace[1].summary =
    locale === 'zh'
      ? `正在并发审查 ${plan.chunks.length} 个代码分块 (并发上限 ${maxConcurrency})...`
      : locale === 'ja'
        ? `${plan.chunks.length} 個のコードチャンクを並列審査中（同時実行上限 ${maxConcurrency}）...`
        : `Auditing ${plan.chunks.length} diff chunk(s) (concurrency <= ${maxConcurrency})...`;
  emitProgress();

  // Track multi-part files so a file is marked fully reviewed only if all its hunk parts succeeded
  const totalPartsPerFile = new Map<string, number>();
  for (const ch of plan.chunks) {
    for (const entry of ch.entries) {
      totalPartsPerFile.set(
        entry.filePath,
        Math.max(totalPartsPerFile.get(entry.filePath) ?? 1, entry.partsTotal ?? 1),
      );
    }
  }
  const succeededPartsPerFile = new Map<string, { count: number; anyTruncated: boolean }>();
  const runtimeSkippedFiles: SkippedFileRecord[] = [...plan.budgetSkippedFiles];
  let chunkSuccessCount = 0;
  let lastChunkError = '';

  const chunkFindingsNested = await runWithConcurrencyLimit(
    plan.chunks,
    maxConcurrency,
    async (chunk, chunkIdx) => {
      const chunkFilePaths = chunk.entries.map((e) => e.filePath);
      telemetry.currentFile = chunkFilePaths[0];
      trace[1].currentFile = chunkFilePaths[0];
      emitProgress();

      // Gather bounded proactive context (surrounding function lines + cross-file local imports) in deep mode
      const proactive =
        reviewMode === 'deep'
          ? await gatherProactiveChunkContext({
              chunkFiles: chunk.entries.map((e) => e.file),
              allDiffFiles: parsed.files,
              tracker: contextTracker,
              maxSnippetsForChunk: 2,
              reserveReadsFloor: 8,
            })
          : { formattedContext: '', fetchedRefs: [] };

      const chunkStaticHints = activeStaticHints
        .filter(
          (h) => chunkFilePaths.includes(h.filePath) && h.ruleId !== 'giant-diff-dump',
        )
        .slice(0, 6)
        .map((h) => `- [${h.ruleId}] ${h.filePath}:${h.lineStart} (${h.severity}): ${h.summary}`)
        .join('\n');

      const diffPayload = chunk.entries.map((e) => e.formattedDiff).join('\n\n');

      const sysPrompt = [
        `You are Prosecutor Lint Edgeworth, Principal Code Review Engineer in Objection.git V2.`,
        PROMPT_INJECTION_GUARD_NOTICE,
        `Your job is thorough, high-recall technical defect discovery on the Git diff chunk (Defense Attorney will verify your candidates afterward).`,
        `Trace execution paths step-by-step across the diff and any provided supplemental repository context:`,
        `1. Logic, boundary, indexOf/slice offset calculation, and null/undefined/primitive error handling (e.g., passing non-object/null thrown values into helper functions on adjacent lines that dereference properties like err.plugin/err.message).`,
        `2. Concurrency & async state hazards (e.g., mutating shared or context-level properties like errorHandler before an await and restoring in finally, where concurrent/re-entrant execution sees the wrong handler) and protocol/stream lifecycle bugs (e.g., calling HTTP/2 stream.destroy() with no error argument, which sends NGHTTP2_NO_ERROR and makes clients treat truncated mid-body timeouts as complete 200 OK responses).`,
        `3. Security flaws (prototype pollution via __proto__ or constructor.prototype, injection, auth bypass, hardcoded production secrets).`,
        `4. UI, Canvas & CSS/i18n defects (unwrapped single-line Canvas fillText that overflows fixed canvas width for long localized text when wrapText exists, wrong-language strings like Simplified Chinese leaked into Japanese UI, semantic mistranslations like reviewee vs reviewer, global CSS / Canvas font-stack precedence placing Noto Sans SC ahead of Noto Sans JP for Japanese text).`,
        `CRITICAL RULES:`,
        `- If the chunk has NO concrete bugs (for example, a clean well-tested fix), return {"findings": []}.`,
        `- Do NOT flag intentional API reorganizations across files that are deliberately part of the PR's new module structure, and do NOT flag pure style nitpicks.`,
        `- Every finding MUST cite an exact filePath and line number from the diff.`,
        `- Write natural text fields in ${langName}. Output STRICT valid JSON only.`,
      ].join('\n');

      const userPrompt = [
        `Repository: ${metadata.repoName} | Ref: ${metadata.refLabel}`,
        `Commit/PR Title: ${wrapUntrustedCodeBlock('commit_title', metadata.commitMessage)}`,
        `Chunk ${chunkIdx + 1} of ${plan.chunks.length} (Files in this chunk: ${chunkFilePaths.join(', ')})`,
        `All changed files in this PR (for cross-file awareness):\n${plan.prFileIndexSummary}`,
        chunkStaticHints
          ? `Unverified static scanner hints in this chunk (confirm only if genuinely broken in executable code):\n${chunkStaticHints}`
          : '',
        proactive.formattedContext
          ? `Supplemental read-only repository context (head revision):\n${proactive.formattedContext}`
          : '',
        `Diff Chunk to Audit:\n${wrapUntrustedCodeBlock(chunk.chunkId, diffPayload)}`,
        `Return strict JSON matching this schema:
{
  "findings": [
    {
      "filePath": "exact file path from chunk",
      "lineStart": 42,
      "lineEnd": 45,
      "category": "logic" | "boundary" | "concurrency" | "resource_leak" | "security" | "reliability" | "cross_file" | "i18n" | "testing" | "maintainability",
      "severity": "critical" | "major" | "minor",
      "attribution": "introduced_by_pr" | "pre_existing" | "uncertain",
      "title": "concise specific defect title",
      "rootCause": "exact technical explanation of why the code is buggy",
      "triggerCondition": "concrete input, state, or user action that triggers the bug",
      "impact": "concrete runtime crash, wrong output, security breach, or broken UI behavior",
      "remediation": "specific actionable code fix",
      "prosecutorSpeech": "1-2 sharp courtroom sentences citing the exact code flaw",
      "confidence": 0.9,
      "needsMoreContext": false,
      "requestedContextFile": ""
    }
  ]
}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const prosecutorEffort =
        config.reasoningEffort ?? (reviewMode === 'deep' ? 'high' : 'medium');
      const res = await invokeBoundedLLM<ProsecutorChunkResponse>(
        `prosecutor:${chunk.chunkId}`,
        pModel,
        [
          { role: 'system', content: sysPrompt },
          { role: 'user', content: userPrompt },
        ],
        analyticalTemp,
        reviewMode === 'deep' ? 'high' : prosecutorEffort,
      );

      telemetry.chunksProcessed += 1;

      const rawFindingsList = res.parsed?.findings ?? res.parsed?.accusations;
      if (!res.parsed || !Array.isArray(rawFindingsList)) {
        lastChunkError = res.error ?? 'Malformed prosecutor chunk output';
        const reasonCode = lastChunkError.includes('budget reached')
          ? 'llm_budget_exhausted'
          : 'llm_chunk_failed';
        for (const entry of chunk.entries) {
          runtimeSkippedFiles.push({
            filePath: entry.filePath,
            reasonCode,
            detail: `Prosecutor chunk ${chunk.chunkId} failed: ${lastChunkError}`,
          });
        }
        emitProgress();
        return [] as EvidenceItem[];
      }

      chunkSuccessCount += 1;
      for (const entry of chunk.entries) {
        const cur = succeededPartsPerFile.get(entry.filePath) ?? {
          count: 0,
          anyTruncated: false,
        };
        cur.count += 1;
        if (entry.partiallyTruncated) cur.anyTruncated = true;
        succeededPartsPerFile.set(entry.filePath, cur);
      }

      trace[1].filesProcessed = succeededPartsPerFile.size;
      trace[1].tokensUsed = telemetry.totalTokens;
      emitProgress();

      const items: EvidenceItem[] = [];
      for (let i = 0; i < rawFindingsList.length; i++) {
        const f = rawFindingsList[i];
        if (!f || !f.filePath || !f.title) continue;

        const loc = verifyAndExtractDiffLocation(
          parsed,
          f.filePath,
          Number(f.lineStart) || 1,
          12,
        );
        // Reject hallucinated files that aren't in the PR diff
        if (!loc.existsInDiff) continue;

        const rootCauseText = f.rootCause?.trim() || f.prosecutorSpeech?.trim() || f.speech?.trim() || f.title;
        items.push({
          id: `CAND-${chunkIdx + 1}-${i + 1}`,
          ruleId: `v2-${coerceCategory(f.category)}`,
          filePath: loc.resolvedPath,
          lineStart: loc.lineStart,
          lineEnd: Math.max(loc.lineStart, Number(f.lineEnd) || loc.lineEnd),
          snippet: loc.snippet,
          category: coerceCategory(f.category),
          severity: coerceSeverity(f.severity),
          title: f.title.trim(),
          summary: `${rootCauseText} ${f.impact ?? ''}`.trim(),
          prosecutorArgument: f.prosecutorSpeech?.trim() || f.speech?.trim() || rootCauseText,
          defenseExcuse: '',
          remediation: f.remediation?.trim() || '',
          verificationStatus: 'llm_candidate',
          confidence: Math.max(0, Math.min(1, Number(f.confidence) || 0.75)),
          attribution: coerceAttribution(f.attribution),
          rootCause: rootCauseText,
          triggerCondition: f.triggerCondition?.trim(),
          impact: f.impact?.trim(),
          needsMoreContext: Boolean(f.needsMoreContext),
          contextFetched: [...proactive.fetchedRefs],
          supportingContext: proactive.formattedContext ? proactive.formattedContext.slice(0, 4500) : undefined,
          sourceStage: 'prosecutor',
        });

        // On-demand context fetch if Prosecutor requested an extra file
        if (f.requestedContextFile && reviewMode === 'deep' && contextTracker.getRemainingReads() > 0) {
          const extra = await contextTracker.readFile({
            filePath: f.requestedContextFile,
            revision: 'head',
            lineStart: 1,
            lineEnd: 160,
          });
          if (extra) {
            items[items.length - 1].contextFetched?.push(
              `${extra.filePath}:${extra.lineStart}-${extra.lineEnd}`,
            );
          }
        }
      }

      return items;
    },
  );

  // Graceful offline fallback ONLY if every single Prosecutor chunk failed!
  if (chunkSuccessCount === 0) {
    const offlineFallback = buildOfflineTrialScript(input, locale);
    const degradedCoverage = buildReviewCoverage({
      input,
      parsed,
      staticAnalyzedFiles,
      fullyReviewedByLlm: [],
      partiallyReviewedByLlm: [],
      isOfflineMode: true,
      degradedFromLlmError: lastChunkError || 'All LLM chunks failed',
      locale,
    });
    const { verdictSummary, activeEvidence, evaluatedFindings } = computeCanonicalVerdict({
      allFindings: filterStaticForensicHints(rawStatic, parsed, {
        promoteRemainingToConfirmed: true,
      }),
      coverage: degradedCoverage,
      caseNumber: offlineFallback.verdict.caseNumber,
      locale,
    });
    trace[1].status = 'fallback';
    trace[1].durationMs = Date.now() - prosecutorStart;
    trace[1].summary =
      locale === 'zh'
        ? `LLM 调用失败，已安全降级至本地法医规则引擎 (${lastChunkError.slice(0, 80)})`
        : locale === 'ja'
          ? `LLM 呼び出しに失敗したため、ローカル静的法医ルールエンジンへ安全にフォールバックしました (${lastChunkError.slice(0, 80)})`
          : `LLM failed; safely degraded to local static forensics (${lastChunkError.slice(0, 80)})`;
    trace[2].status = 'fallback';
    trace[3].status = 'done';
    trace[3].summary = `${verdictSummary.verdict} (${verdictSummary.integrityScore}/100 · ${verdictSummary.grade})`;
    emitProgress();

    return {
      ...offlineFallback,
      version: '2.0',
      reviewMode,
      metadata,
      coverage: degradedCoverage,
      telemetry,
      evidence: activeEvidence,
      allFindings: evaluatedFindings,
      aiOriginalVerdict: structuredClone(verdictSummary),
      verdict: verdictSummary,
      agentTrace: trace,
    };
  }

  const successfullyFullFiles: string[] = [];
  const successfullyPartialFiles: string[] = [];
  for (const [fp, stat] of succeededPartsPerFile.entries()) {
    const expectedParts = totalPartsPerFile.get(fp) ?? 1;
    if (stat.count >= expectedParts && !stat.anyTruncated) {
      successfullyFullFiles.push(fp);
    } else {
      successfullyPartialFiles.push(fp);
    }
  }

  const coverage = buildReviewCoverage({
    input,
    parsed,
    staticAnalyzedFiles,
    fullyReviewedByLlm: successfullyFullFiles,
    partiallyReviewedByLlm: successfullyPartialFiles,
    extraSkippedFiles: runtimeSkippedFiles,
    isOfflineMode: false,
    locale,
  });

  const rawCandidates = chunkFindingsNested.flat();
  const dedupedCandidates = deduplicateFindings(rawCandidates);

  trace[1].status = 'done';
  trace[1].durationMs = Date.now() - prosecutorStart;
  trace[1].summary =
    locale === 'zh'
      ? `完成 ${chunkSuccessCount}/${plan.chunks.length} 个分块 (${coverage.llmReviewedFilesCount}/${coverage.reviewableFilesCount} 个可审文件)，提取 ${dedupedCandidates.length} 项候选缺陷`
      : locale === 'ja'
        ? `${chunkSuccessCount}/${plan.chunks.length} チャンクを審査完了（審査対象 ${coverage.llmReviewedFilesCount}/${coverage.reviewableFilesCount} ファイル）、候補欠陥 ${dedupedCandidates.length} 件を抽出`
        : `Audited ${chunkSuccessCount}/${plan.chunks.length} chunk(s) (${coverage.llmReviewedFilesCount}/${coverage.reviewableFilesCount} reviewable files), found ${dedupedCandidates.length} candidate finding(s)`;
  emitProgress();

  // Fast exit when Prosecutor found 0 candidate bugs across all chunks!
  // Saves 2 unnecessary LLM calls and prevents fabricating nitpicks on clean PRs.
  if (dedupedCandidates.length === 0) {
    const allAuditFindings = deduplicateFindings([
      ...filteredStatic.filter((s) => s.verificationStatus === 'rejected'),
    ]);
    const { verdictSummary, activeEvidence, evaluatedFindings } = computeCanonicalVerdict({
      allFindings: allAuditFindings,
      coverage,
      caseNumber,
      locale,
    });

    trace[2].status = 'done';
    trace[2].durationMs = 1;
    trace[2].summary =
      locale === 'zh'
        ? '检方未提出缺陷指控，无需额外反驳'
        : locale === 'ja'
          ? '検察は欠陥の告発を行いませんでした。追加の反論は不要です'
          : 'Zero candidate defects filed; clean diff confirmed';
    trace[3].status = 'done';
    trace[3].durationMs = 1;
    trace[3].summary = `${verdictSummary.verdict} (${verdictSummary.integrityScore}/100 · ${verdictSummary.grade})`;
    emitProgress();

    return {
      version: '2.0',
      locale,
      engineMode: 'multi_agent_llm',
      reviewMode,
      metadata,
      evidence: activeEvidence,
      allFindings: evaluatedFindings,
      coverage,
      telemetry,
      aiOriginalVerdict: structuredClone(verdictSummary),
      beats: buildCourtroomBeatsV2({
        locale,
        metadata,
        caseNumber,
        prosecutorModelName: pModel.model,
        defenseModelName: dModel.model,
        judgeModelName: jModel.model,
        activeEvidence,
        rejectedCount: 0,
        verdictSummary,
      }),
      verdict: verdictSummary,
      agentTrace: trace,
      rawDiff: input.diff,
    };
  }

  // Stage 3: Defense Attorney Evidence Verification (with targeted file context!)
  const defenseStart = Date.now();
  telemetry.currentStage = 'defense';
  trace[2].status = 'running';
  trace[2].summary =
    locale === 'zh'
      ? `正在针对 ${dedupedCandidates.length} 项候选指控核对源码上下文与触发条件...`
      : locale === 'ja'
        ? `候補告発 ${dedupedCandidates.length} 件について、ソースの文脈と発火条件を照合中...`
        : `Cross-examining ${dedupedCandidates.length} candidate finding(s) against source context...`;
  emitProgress();

  const verificationDossiers: string[] = [];
  for (const cand of dedupedCandidates) {
    const contextBlocks: string[] = [];
    if (cand.lineStart > 85 && contextTracker.getRemainingReads() > 0) {
      const headerSnip = await contextTracker.readFile({
        filePath: cand.filePath,
        revision: 'head',
        lineStart: 1,
        lineEnd: 75,
      });
      if (headerSnip) {
        cand.contextFetched = Array.from(
          new Set([
            ...(cand.contextFetched ?? []),
            `${headerSnip.filePath}:${headerSnip.lineStart}-${headerSnip.lineEnd}`,
          ]),
        );
        contextBlocks.push(
          `File Header Constants & Helpers:\n${wrapUntrustedCodeBlock(
            `${headerSnip.filePath}:1-${headerSnip.lineEnd}`,
            headerSnip.content,
          )}`,
        );
      }
    }
    if (contextTracker.getRemainingReads() > 0) {
      const ctxSnip = await contextTracker.readFile({
        filePath: cand.filePath,
        revision: 'head',
        lineStart: Math.max(1, cand.lineStart - 40),
        lineEnd: cand.lineEnd + 45,
      });
      if (ctxSnip) {
        cand.contextFetched = Array.from(
          new Set([
            ...(cand.contextFetched ?? []),
            `${ctxSnip.filePath}:${ctxSnip.lineStart}-${ctxSnip.lineEnd}`,
          ]),
        );
        contextBlocks.push(
          `Surrounding HEAD File Context:\n${wrapUntrustedCodeBlock(
            `${ctxSnip.filePath}:${ctxSnip.lineStart}-${ctxSnip.lineEnd}`,
            ctxSnip.content,
          )}`,
        );
      }
    }
    if (cand.supportingContext) {
      contextBlocks.push(`Cross-File / Chunk Supporting Context:\n${cand.supportingContext}`);
    }
    const extraContextBlock = contextBlocks.length > 0 ? `\n${contextBlocks.join('\n')}` : '';

    verificationDossiers.push(
      [
        `### Candidate ${cand.id}`,
        `- File & Lines: ${cand.filePath}:${cand.lineStart}-${cand.lineEnd}`,
        `- Proposed Severity: ${cand.severity} | Category: ${cand.category} | Confidence: ${cand.confidence}`,
        `- Title: ${cand.title}`,
        `- Prosecutor Root Cause: ${cand.rootCause ?? cand.summary}`,
        `- Trigger Condition: ${cand.triggerCondition ?? 'N/A'}`,
        `- Impact: ${cand.impact ?? 'N/A'}`,
        `Verified Diff Hunk:\n${wrapUntrustedCodeBlock(`${cand.id}-diff`, cand.snippet)}`,
        extraContextBlock,
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }

  let witnessExcuse: string | undefined;
  let defenseSignatureQuote: string | undefined;

  const defenseSysPrompt = [
    `You are Defense Attorney Vibe Wright, Senior Code Verification Specialist in Objection.git V2.`,
    PROMPT_INJECTION_GUARD_NOTICE,
    `Your mission is OBJECTIVE EVIDENCE VERIFICATION, NOT blind comedy roleplay:`,
    `For every candidate finding from the Prosecutor, inspect the verified diff hunk, PR changed-files list, and surrounding HEAD file context:`,
    `1. Does the cited code exist at that location and actually exhibit the defect under realistic inputs/rendering?`,
    `2. Did the Prosecutor misread semantics, overlook an existing guard in surrounding lines, or flag an intentional refactor/export move that is clearly part of this PR's purpose?`,
    `3. Calibrate severity fairly: "critical" (crash, data corruption, security exploit, broken protocol/truncation), "major" (clear functional bug, race condition, UI Canvas text clipping/overflow beyond canvas width, wrong locale text/mistranslation, font-stack glyph precedence bug), "minor" (localized edge quirk, ASCII banner alignment).`,
    `Mark each finding status as:`,
    `- "confirmed": Concrete code evidence proves a real bug, protocol/stream error-code flaw (e.g. HTTP/2 stream.destroy() without an error code sending NO_ERROR RST_STREAM on timeout), concurrency/async state hazard, null/primitive crash, UI Canvas overflow (e.g. long unwrapped single-line fillText exceeding fixed canvas width when wrapText exists), untranlsated wrong-language text leaked into another locale, role-inverting mistranslation (like reviewer vs reviewee), or CSS/Canvas font-stack glyph precedence regression.`,
    `- "rejected": False positive, already guarded in code, intentional refactor/export move across PR files, subjective translation tone/idiom preference where the text is already in the target language without inverting technical roles, or hypothetical nitpick (such as obscure 3-letter subtag collisions or micro-optimizations).`,
    `- "uncertain": ONLY when confirming or refuting strictly requires inspecting an unseen external file not present in the diff or context.`,
    `Write natural text fields in ${langName}. Output STRICT JSON only.`,
  ].join('\n');

  const defenseUserPrompt = [
    `Repository: ${metadata.repoName} (${metadata.refLabel}) | Title: ${metadata.title}`,
    `All files changed in this PR:\n${plan.prFileIndexSummary}`,
    `Candidate Findings & Ground-Truth Code Evidence:\n\n${verificationDossiers.join('\n\n---\n\n')}`,
    `Return strict JSON matching:
{
  "witnessExcuse": "1 concise nervous sentence from the PR author",
  "verifications": [
    {
      "findingId": "EX-01",
      "status": "confirmed" | "rejected" | "uncertain",
      "adjustedSeverity": "critical" | "major" | "minor",
      "technicalReason": "concrete evidence-based justification citing exact variables/lines",
      "defenseSpeech": "1-2 courtroom sentences: if rejected, deliver a sharp OBJECTION proving innocence; if confirmed, acknowledge the real flaw in-character"
    }
  ],
  "signatureQuote": "1 memorable defense summary sentence"
}`,
  ].join('\n\n');

  const dRes = await invokeBoundedLLM<DefenseVerificationResponse>(
    'defense:verify',
    dModel,
    [
      { role: 'system', content: defenseSysPrompt },
      { role: 'user', content: defenseUserPrompt },
    ],
    analyticalTemp,
    'medium',
  );

  if (
    dRes.parsed &&
    (Array.isArray(dRes.parsed.verifications) || Array.isArray(dRes.parsed.rebuttals))
  ) {
    witnessExcuse = dRes.parsed.witnessExcuse;
    defenseSignatureQuote = dRes.parsed.signatureQuote;
    const verificationsList: NonNullable<DefenseVerificationResponse['verifications']> =
      dRes.parsed.verifications ??
      (dRes.parsed.rebuttals ?? []).map((r, idx) => ({
        findingId: dedupedCandidates[idx]?.id ?? `EX-0${idx + 1}`,
        status: r.isValidDefense ? 'rejected' : 'confirmed',
        adjustedSeverity: undefined,
        technicalReason: r.speech,
        defenseSpeech: r.speech,
      }));
    const verMap = new Map(verificationsList.map((v) => [v.findingId, v]));

    for (const cand of dedupedCandidates) {
      const v = verMap.get(cand.id);
      if (v) {
        const st: FindingVerificationStatus =
          v.status === 'confirmed' || v.status === 'rejected' || v.status === 'uncertain'
            ? v.status
            : 'confirmed';
        cand.verificationStatus = st;
        if (v.adjustedSeverity) {
          cand.severity = coerceSeverity(v.adjustedSeverity);
        }
        cand.defenseVerdictReason = v.technicalReason;
        cand.defenseExcuse = v.defenseSpeech || v.technicalReason;
      } else {
        // Default unmentioned high-confidence candidate to confirmed, low-confidence to uncertain
        cand.verificationStatus = (cand.confidence ?? 0.75) >= 0.75 ? 'confirmed' : 'uncertain';
        cand.defenseExcuse =
          locale === 'zh'
            ? '辩方未能提出有效反证，请法庭依法裁量。'
            : locale === 'ja'
              ? '弁護側は有効な反証を提出できませんでした。法廷のご裁量を仰ぎます。'
              : 'Defense could not refute the code exhibit; submitted to the bench.';
      }
    }

    const cCount = dedupedCandidates.filter((c) => c.verificationStatus === 'confirmed').length;
    const rCount = dedupedCandidates.filter((c) => c.verificationStatus === 'rejected').length;
    const uCount = dedupedCandidates.filter((c) => c.verificationStatus === 'uncertain').length;
    trace[2].status = 'done';
    trace[2].durationMs = Date.now() - defenseStart;
    trace[2].tokensUsed = telemetry.totalTokens;
    trace[2].summary =
      locale === 'zh'
        ? `核验完毕：确认 ${cCount} 项真实缺陷，驳回 ${rCount} 项误报，存疑 ${uCount} 项`
        : locale === 'ja'
          ? `検証完了：真の欠陥 ${cCount} 件を確定、誤検知 ${rCount} 件を棄却、存疑 ${uCount} 件`
          : `Verified: ${cCount} confirmed, ${rCount} rejected as FP, ${uCount} uncertain`;
  } else {
    // Graceful degradation if Defense call failed: keep high-confidence prosecutor candidates
    for (const cand of dedupedCandidates) {
      cand.verificationStatus = (cand.confidence ?? 0.75) >= 0.7 ? 'confirmed' : 'uncertain';
      cand.defenseExcuse =
        locale === 'zh'
          ? '辩方质证超时，保留检方原始代码取证记录。'
          : locale === 'ja'
            ? '弁護側の質証がタイムアウトしたため、検察の原本取証記録を保持します。'
            : 'Defense verification unavailable; retaining grounded prosecutor exhibit.';
    }
    trace[2].status = 'fallback';
    trace[2].durationMs = Date.now() - defenseStart;
    trace[2].summary =
      locale === 'zh'
        ? '辩方调用异常，已依据确定性代码定位与置信度保留候选证物'
        : locale === 'ja'
          ? '弁護側の呼び出しに異常があったため、確定的なコード位置と信頼度に基づいて候補証拠を保持しました'
          : 'Defense call degraded; retained deterministically grounded exhibits';
  }
  emitProgress();

  // Stage 4: Judge Deliberation (optional in deep mode when disputed/confirmed items exist) + Canonical Verdict
  const judgeStart = Date.now();
  telemetry.currentStage = 'judge';
  trace[3].status = 'running';
  trace[3].summary =
    locale === 'zh'
      ? '大法官正在合议质证记录并执行确定性量刑...'
      : locale === 'ja'
        ? '裁判長が質証記録を合議し、確定量刑を執行しています...'
        : 'Judge deliberating verified record...';
  emitProgress();

  let judgeClosingOverride: string | undefined;
  let judgeRemediationOverride: string[] | undefined;
  let prosecutorQuoteOverride: string | undefined;

  const hasNonTrivialDispute = dedupedCandidates.some(
    (c) => c.verificationStatus === 'uncertain' || c.verificationStatus === 'confirmed',
  );

  if (
    reviewMode === 'deep' &&
    hasNonTrivialDispute &&
    telemetry.apiCallsCount < maxApiCalls
  ) {
    const judgeRecord = dedupedCandidates.map((c) => ({
      findingId: c.id,
      filePath: c.filePath,
      lineStart: c.lineStart,
      title: c.title,
      codeSnippet: c.snippet.slice(0, 600),
      prosecutorRootCause: c.rootCause,
      prosecutorImpact: c.impact,
      defenseStatus: c.verificationStatus,
      defenseTechnicalReason: c.defenseVerdictReason,
      currentSeverity: c.severity,
      remediation: c.remediation,
    }));

    const jRes = await invokeBoundedLLM<JudgeDeliberationResponse>(
      'judge:adjudicate',
      jModel,
      [
        {
          role: 'system',
          content: [
            `You are Judge Turing presiding over Objection.git V2.`,
            PROMPT_INJECTION_GUARD_NOTICE,
            `Review the Prosecutor vs. Defense technical record and code snippets for existing findingIds ONLY.`,
            `STRICT CONSTRAINTS:`,
            `- NEVER invent new findings or alter filePath/lineStart.`,
            `- When Defense verified the source context and marked a finding "confirmed" or "rejected" with sound code evidence, uphold that status; adjudicate any "uncertain" items decisively into "confirmed" (if the code defect is real under realistic inputs/UI rendering) or "rejected" (if harmless/intentional).`,
            `- Provide prioritized actionable engineering fixes in remediationOrder.`,
            `Write natural text in ${langName}. Output STRICT JSON only.`,
          ].join('\n'),
        },
        {
          role: 'user',
          content: `Verified Case Record:\n${JSON.stringify(judgeRecord, null, 2)}\n\nCoverage: ${coverage.completionNote}\n\nReturn strict JSON:\n{\n  "rulings": [\n    { "findingId": "EX-01", "finalStatus": "confirmed" | "rejected" | "uncertain", "finalSeverity": "critical" | "major" | "minor" }\n  ],\n  "closingSpeech": "2 authoritative sentences summarizing key technical risks and verdict",\n  "remediationOrder": ["[FILE:LINE] concrete fix 1"],\n  "prosecutorQuote": "1 sharp prosecutor takeaway sentence"\n}`,
        },
      ],
      0.2,
      'medium',
    );

    if (jRes.parsed) {
      if (Array.isArray(jRes.parsed.rulings)) {
        const ruleMap = new Map(jRes.parsed.rulings.map((r) => [r.findingId, r]));
        for (const cand of dedupedCandidates) {
          const r = ruleMap.get(cand.id);
          if (!r) continue;
          if (
            r.finalStatus === 'confirmed' ||
            r.finalStatus === 'rejected' ||
            r.finalStatus === 'uncertain'
          ) {
            cand.verificationStatus = r.finalStatus;
          }
          if (r.finalSeverity) {
            cand.severity = coerceSeverity(r.finalSeverity);
          }
        }
      }
      judgeClosingOverride = jRes.parsed.closingSpeech;
      judgeRemediationOverride = jRes.parsed.remediationOrder;
      prosecutorQuoteOverride = jRes.parsed.prosecutorQuote;
    }
  }

  // Combine LLM-evaluated findings with suppressed static audit trail and re-order cleanly
  const completeFindingsLedger = deduplicateFindings([
    ...dedupedCandidates,
    ...filteredStatic.filter((s) => s.verificationStatus === 'rejected'),
  ]);

  const { verdictSummary, activeEvidence, evaluatedFindings } = computeCanonicalVerdict({
    allFindings: completeFindingsLedger,
    coverage,
    caseNumber,
    locale,
    quotes: {
      prosecutorQuote: prosecutorQuoteOverride,
      defenseQuote: defenseSignatureQuote,
      judgeClosing: judgeClosingOverride,
      remediationOrder: judgeRemediationOverride,
    },
  });

  telemetry.currentStage = 'complete';
  telemetry.currentFile = undefined;
  telemetry.totalDurationMs = Date.now() - reviewStartMs;
  telemetry.contextFilesRead = contextTracker.getFilesRead();

  trace[3].status = 'done';
  trace[3].durationMs = Date.now() - judgeStart;
  trace[3].tokensUsed = telemetry.totalTokens;
  trace[3].summary = `${verdictSummary.verdict} (${verdictSummary.integrityScore}/100 · ${verdictSummary.grade})`;
  emitProgress();

  const rejectedLlmCount = dedupedCandidates.filter(
    (c) => c.verificationStatus === 'rejected',
  ).length;

  const beats = buildCourtroomBeatsV2({
    locale,
    metadata,
    caseNumber,
    prosecutorModelName: pModel.model,
    defenseModelName: dModel.model,
    judgeModelName: jModel.model,
    activeEvidence,
    rejectedCount: rejectedLlmCount,
    witnessExcuse,
    verdictSummary,
  });

  return {
    version: '2.0',
    locale,
    engineMode: 'multi_agent_llm',
    reviewMode,
    metadata,
    evidence: activeEvidence,
    allFindings: evaluatedFindings,
    coverage,
    telemetry,
    aiOriginalVerdict: structuredClone(verdictSummary),
    beats,
    verdict: verdictSummary,
    agentTrace: trace,
    rawDiff: input.diff,
  };
}

/**
 * Re-investigates a single disputed finding with expanded surrounding context (Human-in-the-Loop Phase 2.6).
 */
export async function reReviewSingleFinding(params: {
  script: TrialScript;
  findingId: string;
  config: MultiAgentConfig;
  contextProvider?: CaseInput['contextProvider'];
  fetchImpl?: typeof fetch;
}): Promise<TrialScript> {
  const { script, findingId, config, contextProvider, fetchImpl } = params;
  const all = [...(script.allFindings ?? script.evidence)];
  const target = all.find((f) => f.id === findingId);
  if (!target || !config.enabled || !config.defaultModel.model.trim()) {
    return script;
  }

  const parsed = parseUnifiedDiff(script.rawDiff);
  const loc = verifyAndExtractDiffLocation(parsed, target.filePath, target.lineStart, 8);
  const tracker = createBoundedContextTracker(contextProvider, {
    maxReads: 2,
    maxTotalChars: 12_000,
  });
  const headSnip = await tracker.readFile({
    filePath: target.filePath,
    revision: 'head',
    lineStart: Math.max(1, target.lineStart - 60),
    lineEnd: target.lineEnd + 60,
  });

  const modelCfg = resolveRoleModel(config, 'defense');
  const langName =
    script.locale === 'zh' ? 'Simplified Chinese (简体中文)' : script.locale === 'ja' ? 'Japanese (日本語)' : 'English';

  const { text, metric } = await callLLMWithTelemetry({
    stage: `re-review:${findingId}`,
    cfg: modelCfg,
    temperature: 0.15,
    timeoutMs: config.requestTimeoutMs ?? 60_000,
    proxyUrl: config.proxyUrl,
    fetchImpl,
    messages: [
      {
        role: 'system',
        content: `You are an Appellate Code Review Panel in Objection.git V2. ${PROMPT_INJECTION_GUARD_NOTICE} Re-verify whether this single disputed finding is a genuine defect ("confirmed"), a false positive ("rejected"), or lacks context ("uncertain"). Respond ONLY in strict JSON using ${langName}.`,
      },
      {
        role: 'user',
        content: [
          `Finding ${target.id}: ${target.title} (${target.filePath}:${target.lineStart})`,
          `Original Claim: ${target.rootCause ?? target.prosecutorArgument}`,
          `Previous Defense Note: ${target.defenseVerdictReason ?? target.defenseExcuse}`,
          `Expanded Diff Hunk:\n${wrapUntrustedCodeBlock('diff', loc.snippet || target.snippet)}`,
          headSnip
            ? `Expanded HEAD File Context:\n${wrapUntrustedCodeBlock('head', headSnip.content)}`
            : '',
          `Return strict JSON: { "status": "confirmed" | "rejected" | "uncertain", "severity": "critical" | "major" | "minor", "reason": "detailed code proof" }`,
        ]
          .filter(Boolean)
          .join('\n\n'),
      },
    ],
  });

  const parsedReply = extractJsonFromLlm<{
    status?: 'confirmed' | 'rejected' | 'uncertain';
    severity?: 'critical' | 'major' | 'minor';
    reason?: string;
  }>(text);

  const updatedAll = all.map((item) => {
    if (item.id !== findingId || !parsedReply) return item;
    return {
      ...item,
      verificationStatus: parsedReply.status ?? item.verificationStatus ?? 'confirmed',
      severity: parsedReply.severity ? coerceSeverity(parsedReply.severity) : item.severity,
      defenseVerdictReason: parsedReply.reason ?? item.defenseVerdictReason,
      defenseExcuse: parsedReply.reason ?? item.defenseExcuse,
    };
  });

  const { verdictSummary, activeEvidence, evaluatedFindings } = computeCanonicalVerdict({
    allFindings: updatedAll,
    coverage: script.coverage,
    caseNumber: script.verdict.caseNumber,
    locale: script.locale,
  });

  const prevTel = script.telemetry;
  const nextTelemetry: ReviewTelemetry | undefined = prevTel
    ? {
        ...prevTel,
        apiCallsCount: prevTel.apiCallsCount + 1,
        promptTokens: prevTel.promptTokens + metric.promptTokens,
        completionTokens: prevTel.completionTokens + metric.completionTokens,
        reasoningTokens: prevTel.reasoningTokens + metric.reasoningTokens,
        totalTokens: prevTel.totalTokens + metric.totalTokens,
        calls: [...prevTel.calls, metric],
      }
    : undefined;

  return {
    ...script,
    evidence: activeEvidence,
    allFindings: evaluatedFindings,
    verdict: verdictSummary,
    telemetry: nextTelemetry,
  };
}
