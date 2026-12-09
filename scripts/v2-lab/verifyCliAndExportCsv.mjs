import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  fetchGitHubCase,
  formatPrCommentMarkdown,
  runMultiAgentTrial,
} from '../../packages/core/dist/index.js';
import { renderTerminalCourtroom } from '../../packages/cli/dist/terminalCourt.js';
import { createMeteredFetch, getBudgetStatus, loadLocalLlmEnv, redactSecrets } from './apiMeter.mjs';
import { getGitHubToken } from './datasetLoader.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNS_DIR = path.join(ROOT, 'docs/review-engine-v2/raw/runs');

function generateExperimentCsv() {
  const rows = [
    [
      'split',
      'architecture',
      'samples_count',
      'avg_file_coverage_ratio',
      'known_defects_total',
      'tp_known',
      'tp_extra_verified',
      'tp_total_verified',
      'fp',
      'fn_known',
      'unverified',
      'precision',
      'recall_known_defects',
      'recall_verified_defects',
      'f1_known',
      'f1_verified',
      'location_accuracy',
      'severity_exact_accuracy',
      'api_calls_total',
      'api_calls_failed',
      'api_call_success_rate',
      'json_fail_rate',
      'degraded_runs',
      'poster_verdict_contradictions',
      'avg_duration_ms',
      'total_duration_ms',
      'prompt_tokens',
      'completion_tokens',
      'reasoning_tokens',
      'total_tokens',
    ].join(','),
  ];

  const orderedFiles = [
    ['dev', 'dev__A_legacy_static.json'],
    ['dev', 'dev__B_single_llm_110s_aborted.json'],
    ['dev', 'dev__B_single_llm.json'],
    ['dev', 'dev__C_legacy_v1_multi_agent.json'],
    ['dev', 'dev__D_v2_iter1.json'],
    ['dev', 'dev__D_v2_iter2.json'],
    ['dev', 'dev__D_v2_iter3.json'],
    ['dev', 'dev__D_v2_iter4.json'],
    ['holdout', 'holdout__A_legacy_static.json'],
    ['holdout', 'holdout__B_single_llm.json'],
    ['holdout', 'holdout__C_legacy_v1_multi_agent.json'],
    ['holdout', 'holdout__D_v2_final.json'],
  ];

  for (const [split, fname] of orderedFiles) {
    const fpath = path.join(RUNS_DIR, fname);
    if (!fs.existsSync(fpath)) continue;
    const data = JSON.parse(fs.readFileSync(fpath, 'utf8'));
    const s = data.summary;
    if (!s) continue;
    const archLabel = fname.includes('110s_aborted') ? 'B_single_llm_110s_timeout' : s.arch;
    rows.push(
      [
        split,
        archLabel,
        s.samplesCount,
        s.avgFileCoverageRatio,
        s.knownIssuesTotal,
        s.tpKnown,
        s.tpExtra,
        s.tpTotal,
        s.fp,
        s.fnKnown,
        s.unverified,
        s.precision,
        s.knownDefectRecall,
        s.verifiedRecall,
        s.f1,
        s.f1Verified,
        s.locationAccuracy,
        s.severityExactAccuracy,
        s.totalApiCalls,
        s.failedCalls,
        s.callSuccessRate,
        s.jsonFailRate,
        s.degradedRuns,
        s.posterContradictions,
        s.avgDurationMs,
        s.totalDurationMs,
        s.promptTokens,
        s.completionTokens,
        s.reasoningTokens,
        s.totalTokens,
      ].join(','),
    );
  }

  const csvOut = path.join(ROOT, 'docs/review-engine-v2/03-experiment-results.csv');
  fs.writeFileSync(csvOut, rows.join('\n') + '\n', 'utf8');
  console.log('Exported CSV:', csvOut, `(${rows.length - 1} rows)`);
}

async function verifyCliEndToEnd() {
  const cliEntry = path.join(ROOT, 'packages/cli/dist/index.js');

  // 1. CLI --version & --help
  const ver = execFileSync('node', [cliEntry, '--version'], { encoding: 'utf8' }).trim();
  console.log('CLI version:', ver);

  // 2. CLI local commit offline terminal output (Chinese)
  const localOut = execFileSync('node', [cliEntry, '--commit', 'd9a9536', '--ci', '--lang', 'zh'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  console.log('CLI local offline output preview:\n', localOut.slice(0, 650));

  // 3. CLI real GitHub PR fetch + Markdown output
  const ghToken = getGitHubToken();
  const prMdOut = execFileSync(
    'node',
    [cliEntry, '--pr', 'honojs/hono#5681', '--markdown', '--lang', 'zh'],
    {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_TOKEN: ghToken },
    },
  );
  console.log('CLI live GitHub PR Markdown preview:\n', prMdOut.slice(0, 650));

  // 4. Real GitHub PR + Real step-5 LLM API review rendered via CLI terminalCourt + Markdown consistency check!
  const { baseUrl, model, apiKey } = loadLocalLlmEnv();
  const meteredFetch = createMeteredFetch({
    phase: 'phase-12-acceptance',
    experimentId: 'cli-live-github-pr-llm',
    sampleId: 'sindresorhus/ky@7d32b1e39c',
    role: 'cli_e2e',
  });

  const liveCase = await fetchGitHubCase('sindresorhus/ky@7d32b1e39c', { githubToken: ghToken });
  const liveScript = await runMultiAgentTrial(
    liveCase,
    'zh',
    {
      enabled: true,
      reviewMode: 'fast',
      reasoningEffort: 'medium',
      maxApiCalls: 4,
      maxConcurrency: 2,
      perRoleOverride: false,
      defaultModel: { provider: 'openai-compatible', baseUrl, apiKey, model },
    },
    { fetchImpl: meteredFetch },
  );

  const termOut = renderTerminalCourtroom(liveScript);
  const mdOut = formatPrCommentMarkdown(liveScript);
  console.log('\nCLI Live LLM Review (Fast Mode) Terminal Output:\n', redactSecrets(termOut));

  const savedQa = {
    cliVersion: ver,
    liveTarget: 'sindresorhus/ky@7d32b1e39c',
    verdict: liveScript.verdict.verdict,
    score: liveScript.verdict.integrityScore,
    grade: liveScript.verdict.grade,
    coverage: liveScript.coverage,
    telemetry: liveScript.telemetry,
    markdownConsistent: mdOut.includes(`${liveScript.verdict.integrityScore}/100`),
    terminalConsistent: termOut.includes(`${liveScript.verdict.integrityScore}/100`),
  };
  fs.writeFileSync(
    path.join(ROOT, 'docs/review-engine-v2/raw/cli-live-acceptance.json'),
    redactSecrets(savedQa),
    'utf8',
  );
  console.log('Budget after CLI live LLM QA:', getBudgetStatus());
}

async function main() {
  generateExperimentCsv();
  await verifyCliEndToEnd();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
