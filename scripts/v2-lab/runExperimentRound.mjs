import fs from 'node:fs';
import path from 'node:path';
import { getBudgetStatus, redactSecrets } from './apiMeter.mjs';
import {
  runArchA_LegacyStatic,
  runArchB_SingleLlm,
  runArchC_LegacyV1MultiAgent,
  runArchD_V2MultiAgent,
} from './architectures.mjs';
import { loadBenchmarkDataset, loadSampleCaseInput } from './datasetLoader.mjs';
import { aggregateEvaluations, evaluateSampleRun } from './evaluator.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNS_DIR = path.join(ROOT, 'docs/review-engine-v2/raw/runs');
const AUDIT_MAP_FILE = path.join(ROOT, 'docs/review-engine-v2/raw/manual-finding-audits.json');

function parseArgs() {
  const args = process.argv.slice(2);
  const out = {
    split: 'dev',
    arch: 'D',
    tag: 'D_v2_iter1',
    samples: null,
    sampleConcurrency: 2,
    reasoningEffort: 'medium',
  };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--split') out.split = args[++i];
    else if (args[i] === '--arch') out.arch = args[++i];
    else if (args[i] === '--tag') out.tag = args[++i];
    else if (args[i] === '--samples') out.samples = args[++i].split(',');
    else if (args[i] === '--mode') out.reviewMode = args[++i];
    else if (args[i] === '--reasoning') {
      const r = args[++i];
      out.reasoningEffort = r === 'none' ? undefined : r;
    }
    else if (args[i] === '--sample-concurrency') out.sampleConcurrency = Number(args[++i]) || 2;
  }
  return out;
}

function loadAuditMap() {
  if (!fs.existsSync(AUDIT_MAP_FILE)) return {};
  return JSON.parse(fs.readFileSync(AUDIT_MAP_FILE, 'utf8'));
}

async function main() {
  fs.mkdirSync(RUNS_DIR, { recursive: true });
  const opts = parseArgs();
  const ds = loadBenchmarkDataset();
  let targetSamples = ds.samples.filter((s) => s.split === opts.split);
  if (opts.samples) {
    targetSamples = targetSamples.filter((s) => opts.samples.includes(s.id));
  }

  const outFile = path.join(RUNS_DIR, `${opts.split}__${opts.tag}.json`);
  const existing = fs.existsSync(outFile)
    ? JSON.parse(fs.readFileSync(outFile, 'utf8'))
    : { split: opts.split, tag: opts.tag, arch: opts.arch, runs: {} };

  const phaseTag = opts.split === 'holdout' ? 'phase-4.4-holdout' : `phase-4-${opts.tag}`;

  // Reuse Phase 0 baseline run for Arch C on DEV-01 if available
  const baselinePr4Path = path.join(ROOT, 'docs/review-engine-v2/raw/baseline-pr4-v1.json');
  if (
    opts.arch === 'C' &&
    opts.split === 'dev' &&
    !existing.runs['DEV-01'] &&
    fs.existsSync(baselinePr4Path)
  ) {
    const b = JSON.parse(fs.readFileSync(baselinePr4Path, 'utf8'));
    existing.runs['DEV-01'] = {
      arch: 'C_legacy_v1_multi_agent',
      durationMs: b.execution?.totalDurationMs ?? 151034,
      fileCoverageRatio: Number((3 / 21).toFixed(4)),
      filesReviewed: 3,
      reviewableFiles: 21,
      verdict: b.trialOutput?.verdict?.verdict ?? 'PROBATION',
      posterVerdictContradiction: true,
      integrityScore: b.trialOutput?.verdict?.integrityScore ?? 72,
      apiCallsCount: 3,
      failedCallsCount: 0,
      jsonFailCount: 0,
      degraded: false,
      promptTokens: b.execution?.totalPromptTokens ?? 5972,
      completionTokens: b.execution?.totalCompletionTokens ?? 20027,
      reasoningTokens: b.execution?.totalReasoningTokens ?? 17772,
      totalTokens: b.execution?.totalTokens ?? 25999,
      findings: (b.trialOutput?.verdict?.charges ?? []).map((ch, idx) => {
        const [fp, ln] = String(ch.fileRef || '').split(':');
        return {
          id: `V1-${idx + 1}`,
          filePath: fp || 'unknown',
          lineStart: Number(ln) || 1,
          severity: ch.severity || 'minor',
          category: ch.category || 'reliability',
          title: ch.title,
          summary: ch.title,
          remediation: b.trialOutput?.verdict?.remediationOrder?.[idx] || '',
          verificationStatus: 'confirmed',
        };
      }),
    };
  }

  const pendingSamples = targetSamples.filter((s) => {
    if (existing.runs[s.id]) {
      console.log(`[SKIP CACHED] ${opts.tag} :: ${s.id}`);
      return false;
    }
    return true;
  });

  let cursor = 0;
  const workerCount = Math.max(1, Math.min(opts.sampleConcurrency, pendingSamples.length || 1));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const idx = cursor++;
        if (idx >= pendingSamples.length) break;
        const sample = pendingSamples[idx];
        const budget = getBudgetStatus();
        console.log(
          `[RUN] ${opts.tag} :: ${sample.id} (${sample.repo}) | Budget used: ${budget.used}/${budget.limit}`,
        );

        const caseInput = loadSampleCaseInput(sample);
        let result;
        if (opts.arch === 'A') {
          result = await runArchA_LegacyStatic(caseInput, 'en');
        } else if (opts.arch === 'B') {
          result = await runArchB_SingleLlm(caseInput, sample.id, phaseTag);
        } else if (opts.arch === 'C') {
          result = await runArchC_LegacyV1MultiAgent(caseInput, sample.id, phaseTag);
        } else {
          result = await runArchD_V2MultiAgent(
            caseInput,
            sample.id,
            opts.tag,
            {
              reviewMode: opts.reviewMode || 'deep',
              reasoningEffort: opts.reasoningEffort,
            },
            phaseTag,
          );
        }

        existing.runs[sample.id] = JSON.parse(redactSecrets(result));
        fs.writeFileSync(outFile, JSON.stringify(existing, null, 2), 'utf8');
        console.log(
          `  -> [${sample.id}] done in ${(result.durationMs / 1000).toFixed(1)}s | calls=${result.apiCallsCount} | tokens=${result.totalTokens} | findings=${result.findings.length} | cov=${Math.round(result.fileCoverageRatio * 100)}%`,
        );
      }
    }),
  );

  // Evaluate across all samples in targetSamples
  const auditMap = loadAuditMap();
  const evals = targetSamples.map((s) => evaluateSampleRun(s, existing.runs[s.id], auditMap));
  const summary = aggregateEvaluations(opts.tag, evals);
  existing.evaluations = evals;
  existing.summary = summary;
  fs.writeFileSync(outFile, JSON.stringify(existing, null, 2), 'utf8');

  console.log(`\n=== SUMMARY: ${opts.split} :: ${opts.tag} ===`);
  console.log(JSON.stringify(summary, null, 2));
  console.log('Budget status:', getBudgetStatus());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
