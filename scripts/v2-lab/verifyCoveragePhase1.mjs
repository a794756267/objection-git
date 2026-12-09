import fs from 'node:fs';
import path from 'node:path';
import {
  buildOfflineTrialScript,
  fetchGitHubCase,
  filterStaticForensicHints,
  parseUnifiedDiff,
  planReviewChunks,
  runForensicAnalysis,
} from '../../packages/core/dist/index.js';
import {
  getGitHubToken,
  loadBenchmarkDataset,
  loadSampleCaseInput,
} from './datasetLoader.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');

async function main() {
  const token = getGitHubToken();
  const ds = loadBenchmarkDataset();
  const dev01Sample = ds.samples.find((s) => s.id === 'DEV-01');
  const dev01Input = loadSampleCaseInput(dev01Sample);

  const parsedPr4 = parseUnifiedDiff(dev01Input.diff);
  const planPr4Deep = planReviewChunks(parsedPr4, { mode: 'deep', maxChunks: 10 });
  const planPr4Fast = planReviewChunks(parsedPr4, { mode: 'fast', maxChunks: 2 });
  const offlinePr4 = buildOfflineTrialScript(dev01Input, 'zh');
  const rawStaticPr4 = runForensicAnalysis(parsedPr4, offlinePr4.metadata, 'zh');
  const filteredStaticPr4 = filterStaticForensicHints(rawStaticPr4, parsedPr4);

  console.log('=== 1. PR #4 (30eaf9e8) Coverage & Static Noise Audit ===');
  console.log({
    totalFilesInPr: dev01Input.totalFilesInPr,
    parsedFiles: parsedPr4.files.length,
    additions: parsedPr4.totalAdditions,
    deletions: parsedPr4.totalDeletions,
    truncated: parsedPr4.truncated,
    deepChunksCount: planPr4Deep.chunks.length,
    deepChunkSizes: planPr4Deep.chunks.map((c) => ({
      id: c.chunkId,
      group: c.groupLabel,
      files: c.entries.length,
      chars: c.totalChars,
    })),
    deepFullyPlanned: planPr4Deep.fullyPlannedFiles.length,
    deepPartiallyPlanned: planPr4Deep.partiallyPlannedFiles.length,
    deepBudgetSkipped: planPr4Deep.budgetSkippedFiles.length,
    fastFullyPlanned: planPr4Fast.fullyPlannedFiles.length,
    fastBudgetSkipped: planPr4Fast.budgetSkippedFiles.length,
    rawStaticHits: rawStaticPr4.length,
    rawStaticCriticals: rawStaticPr4.filter((e) => e.severity === 'critical').length,
    filteredActiveStaticHints: filteredStaticPr4.filter((e) => e.verificationStatus === 'static_hint').length,
    filteredSuppressedStaticNoise: filteredStaticPr4.filter((e) => e.verificationStatus === 'rejected').length,
    offlineVerdictAfterV2: offlinePr4.verdict.verdict,
    offlineScoreAfterV2: offlinePr4.verdict.integrityScore,
    offlineCoverageStatus: offlinePr4.coverage?.completionStatus,
    offlineCoverageNote: offlinePr4.coverage?.completionNote,
  });

  // 2. Verify live multi-page GitHub PR fetch on honojs/hono#5708 (>100 files -> 149 files across 2 pages!)
  console.log('\n=== 2. Large Multi-Page PR Fetch (honojs/hono#5708, >100 files) ===');
  const largePrInput = await fetchGitHubCase('honojs/hono#5708', { githubToken: token });
  const parsedLarge = parseUnifiedDiff(largePrInput.diff);
  const offlineLarge = buildOfflineTrialScript(largePrInput, 'en');
  const planLargeDeep = planReviewChunks(parsedLarge, { mode: 'deep', maxChunks: 10 });

  console.log({
    repo: largePrInput.repoName,
    ref: largePrInput.refLabel,
    baseSha: largePrInput.baseSha?.slice(0, 8),
    headSha: largePrInput.headSha?.slice(0, 8),
    totalFilesInPr: largePrInput.totalFilesInPr,
    fetchedFilesCount: largePrInput.fetchedFiles?.length,
    preSkippedFilesCount: largePrInput.preSkippedFiles?.length,
    parsedReviewableFiles: parsedLarge.files.length,
    ignoredLockOrBuildFiles: parsedLarge.ignoredFiles.length,
    offlineCoverageStatus: offlineLarge.coverage?.completionStatus,
    offlineCoverageRatio: offlineLarge.coverage?.fileCoverageRatio,
    deep10ChunksPlannedFiles:
      planLargeDeep.fullyPlannedFiles.length + planLargeDeep.partiallyPlannedFiles.length,
    deep10ChunksExplicitlySkippedByBudget: planLargeDeep.budgetSkippedFiles.length,
  });

  const reportData = {
    timestamp: new Date().toISOString(),
    pr4: {
      totalFilesInPr: dev01Input.totalFilesInPr,
      parsedFiles: parsedPr4.files.length,
      additions: parsedPr4.totalAdditions,
      deletions: parsedPr4.totalDeletions,
      deepChunks: planPr4Deep.chunks.map((c) => ({
        chunkId: c.chunkId,
        groupLabel: c.groupLabel,
        files: c.entries.map((e) => e.filePath),
        totalChars: c.totalChars,
      })),
      deepFullyPlannedCount: planPr4Deep.fullyPlannedFiles.length,
      deepPartiallyPlannedCount: planPr4Deep.partiallyPlannedFiles.length,
      deepSkippedCount: planPr4Deep.budgetSkippedFiles.length,
      fastPlannedCount: planPr4Fast.fullyPlannedFiles.length,
      fastSkippedCount: planPr4Fast.budgetSkippedFiles.length,
      rawStaticHits: rawStaticPr4.length,
      suppressedStaticNoise: filteredStaticPr4.filter((e) => e.verificationStatus === 'rejected').length,
      remainingStaticHints: filteredStaticPr4
        .filter((e) => e.verificationStatus === 'static_hint')
        .map((e) => ({ ruleId: e.ruleId, filePath: e.filePath, line: e.lineStart, severity: e.severity })),
    },
    largeMultiPagePr: {
      target: 'honojs/hono#5708',
      baseSha: largePrInput.baseSha,
      headSha: largePrInput.headSha,
      totalFilesInPr: largePrInput.totalFilesInPr,
      fetchedFilesCount: largePrInput.fetchedFiles?.length,
      parsedReviewableFiles: parsedLarge.files.length,
      preSkippedFiles: largePrInput.preSkippedFiles,
      ignoredFiles: parsedLarge.ignoredFiles,
      deep10ChunksCovered:
        planLargeDeep.fullyPlannedFiles.length + planLargeDeep.partiallyPlannedFiles.length,
      deep10ChunksBudgetSkippedCount: planLargeDeep.budgetSkippedFiles.length,
    },
  };

  fs.writeFileSync(
    path.join(ROOT, 'docs/review-engine-v2/raw/phase1-coverage-verification.json'),
    JSON.stringify(reportData, null, 2),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
