import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  parseUnifiedDiff,
  buildCompactDiffSummary,
  runForensicAnalysis,
  runMultiAgentTrial,
} from '../../packages/core/dist/index.js';
import {
  CACHE_DIR,
  REPO_ROOT,
  createMeteredFetch,
  getBudgetStatus,
  loadLocalLlmEnv,
  redactSecrets,
} from './apiMeter.mjs';

const LOCKED_SHA = '30eaf9e8d4ad7c48761f210be8e9ff5b03f6cb28';
const REPO_SLUG = 'a794756267/objection-git';

function loadLockedPr4CommitSnapshot() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cacheFile = path.join(CACHE_DIR, `pr4-${LOCKED_SHA.slice(0, 8)}.json`);
  if (fs.existsSync(cacheFile)) {
    return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  }
  const raw = execFileSync('gh', ['api', `repos/${REPO_SLUG}/commits/${LOCKED_SHA}`], {
    encoding: 'utf8',
    maxBuffer: 25 * 1024 * 1024,
  });
  fs.writeFileSync(cacheFile, raw, 'utf8');
  return JSON.parse(raw);
}

function filesToV1UnifiedDiff(files) {
  const chunks = [];
  for (const file of files) {
    if (!file.patch) continue;
    const oldPath =
      file.status === 'added' ? '/dev/null' : `a/${file.previous_filename ?? file.filename}`;
    const newPath = file.status === 'removed' ? '/dev/null' : `b/${file.filename}`;
    chunks.push(
      `diff --git a/${file.previous_filename ?? file.filename} b/${file.filename}`,
      `--- ${oldPath}`,
      `+++ ${newPath}`,
      file.patch,
    );
  }
  return chunks.join('\n');
}

async function main() {
  const commitData = loadLockedPr4CommitSnapshot();
  const ghFiles = commitData.files || [];
  const rawDiff = filesToV1UnifiedDiff(ghFiles);

  const caseInput = {
    source: 'github_pr',
    title: 'feat(i18n): add Japanese (ja) courtroom localization (異議あり! mode)',
    repoName: REPO_SLUG,
    refLabel: `PR #4 (${LOCKED_SHA.slice(0, 7)})`,
    author: commitData.author?.login || 'Ryuto-dev',
    commitMessage: 'feat(i18n): add japanese (ja) courtroom localization',
    url: 'https://github.com/a794756267/objection-git/pull/4',
    diff: rawDiff,
  };

  // V1 deterministic diagnostics before LLM
  const v1Parsed = parseUnifiedDiff(rawDiff); // default maxChars = 60_000
  const fullUnclampedParsed = parseUnifiedDiff(rawDiff, 10_000_000);
  const v1StaticEvidence = runForensicAnalysis(v1Parsed, caseInput, 'zh');
  const v1CompactDiffProsecutor = buildCompactDiffSummary(v1Parsed, 7500);
  const v1CompactDiffDefense = v1CompactDiffProsecutor.slice(0, 4500);

  const parsedPaths = new Set(v1Parsed.files.map((f) => f.newPath));
  const compactPaths = new Set(
    [...v1CompactDiffProsecutor.matchAll(/^=== FILE: (.+?) \(\+\d+ \/ -\d+\) ===$/gm)].map(
      (m) => m[1],
    ),
  );

  const fileAudit = ghFiles.map((f) => {
    const parsedFile = v1Parsed.files.find((pf) => pf.newPath === f.filename);
    const unclampedFile = fullUnclampedParsed.files.find((pf) => pf.newPath === f.filename);
    let parserStatus = 'dropped_by_60k_char_slice';
    if (parsedFile) {
      parserStatus =
        unclampedFile &&
        (parsedFile.additions !== unclampedFile.additions ||
          parsedFile.deletions !== unclampedFile.deletions)
          ? `partially_sliced (+${parsedFile.additions}/-${parsedFile.deletions} vs +${unclampedFile.additions}/-${unclampedFile.deletions})`
          : 'parsed_complete';
    }
    return {
      filename: f.filename,
      ghAdditions: f.additions,
      ghDeletions: f.deletions,
      patchChars: f.patch ? f.patch.length : 0,
      inParser60k: parsedPaths.has(f.filename),
      parserStatus,
      inStaticForensics: parsedPaths.has(f.filename),
      inProsecutor7500Chars: compactPaths.has(f.filename),
    };
  });

  // Run actual V1 Multi-Agent Trial against real step-5 API
  const { baseUrl, model, apiKey } = loadLocalLlmEnv();
  const transcripts = [];
  const budgetBefore = getBudgetStatus();
  const tStart = Date.now();

  const meteredFetch = createMeteredFetch(
    {
      phase: 'phase-0-baseline',
      experimentId: 'v1-multi-agent-baseline',
      sampleId: 'pr4-30eaf9e8',
      role: 'v1-pipeline',
      timeoutMs: 180_000,
    },
    transcripts,
  );

  const script = await runMultiAgentTrial(
    caseInput,
    'zh',
    {
      enabled: true,
      perRoleOverride: false,
      defaultModel: {
        provider: 'openai-compatible',
        baseUrl,
        apiKey,
        model,
      },
      temperature: 0.75,
    },
    { fetchImpl: meteredFetch },
  );

  const totalWallMs = Date.now() - tStart;
  const budgetAfter = getBudgetStatus();

  // Reproduce VerdictPoster's independent verdict override bug
  const finalScore = script.verdict.integrityScore;
  const hasCriticalInMergedEvidence = script.evidence.some((e) => e.severity === 'critical');
  const posterOverriddenVerdict =
    finalScore >= 80 && !hasCriticalInMergedEvidence
      ? 'NOT_GUILTY'
      : finalScore >= 52 && !hasCriticalInMergedEvidence
        ? 'PROBATION'
        : 'GUILTY';

  const baselineReport = {
    lockedCommitSha: LOCKED_SHA,
    repo: REPO_SLUG,
    prUrl: caseInput.url,
    timestamp: new Date().toISOString(),
    githubGroundTruth: {
      totalFiles: ghFiles.length,
      totalAdditions: ghFiles.reduce((s, f) => s + f.additions, 0),
      totalDeletions: ghFiles.reduce((s, f) => s + f.deletions, 0),
      rawCombinedDiffChars: rawDiff.length,
    },
    v1PipelineCoverage: {
      fetchedFilesCount: ghFiles.length,
      parsedFilesCount: v1Parsed.files.length,
      parsedAdditions: v1Parsed.totalAdditions,
      parsedDeletions: v1Parsed.totalDeletions,
      parserTruncatedFlag: v1Parsed.truncated,
      ignoredFiles: v1Parsed.ignoredFiles,
      staticForensicsFilesCovered: v1Parsed.files.length,
      staticPreliminaryExhibitsCount: v1StaticEvidence.length,
      prosecutorInputChars: v1CompactDiffProsecutor.length,
      defenseDiffInputChars: v1CompactDiffDefense.length,
      llmReviewedFilesCount: compactPaths.size,
      llmReviewedFiles: [...compactPaths],
      fileByFileAudit: fileAudit,
    },
    v1VerdictSplitBug: {
      judgeAgentVerdict: script.verdict.verdict,
      judgeAgentScore: script.verdict.integrityScore,
      judgeAgentGrade: script.verdict.grade,
      displayedChargesCount: script.verdict.charges.length,
      displayedCharges: script.verdict.charges,
      mergedEvidenceTotalCount: script.evidence.length,
      hiddenCriticalStaticEvidenceInScript: script.evidence
        .filter((e) => e.severity === 'critical')
        .map((e) => ({ id: e.id, ruleId: e.ruleId, filePath: e.filePath, lineStart: e.lineStart, title: e.title })),
      posterRenderedVerdict: posterOverriddenVerdict,
      mismatchDetected: posterOverriddenVerdict !== script.verdict.verdict,
    },
    telemetry: {
      wallClockMs: totalWallMs,
      llmCallsUsed: budgetAfter.used - budgetBefore.used,
      promptTokens: budgetAfter.promptTokens - budgetBefore.promptTokens,
      completionTokens: budgetAfter.completionTokens - budgetBefore.completionTokens,
      reasoningTokens: budgetAfter.reasoningTokens - budgetBefore.reasoningTokens,
      totalTokens: budgetAfter.totalTokens - budgetBefore.totalTokens,
      agentTrace: script.agentTrace,
    },
    rawAgentTranscriptsRedacted: transcripts,
    finalVerdictObject: script.verdict,
  };

  const outPath = path.resolve(REPO_ROOT, 'docs/review-engine-v2/raw/baseline-pr4-v1.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, redactSecrets(baselineReport), 'utf8');

  console.log('=== V1 BASELINE REPRODUCTION SUMMARY ===');
  console.log('GitHub Truth:', baselineReport.githubGroundTruth);
  console.log('V1 Coverage: parsedFiles=', v1Parsed.files.length, `(+${v1Parsed.totalAdditions}/-${v1Parsed.totalDeletions})`, 'llmFiles=', compactPaths.size, [...compactPaths]);
  console.log('Static Exhibits:', v1StaticEvidence.length);
  console.log('Judge Verdict:', script.verdict.verdict, 'Score:', script.verdict.integrityScore, 'Grade:', script.verdict.grade);
  console.log('Poster Rendered Verdict:', posterOverriddenVerdict, 'Mismatch:', posterOverriddenVerdict !== script.verdict.verdict);
  console.log('Displayed Charges:', JSON.stringify(script.verdict.charges, null, 2));
  console.log('Telemetry:', baselineReport.telemetry);
  console.log('Budget Status:', getBudgetStatus());
}

main().catch((err) => {
  console.error('Baseline reproduction failed:', redactSecrets(String(err)));
  process.exit(1);
});
