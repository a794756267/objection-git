import { buildCompactDiffSummary, parseUnifiedDiff } from './diffParser.js';
import { runForensicAnalysis } from './forensicRules.js';
import { buildOfflineTrialScript, getRoleNames } from './offlineEngine.js';
import { runReviewEngineV2, type V2ProgressCallback } from './reviewEngineV2.js';
import type {
  AgentTraceEntry,
  CaseInput,
  EvidenceItem,
  Locale,
  MultiAgentConfig,
  ReviewTelemetry,
  RoleModelConfig,
  TrialBeat,
  TrialScript,
  VerdictGrade,
  VerdictType,
} from './types.js';

export interface AgentProgressCallback {
  (trace: AgentTraceEntry[], telemetry?: ReviewTelemetry): void;
}

interface LLMMessage {
  role: 'system' | 'user';
  content: string;
}

export async function callLLMProvider(
  cfg: RoleModelConfig,
  messages: LLMMessage[],
  options?: { temperature?: number; proxyUrl?: string; fetchImpl?: typeof fetch },
): Promise<string> {
  const doFetch = options?.fetchImpl ?? fetch;
  const temperature = options?.temperature ?? 0.7;

  // If running under local CLI server, optionally route through /api/llm-proxy to bypass CORS
  if (options?.proxyUrl) {
    const res = await doFetch(options.proxyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config: cfg, messages, temperature }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`LLM proxy error (${res.status}): ${errText.slice(0, 200)}`);
    }
    const data = (await res.json()) as { text?: string; error?: string };
    if (data.error) throw new Error(data.error);
    return data.text ?? '';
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
        max_tokens: 1800,
        temperature,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Anthropic API HTTP ${res.status}: ${txt.slice(0, 220)}`);
    }
    const json = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
    return json.content?.map((c) => c.text ?? '').join('\n') ?? '';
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
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Gemini API HTTP ${res.status}: ${txt.slice(0, 220)}`);
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('\n') ?? '';
  }

  // OpenAI-compatible (OpenAI, DeepSeek, OpenRouter, Ollama /v1, SiliconFlow, etc.)
  const endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cfg.apiKey.trim()) {
    headers.Authorization = `Bearer ${cfg.apiKey.trim()}`;
  }

  const res = await doFetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: cfg.model,
      temperature,
      messages,
    }),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`LLM API HTTP ${res.status}: ${txt.slice(0, 220)}`);
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return json.choices?.[0]?.message?.content ?? '';
}

export function extractJsonObject<T>(rawText: string): T | null {
  const trimmed = rawText.trim();
  const candidates: string[] = [trimmed];

  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenceMatch) candidates.unshift(fenceMatch[1].trim());

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      // try next candidate
    }
  }
  return null;
}

interface ProsecutorOutput {
  openingStatement: string;
  accusations: Array<{
    evidenceId?: string;
    title: string;
    filePath: string;
    lineStart: number;
    severity: 'critical' | 'major' | 'minor';
    speech: string;
    shout?: 'OBJECTION' | 'HOLD_IT';
  }>;
  signatureQuote: string;
}

interface DefenseOutput {
  witnessExcuse: string;
  rebuttals: Array<{
    targetTitle: string;
    speech: string;
    isValidDefense: boolean;
    shout?: 'OBJECTION' | 'TAKE_THAT';
  }>;
  signatureQuote: string;
}

interface JudgeOutput {
  verdict: VerdictType;
  integrityScore: number;
  grade: VerdictGrade;
  closingSpeech: string;
  remediationOrder: string[];
}

function resolveModel(config: MultiAgentConfig, role: 'prosecutor' | 'defense' | 'judge'): RoleModelConfig {
  if (!config.perRoleOverride) return config.defaultModel;
  if (role === 'prosecutor' && config.prosecutorModel?.model) return config.prosecutorModel;
  if (role === 'defense' && config.defenseModel?.model) return config.defenseModel;
  if (role === 'judge' && config.judgeModel?.model) return config.judgeModel;
  return config.defaultModel;
}

/**
 * Primary Multi-Agent entry point: delegates to the V2 Intelligent Review Engine.
 */
export async function runMultiAgentTrial(
  input: CaseInput,
  locale: Locale,
  config: MultiAgentConfig,
  options?: { onProgress?: V2ProgressCallback; fetchImpl?: typeof fetch },
): Promise<TrialScript> {
  return runReviewEngineV2(input, locale, config, options);
}

/**
 * Preserved V1 legacy 3-call pipeline (60k parser slice + 7.5k compact diff + quota prompt)
 * strictly for controlled A/B/C/D benchmark reproduction in Phase 4.
 */
export async function runLegacyV1MultiAgentTrial(
  input: CaseInput,
  locale: Locale,
  config: MultiAgentConfig,
  options?: { onProgress?: AgentProgressCallback; fetchImpl?: typeof fetch },
): Promise<TrialScript> {
  const baseline = buildOfflineTrialScript(input, locale);

  if (!config.enabled || !config.defaultModel.model.trim()) {
    return baseline;
  }

  const names = getRoleNames(locale);
  const langName = locale === 'zh' ? 'Simplified Chinese (简体中文)' : locale === 'ja' ? 'Japanese (日本語)' : 'English';
  const parsed = parseUnifiedDiff(input.diff, 60_000);
  const compactDiff = buildCompactDiffSummary(parsed, 7500);
  const staticEvidence = runForensicAnalysis(parsed, baseline.metadata, locale);

  const pModel = resolveModel(config, 'prosecutor');
  const dModel = resolveModel(config, 'defense');
  const jModel = resolveModel(config, 'judge');

  const trace: AgentTraceEntry[] = [
    {
      stage: 'clerk',
      roleLabel: locale === 'zh' ? '法医书记员 (静态预检)' : locale === 'ja' ? '法医書記官 (静的プリスクリーニング)' : 'Forensic Clerk',
      modelLabel: 'Static Forensics v1',
      status: 'done',
      summary:
        locale === 'zh'
          ? `解析 ${parsed.files.length} 个文件，初筛 ${staticEvidence.length} 条证物`
          : locale === 'ja'
            ? `${parsed.files.length} ファイルを解析し、証拠品 ${staticEvidence.length} 件を一次スクリーニング`
            : `Parsed ${parsed.files.length} files, pre-flagged ${staticEvidence.length} exhibits`,
      durationMs: 2,
    },
    {
      stage: 'prosecutor',
      roleLabel: names.prosecutor,
      modelLabel: `${pModel.provider}:${pModel.model}`,
      status: 'pending',
      summary:
        locale === 'zh' ? '等待检方起草起诉书...' : locale === 'ja' ? '検事による起訴状の起草待ち...' : 'Waiting to draft indictment...',
    },
    {
      stage: 'defense',
      roleLabel: names.defense,
      modelLabel: `${dModel.provider}:${dModel.model}`,
      status: 'pending',
      summary:
        locale === 'zh' ? '等待辩方审阅指控...' : locale === 'ja' ? '弁護側による反対尋問の準備待ち...' : 'Waiting to cross-examine...',
    },
    {
      stage: 'judge',
      roleLabel: names.judge,
      modelLabel: `${jModel.provider}:${jModel.model}`,
      status: 'pending',
      summary:
        locale === 'zh' ? '等待大法官最终裁决...' : locale === 'ja' ? '裁判長による最終評議待ち...' : 'Waiting to deliberate verdict...',
    },
  ];
  const emit = () => options?.onProgress?.(trace.map((t) => ({ ...t })));
  emit();

  const evidenceBrief = staticEvidence
    .slice(0, 6)
    .map((e) => `${e.id} [${e.severity}] ${e.filePath}:${e.lineStart} - ${e.title}: ${e.summary}`)
    .join('\n');

  try {
    // STAGE 2: Prosecutor Agent
    const tP = Date.now();
    trace[1].status = 'running';
    trace[1].summary =
      locale === 'zh'
        ? '正在翻查 Diff 漏洞并磨刀起诉...'
        : locale === 'ja'
          ? 'diff の穴を探し、起訴状の刃を研いでいます...'
          : 'Auditing diff & drafting sharp indictment...';
    emit();

    const pRaw = await callLLMProvider(
      pModel,
      [
        {
          role: 'system',
          content: `You are Prosecutor Lint Edgeworth in an Ace Attorney-style code courtroom. You are witty, theatrical, sharp, and technically accurate—spot real bugs, security risks, bad practices, or vibe-coding sins in the Git diff. Respond ONLY in valid JSON using ${langName}.`,
        },
        {
          role: 'user',
          content: `Repo: ${baseline.metadata.repoName} | Commit: ${baseline.metadata.commitMessage}
Static forensic hints (you may cite these OR uncover deeper logic/design bugs in the diff):
${evidenceBrief || '(none pre-flagged)'}

DIFF:
${compactDiff}

Return strict JSON matching:
{
  "openingStatement": "1-2 theatrical sentences opening the prosecution",
  "accusations": [
    {
      "evidenceId": "EX-01 or NEW-01",
      "title": "dramatic charge name",
      "filePath": "exact file path from diff",
      "lineStart": 12,
      "severity": "critical" | "major" | "minor",
      "speech": "sharp, funny, technically accurate 2-sentence accusation citing actual code",
      "shout": "OBJECTION" | "HOLD_IT"
    }
  ],
  "signatureQuote": "one punchy prosecutor quote for the verdict poster"
}
Provide 2 to 4 accusations (or 1 reluctant minor nitpick if code is spotless).`,
        },
      ],
      { temperature: config.temperature ?? 0.75, proxyUrl: config.proxyUrl, fetchImpl: options?.fetchImpl },
    );

    const pParsed = extractJsonObject<ProsecutorOutput>(pRaw);
    if (!pParsed || !Array.isArray(pParsed.accusations)) {
      throw new Error('Prosecutor agent returned invalid JSON');
    }
    trace[1].status = 'done';
    trace[1].durationMs = Date.now() - tP;
    trace[1].summary =
      locale === 'zh'
        ? `提出 ${pParsed.accusations.length} 项正式控罪`
        : locale === 'ja'
          ? `正式な告訴を ${pParsed.accusations.length} 件提起`
          : `Filed ${pParsed.accusations.length} formal charges`;
    emit();

    // STAGE 3: Defense Agent
    const tD = Date.now();
    trace[2].status = 'running';
    trace[2].summary =
      locale === 'zh'
        ? '正在替开发者紧急起草辩护词...'
        : locale === 'ja'
          ? '開発者のために弁護状を急いで起草しています...'
          : 'Scrambling to defend the developer...';
    emit();

    const dRaw = await callLLMProvider(
      dModel,
      [
        {
          role: 'system',
          content: `You are Defense Attorney Vibe Wright in an Ace Attorney-style code courtroom. Defend the developer's diff against the prosecutor's accusations. When an accusation is actually a false positive or reasonable tradeoff, make a real technical counter-argument; when the code is undeniably cursed, deliver hilarious yet self-aware developer excuses. Respond ONLY in valid JSON using ${langName}.`,
        },
        {
          role: 'user',
          content: `Prosecutor's indictment JSON:
${JSON.stringify(pParsed, null, 2)}

DIFF:
${compactDiff.slice(0, 4500)}

Return strict JSON matching:
{
  "witnessExcuse": "1-2 sentences from the nervous commit author",
  "rebuttals": [
    {
      "targetTitle": "matching charge title",
      "speech": "witty 2-sentence courtroom defense response",
      "isValidDefense": false,
      "shout": "TAKE_THAT" | "OBJECTION"
    }
  ],
  "signatureQuote": "one memorable defense quote for the verdict poster"
}`,
        },
      ],
      { temperature: config.temperature ?? 0.8, proxyUrl: config.proxyUrl, fetchImpl: options?.fetchImpl },
    );

    const dParsed = extractJsonObject<DefenseOutput>(dRaw);
    if (!dParsed || !Array.isArray(dParsed.rebuttals)) {
      throw new Error('Defense agent returned invalid JSON');
    }
    trace[2].status = 'done';
    trace[2].durationMs = Date.now() - tD;
    trace[2].summary =
      locale === 'zh'
        ? `提交 ${dParsed.rebuttals.length} 项当庭辩护陈述`
        : locale === 'ja'
          ? `法廷での反論を ${dParsed.rebuttals.length} 件提出`
          : `Submitted ${dParsed.rebuttals.length} courtroom rebuttals`;
    emit();

    // STAGE 4: Judge Agent
    const tJ = Date.now();
    trace[3].status = 'running';
    trace[3].summary =
      locale === 'zh'
        ? '大法官正在权衡双方质证并量刑...'
        : locale === 'ja'
          ? '裁判長が双方の主張を吟味し、量刑を評議しています...'
          : 'Deliberating final verdict & sentence...';
    emit();

    const jRaw = await callLLMProvider(
      jModel,
      [
        {
          role: 'system',
          content: `You are Judge Turing presiding over the Supreme Code Court. Weigh both the prosecutor's charges and defense's rebuttals objectively. Issue a fair verdict, an Integrity Score (0-100), Grade (S/A/B/C/D/F), theatrical closing speech, and concrete actionable engineering remediation steps. Respond ONLY in valid JSON using ${langName}.`,
        },
        {
          role: 'user',
          content: `Prosecution:
${JSON.stringify(pParsed)}

Defense:
${JSON.stringify(dParsed)}

Return strict JSON matching:
{
  "verdict": "GUILTY" | "NOT_GUILTY" | "PROBATION",
  "integrityScore": 42,
  "grade": "D",
  "closingSpeech": "dramatic 2-sentence verdict announcement",
  "remediationOrder": ["concrete fix 1", "concrete fix 2", "concrete fix 3"]
}`,
        },
      ],
      { temperature: 0.4, proxyUrl: config.proxyUrl, fetchImpl: options?.fetchImpl },
    );

    const jParsed = extractJsonObject<JudgeOutput>(jRaw);
    if (!jParsed || !jParsed.verdict) {
      throw new Error('Judge agent returned invalid JSON');
    }
    trace[3].status = 'done';
    trace[3].durationMs = Date.now() - tJ;
    trace[3].summary = `${jParsed.verdict} (${jParsed.integrityScore}/100 · ${jParsed.grade})`;
    emit();

    // Merge LLM-uncovered accusations into evidence locker
    const mergedEvidence: EvidenceItem[] = [...staticEvidence];
    const usedIds = new Set(mergedEvidence.map((e) => e.id));

    pParsed.accusations.forEach((acc, i) => {
      const matched = mergedEvidence.find(
        (e) => e.id === acc.evidenceId || (e.filePath === acc.filePath && Math.abs(e.lineStart - acc.lineStart) <= 5),
      );
      if (matched) {
        acc.evidenceId = matched.id;
      } else {
        const newId = `EX-${String(mergedEvidence.length + 1).padStart(2, '0')}`;
        if (!usedIds.has(newId)) {
          usedIds.add(newId);
          acc.evidenceId = newId;
          mergedEvidence.push({
            id: newId,
            ruleId: `llm-charge-${i + 1}`,
            filePath: acc.filePath || parsed.files[0]?.newPath || 'diff',
            lineStart: Number.isFinite(acc.lineStart) ? Math.max(1, acc.lineStart) : 1,
            lineEnd: Number.isFinite(acc.lineStart) ? Math.max(1, acc.lineStart + 2) : 3,
            snippet: compactDiff.slice(0, 260),
            category: acc.severity === 'critical' ? 'security' : 'reliability',
            severity: acc.severity || 'major',
            title: acc.title,
            summary: acc.speech,
            prosecutorArgument: acc.speech,
            defenseExcuse: dParsed.rebuttals[i]?.speech ?? '',
            remediation: jParsed.remediationOrder?.[i] ?? '',
          });
        }
      }
    });

    // Assemble Multi-Agent TrialScript beats
    const beats: TrialBeat[] = [];
    let bid = 1;
    const addBeat = (b: Omit<TrialBeat, 'id'>) => beats.push({ id: `ai-beat-${bid++}`, ...b });

    addBeat({
      speaker: 'judge',
      speakerName: names.judge,
      pose: 'gavel',
      camera: 'judge',
      sfx: 'gavel',
      bgm: 'lobby',
      text:
        locale === 'zh'
          ? `肃静！最高代码法院多智能体合议庭正式开庭审理 [${baseline.verdict.caseNumber}]：《${baseline.metadata.title}》！`
          : locale === 'ja'
            ? `静粛に！最高コード裁判所マルチエージェント合議部、事件 [${baseline.verdict.caseNumber}]：「${baseline.metadata.title}」の公判を開廷します！`
            : `Order! The Multi-Agent Supreme Code Court is now in session for Case [${baseline.verdict.caseNumber}]: "${baseline.metadata.title}"!`,
    });

    addBeat({
      speaker: 'witness',
      speakerName: `${names.witness} (@${baseline.metadata.author})`,
      pose: 'sweating',
      camera: 'witness',
      text: dParsed.witnessExcuse || baseline.beats[1]?.text || 'I thought the tests passed!',
    });

    addBeat({
      speaker: 'prosecutor',
      speakerName: `${names.prosecutor} [${pModel.model}]`,
      pose: 'smug',
      camera: 'prosecutor',
      bgm: 'examination',
      text: pParsed.openingStatement,
    });

    pParsed.accusations.forEach((acc, idx) => {
      const rebuttal = dParsed.rebuttals[idx];
      const damage = acc.severity === 'critical' ? 24 : acc.severity === 'major' ? 14 : 7;

      addBeat({
        speaker: 'prosecutor',
        speakerName: `${names.prosecutor} [${pModel.model}]`,
        pose: idx % 2 === 0 ? 'pointing' : 'desk_slam',
        camera: 'prosecutor',
        cutIn: acc.shout || (idx === 0 ? 'OBJECTION' : 'HOLD_IT'),
        evidenceId: acc.evidenceId,
        damageToIntegrity: damage,
        sfx: idx === 0 ? 'objection' : 'desk_slam',
        bgm: idx >= 1 ? 'pursuit' : undefined,
        speedlines: acc.severity === 'critical',
        text: `[${acc.evidenceId ?? `EX-0${idx + 1}`} · ${acc.filePath}:${acc.lineStart}] ${acc.speech}`,
      });

      if (rebuttal) {
        addBeat({
          speaker: 'defense',
          speakerName: `${names.defense} [${dModel.model}]`,
          pose: rebuttal.isValidDefense ? 'pointing' : 'sweating',
          camera: 'defense',
          cutIn: rebuttal.shout || (rebuttal.isValidDefense ? 'OBJECTION' : 'TAKE_THAT'),
          evidenceId: acc.evidenceId,
          sfx: rebuttal.isValidDefense ? 'objection' : 'desk_slam',
          text: rebuttal.speech,
          interactiveDecision:
            idx === 0
              ? {
                  prompt:
                    locale === 'zh'
                      ? `针对多智能体交锋焦点「${acc.title}」，您作为主审法官支持哪一方？`
                      : locale === 'ja'
                        ? `マルチエージェント攻防の焦点「${acc.title}」——裁判長としてどちらの主張を認めますか？`
                        : `Your Honor, who wins this exchange on "${acc.title}"?`,
                  sustainLabel:
                    locale === 'zh' ? '采纳检方指控 (-8 清白)' : locale === 'ja' ? '検事の指控を採用 (-8)' : 'Sustain Prosecutor (-8)',
                  overruleLabel:
                    locale === 'zh' ? '支持辩方反驳 (+8 清白)' : locale === 'ja' ? '弁護側の反論を支持 (+8)' : 'Support Defense (+8)',
                  sustainDelta: -8,
                  overruleDelta: 8,
                  sustainReply:
                    locale === 'zh'
                      ? '大法官记录在案：检方证据扎实，辩解无效！'
                      : locale === 'ja'
                        ? '裁判長、記録に採用：検側の証拠は確かで、弁解は無効！'
                        : 'Judge Turing: Noted! The prosecution’s point stands firm!',
                  overruleReply:
                    locale === 'zh'
                      ? '大法官记录在案：辩方言之有理，酌情采纳！'
                      : locale === 'ja'
                        ? '裁判長、記録に採用：弁護側の反論には一理ある——情状酌量！'
                        : 'Judge Turing: Fair counter-argument! Granted leniency.',
                }
              : undefined,
        });
      }
    });

    const clampedScore = Math.max(0, Math.min(100, Math.round(Number(jParsed.integrityScore) || 50)));
    const validVerdict: VerdictType =
      jParsed.verdict === 'GUILTY' || jParsed.verdict === 'NOT_GUILTY' || jParsed.verdict === 'PROBATION'
        ? jParsed.verdict
        : clampedScore >= 80
          ? 'NOT_GUILTY'
          : clampedScore >= 55
            ? 'PROBATION'
            : 'GUILTY';

    addBeat({
      speaker: 'judge',
      speakerName: `${names.judge} [${jModel.model}]`,
      pose: 'gavel',
      camera: 'judge',
      cutIn: validVerdict === 'NOT_GUILTY' ? 'NOT_GUILTY' : 'GUILTY',
      sfx: 'verdict',
      bgm: 'verdict',
      text: jParsed.closingSpeech,
    });

    return {
      ...baseline,
      engineMode: 'multi_agent_llm',
      evidence: mergedEvidence,
      beats,
      agentTrace: trace,
      verdict: {
        verdict: validVerdict,
        integrityScore: clampedScore,
        grade: jParsed.grade || baseline.verdict.grade,
        caseNumber: baseline.verdict.caseNumber,
        charges: pParsed.accusations.map((a) => ({
          title: a.title,
          severity: a.severity || 'major',
          fileRef: `${a.filePath}:${a.lineStart}`,
          category: a.severity === 'critical' ? 'security' : 'reliability',
        })),
        prosecutorQuote: pParsed.signatureQuote || baseline.verdict.prosecutorQuote,
        defenseQuote: dParsed.signatureQuote || baseline.verdict.defenseQuote,
        judgeClosing: jParsed.closingSpeech || baseline.verdict.judgeClosing,
        remediationOrder:
          Array.isArray(jParsed.remediationOrder) && jParsed.remediationOrder.length > 0
            ? jParsed.remediationOrder
            : baseline.verdict.remediationOrder,
      },
    };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    const failedIdx = trace.findIndex((t) => t.status === 'running' || t.status === 'pending');
    if (failedIdx !== -1) {
      trace[failedIdx].status = 'fallback';
      trace[failedIdx].summary =
        locale === 'zh'
          ? `LLM 调用失败，已无损回退至本地法医引擎 (${errMsg.slice(0, 60)})`
          : locale === 'ja'
            ? `LLM 呼び出しに失敗——ローカル法医エンジンへシームレスにフォールバックしました (${errMsg.slice(0, 60)})`
            : `LLM call failed; fell back cleanly to local forensic engine (${errMsg.slice(0, 60)})`;
    }
    emit();
    return {
      ...baseline,
      agentTrace: trace,
    };
  }
}
