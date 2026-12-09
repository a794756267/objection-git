import {
  buildCompactDiffSummary,
  callLLMWithTelemetry,
  computeIntegrityAndVerdict,
  extractJsonFromLlm,
  parseUnifiedDiff,
  PROMPT_INJECTION_GUARD_NOTICE,
  runForensicAnalysis,
  runLegacyV1MultiAgentTrial,
  runReviewEngineV2,
  verifyAndExtractDiffLocation,
  wrapUntrustedCodeBlock,
} from '../../packages/core/dist/index.js';
import { createMeteredFetch, loadLocalLlmEnv } from './apiMeter.mjs';

/**
 * Architecture A: Original V1 Static Regex Forensics (60k diff parser slice + raw forensicRules)
 */
export async function runArchA_LegacyStatic(caseInput, locale = 'en') {
  const t0 = Date.now();
  const parsed60k = parseUnifiedDiff(caseInput.diff, 60_000);
  const fullParsed = parseUnifiedDiff(caseInput.diff);
  const metadata = {
    id: 'arch-a',
    title: caseInput.title || 'PR',
    source: caseInput.source,
    repoName: caseInput.repoName || 'repo',
    refLabel: caseInput.refLabel || 'HEAD',
    author: caseInput.author || 'dev',
    commitMessage: caseInput.commitMessage || '',
    filesChanged: parsed60k.files.length,
    additions: parsed60k.totalAdditions,
    deletions: parsed60k.totalDeletions,
    timestamp: new Date().toISOString(),
  };
  const evidence = runForensicAnalysis(parsed60k, metadata, locale);
  const verdict = computeIntegrityAndVerdict(evidence);
  const reviewableCount = Math.max(1, fullParsed.files.length);

  return {
    arch: 'A_legacy_static',
    durationMs: Date.now() - t0,
    fileCoverageRatio: Math.min(1, parsed60k.files.length / reviewableCount),
    filesReviewed: parsed60k.files.length,
    reviewableFiles: fullParsed.files.length,
    verdict: verdict.verdict,
    integrityScore: verdict.score,
    apiCallsCount: 0,
    failedCallsCount: 0,
    jsonFailCount: 0,
    degraded: false,
    promptTokens: 0,
    completionTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    findings: evidence.map((e) => ({
      id: e.id,
      filePath: e.filePath,
      lineStart: e.lineStart,
      severity: e.severity,
      category: e.category,
      title: e.title,
      summary: `${e.summary} ${e.prosecutorArgument}`,
      remediation: e.remediation,
      verificationStatus: 'confirmed',
    })),
  };
}

/**
 * Architecture B: Single-LLM Code Reviewer (1 prompt, single-pass JSON review, 24k char budget)
 */
export async function runArchB_SingleLlm(caseInput, sampleId, phaseTag = 'phase-4-dev') {
  const { baseUrl, model, apiKey } = loadLocalLlmEnv();
  const transcripts = [];
  const meteredFetch = createMeteredFetch(
    { phase: phaseTag, experimentId: 'B_single_llm', sampleId, role: 'single_reviewer' },
    transcripts,
  );

  const t0 = Date.now();
  const fullParsed = parseUnifiedDiff(caseInput.diff);
  const compactDiff = buildCompactDiffSummary(fullParsed, 24_000);

  // Count how many files actually made it into the 24k single-prompt summary
  const includedFiles = fullParsed.files.filter((f) => {
    const p = f.newPath !== '/dev/null' ? f.newPath : f.oldPath;
    return compactDiff.includes(`=== FILE: ${p} `);
  });

  const cfg = { provider: 'openai-compatible', baseUrl, apiKey, model };
  let jsonFailCount = 0;
  let failedCallsCount = 0;
  let degraded = false;
  let metric = null;
  let parsedOut = null;

  try {
    const res = await callLLMWithTelemetry({
      stage: 'single_llm_review',
      cfg,
      temperature: 0.2,
      timeoutMs: 210_000,
      reasoningEffort: 'medium',
      fetchImpl: meteredFetch,
      messages: [
        {
          role: 'system',
          content: [
            `You are a Senior Software Engineer performing a single-pass code review.`,
            PROMPT_INJECTION_GUARD_NOTICE,
            `Report ONLY concrete software bugs, security flaws, concurrency races, stream/error defects, cross-file mismatches, or UI/i18n bugs.`,
            `If the diff has no real bugs, return {"findings": []}. Output strict JSON only.`,
          ].join('\n'),
        },
        {
          role: 'user',
          content: [
            `Repo: ${caseInput.repoName} | Title: ${caseInput.title}`,
            `Diff:\n${wrapUntrustedCodeBlock('diff', compactDiff)}`,
            `Return strict JSON:\n{\n  "findings": [\n    {\n      "filePath": "path",\n      "lineStart": 10,\n      "severity": "critical" | "major" | "minor",\n      "category": "logic",\n      "title": "defect title",\n      "summary": "root cause and impact",\n      "remediation": "fix"\n    }\n  ]\n}`,
          ].join('\n\n'),
        },
      ],
    });
    metric = res.metric;
    parsedOut = extractJsonFromLlm(res.text);
    if (!parsedOut || !Array.isArray(parsedOut.findings)) {
      jsonFailCount = 1;
      degraded = true;
    }
  } catch {
    failedCallsCount = 1;
    degraded = true;
  }

  const findings = (parsedOut?.findings ?? [])
    .map((f, idx) => {
      const loc = verifyAndExtractDiffLocation(fullParsed, f.filePath || '', Number(f.lineStart) || 1);
      return {
        id: `SINGLE-${idx + 1}`,
        filePath: loc.existsInDiff ? loc.resolvedPath : f.filePath || 'unknown',
        lineStart: loc.existsInDiff ? loc.lineStart : Number(f.lineStart) || 1,
        severity: f.severity === 'critical' || f.severity === 'major' || f.severity === 'minor' ? f.severity : 'major',
        category: f.category || 'logic',
        title: f.title || 'Issue',
        summary: f.summary || '',
        remediation: f.remediation || '',
        verificationStatus: 'confirmed',
      };
    });

  const reviewableCount = Math.max(1, fullParsed.files.length);
  const verdict = computeIntegrityAndVerdict(findings);

  return {
    arch: 'B_single_llm',
    durationMs: Date.now() - t0,
    fileCoverageRatio: degraded ? 0 : Math.min(1, includedFiles.length / reviewableCount),
    filesReviewed: degraded ? 0 : includedFiles.length,
    reviewableFiles: fullParsed.files.length,
    verdict: verdict.verdict,
    integrityScore: verdict.score,
    apiCallsCount: transcripts.length,
    failedCallsCount,
    jsonFailCount,
    degraded,
    promptTokens: metric?.promptTokens ?? 0,
    completionTokens: metric?.completionTokens ?? 0,
    reasoningTokens: metric?.reasoningTokens ?? 0,
    totalTokens: metric?.totalTokens ?? 0,
    findings,
  };
}

/**
 * Architecture C: Original V1 Multi-Agent (60k parser slice + 7.5k compact diff + 3 roleplay calls)
 */
export async function runArchC_LegacyV1MultiAgent(caseInput, sampleId, phaseTag = 'phase-4-dev') {
  const { baseUrl, model, apiKey } = loadLocalLlmEnv();
  const transcripts = [];
  const meteredFetch = createMeteredFetch(
    { phase: phaseTag, experimentId: 'C_legacy_v1_multi_agent', sampleId, role: 'v1_multi_agent' },
    transcripts,
  );

  const t0 = Date.now();
  const fullParsed = parseUnifiedDiff(caseInput.diff);
  const parsed60k = parseUnifiedDiff(caseInput.diff, 60_000);
  const compact7500 = buildCompactDiffSummary(parsed60k, 7500);
  const includedFiles = parsed60k.files.filter((f) => {
    const p = f.newPath !== '/dev/null' ? f.newPath : f.oldPath;
    return compact7500.includes(`=== FILE: ${p} `);
  });

  const config = {
    enabled: true,
    perRoleOverride: false,
    defaultModel: { provider: 'openai-compatible', baseUrl, apiKey, model },
  };

  const script = await runLegacyV1MultiAgentTrial(caseInput, 'en', config, {
    fetchImpl: meteredFetch,
  });

  const degraded = script.engineMode !== 'multi_agent_llm' || script.agentTrace.some((t) => t.status === 'fallback');
  const promptTokens = transcripts.reduce((s, c) => s + (c.usage?.prompt_tokens ?? 0), 0);
  const completionTokens = transcripts.reduce((s, c) => s + (c.usage?.completion_tokens ?? 0), 0);
  const reasoningTokens = transcripts.reduce(
    (s, c) => s + (c.usage?.completion_tokens_details?.reasoning_tokens ?? 0),
    0,
  );
  const totalTokens = transcripts.reduce((s, c) => s + (c.usage?.total_tokens ?? 0), 0);
  const failedCallsCount = transcripts.filter((c) => c.httpStatus !== 200).length;

  // V1 charges filed by Prosecutor/Judge
  const findings = script.verdict.charges.map((ch, idx) => {
    const [fp, ln] = ch.fileRef.split(':');
    const matchedEv = script.evidence.find((e) => e.title === ch.title);
    return {
      id: `V1-${idx + 1}`,
      filePath: fp || 'unknown',
      lineStart: Number(ln) || 1,
      severity: ch.severity,
      category: ch.category,
      title: ch.title,
      summary: matchedEv ? `${matchedEv.summary} ${matchedEv.prosecutorArgument}` : ch.title,
      remediation: script.verdict.remediationOrder?.[idx] || '',
      verificationStatus: 'confirmed',
    };
  });

  const reviewableCount = Math.max(1, fullParsed.files.length);

  return {
    arch: 'C_legacy_v1_multi_agent',
    durationMs: Date.now() - t0,
    fileCoverageRatio: degraded ? 0 : Math.min(1, includedFiles.length / reviewableCount),
    filesReviewed: degraded ? 0 : includedFiles.length,
    reviewableFiles: fullParsed.files.length,
    verdict: script.verdict.verdict,
    // Also record whether V1 Poster would have contradicted script.verdict due to raw static criticals!
    posterVerdictContradiction:
      script.verdict.verdict !== 'GUILTY' &&
      script.evidence.some((e) => e.severity === 'critical'),
    integrityScore: script.verdict.integrityScore,
    apiCallsCount: transcripts.length,
    failedCallsCount,
    jsonFailCount: degraded && failedCallsCount === 0 ? 1 : 0,
    degraded,
    promptTokens,
    completionTokens,
    reasoningTokens,
    totalTokens,
    findings,
  };
}

/**
 * Architecture D: V2 Intelligent Multi-Agent Review Engine
 */
export async function runArchD_V2MultiAgent(
  caseInput,
  sampleId,
  experimentId = 'D_v2_iter1',
  v2Overrides = {},
  phaseTag = 'phase-4-dev',
) {
  const { baseUrl, model, apiKey } = loadLocalLlmEnv();
  const transcripts = [];
  const meteredFetch = createMeteredFetch(
    { phase: phaseTag, experimentId, sampleId, role: 'v2_multi_agent' },
    transcripts,
  );

  const config = {
    enabled: true,
    reviewMode: v2Overrides.reviewMode ?? 'deep',
    reasoningEffort: v2Overrides.reasoningEffort ?? 'medium',
    maxApiCalls: v2Overrides.maxApiCalls ?? 12,
    maxConcurrency: v2Overrides.maxConcurrency ?? 3,
    requestTimeoutMs: 210_000,
    temperature: v2Overrides.temperature ?? 0.2,
    perRoleOverride: false,
    defaultModel: { provider: 'openai-compatible', baseUrl, apiKey, model },
  };

  const script = await runReviewEngineV2(caseInput, 'en', config, {
    fetchImpl: meteredFetch,
  });

  const tel = script.telemetry;
  const cov = script.coverage;
  // Confirmed findings are the official convicted defects in V2
  const confirmedFindings = (script.allFindings ?? script.evidence).filter(
    (f) => f.verificationStatus === 'confirmed',
  );
  const uncertainFindings = (script.allFindings ?? script.evidence).filter(
    (f) => f.verificationStatus === 'uncertain',
  );
  const rejectedFindings = (script.allFindings ?? script.evidence).filter(
    (f) => f.verificationStatus === 'rejected',
  );

  return {
    arch: experimentId,
    durationMs: tel?.totalDurationMs ?? 0,
    fileCoverageRatio: cov?.fileCoverageRatio ?? 1,
    filesReviewed: cov?.llmReviewedFilesCount ?? 0,
    reviewableFiles: cov?.reviewableFilesCount ?? 0,
    completionStatus: cov?.completionStatus ?? 'complete',
    verdict: script.verdict.verdict,
    posterVerdictContradiction: false,
    integrityScore: script.verdict.integrityScore,
    apiCallsCount: tel?.apiCallsCount ?? transcripts.length,
    failedCallsCount: tel?.failedCallsCount ?? 0,
    jsonFailCount: 0,
    degraded: cov?.completionStatus === 'degraded_offline',
    promptTokens: tel?.promptTokens ?? 0,
    completionTokens: tel?.completionTokens ?? 0,
    reasoningTokens: tel?.reasoningTokens ?? 0,
    totalTokens: tel?.totalTokens ?? 0,
    contextFilesRead: tel?.contextFilesRead ?? [],
    findings: confirmedFindings.map((f) => ({
      id: f.id,
      filePath: f.filePath,
      lineStart: f.lineStart,
      severity: f.severity,
      category: f.category,
      title: f.title,
      summary: `${f.rootCause ?? ''} ${f.impact ?? ''} ${f.prosecutorArgument ?? ''}`.trim(),
      remediation: f.remediation,
      confidence: f.confidence,
      verificationStatus: f.verificationStatus,
      defenseVerdictReason: f.defenseVerdictReason,
    })),
    uncertainCount: uncertainFindings.length,
    rejectedCount: rejectedFindings.length,
    uncertainFindings: uncertainFindings.map((f) => ({
      id: f.id,
      filePath: f.filePath,
      lineStart: f.lineStart,
      severity: f.severity,
      title: f.title,
      summary: f.rootCause ?? f.summary,
    })),
    rejectedFindings: rejectedFindings.map((f) => ({
      id: f.id,
      filePath: f.filePath,
      lineStart: f.lineStart,
      severity: f.severity,
      title: f.title,
      reason: f.defenseVerdictReason,
      sourceStage: f.sourceStage,
    })),
  };
}
