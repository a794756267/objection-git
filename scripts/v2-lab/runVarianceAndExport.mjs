import fs from 'node:fs';
import path from 'node:path';
import { getBudgetStatus, redactSecrets } from './apiMeter.mjs';
import { runArchD_V2MultiAgent } from './architectures.mjs';
import { loadBenchmarkDataset, loadSampleCaseInput } from './datasetLoader.mjs';
import { aggregateEvaluations, evaluateSampleRun } from './evaluator.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNS_DIR = path.join(ROOT, 'docs/review-engine-v2/raw/runs');
const AUDIT_MAP = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'docs/review-engine-v2/raw/manual-finding-audits.json'), 'utf8'),
);

async function main() {
  const ds = loadBenchmarkDataset();

  // 1. Re-score all Dev and Holdout runs under the complete, unified manual-finding-audits.json
  for (const split of ['dev', 'holdout']) {
    const splitSamples = ds.samples.filter((s) => s.split === split);
    const files = fs
      .readdirSync(RUNS_DIR)
      .filter((f) => f.startsWith(`${split}__`) && !f.includes('aborted'));

    console.log(`\n=== UNIFIED EVALUATION (${split.toUpperCase()}) ===`);
    for (const f of files.sort()) {
      const fullPath = path.join(RUNS_DIR, f);
      const data = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      if (!data.runs || Object.keys(data.runs).length < splitSamples.length) continue;
      const evals = splitSamples.map((s) => evaluateSampleRun(s, data.runs[s.id], AUDIT_MAP));
      const sum = aggregateEvaluations(data.tag, evals);
      data.evaluations = evals;
      data.summary = sum;
      fs.writeFileSync(fullPath, JSON.stringify(data, null, 2), 'utf8');
      console.log(
        `${sum.arch.padEnd(26)} | cov=${(sum.avgFileCoverageRatio * 100).toFixed(1)}% | TP_known=${sum.tpKnown}/${sum.knownIssuesTotal} | TP_extra=${sum.tpExtra} | FP=${sum.fp} | Prec=${(sum.precision * 100).toFixed(1)}% | Rec_known=${(sum.knownDefectRecall * 100).toFixed(1)}% | F1_known=${sum.f1.toFixed(3)} | F1_ver=${sum.f1Verified.toFixed(3)} | calls=${sum.totalApiCalls} | avg=${(sum.avgDurationMs / 1000).toFixed(1)}s | tok=${sum.totalTokens}`,
      );
    }
  }

  // 2. Run N=3 repeat variance evaluation on 2 representative Holdout samples (HOLD-04 defective, HOLD-06 clean)
  // Run 1 is already in holdout__D_v2_final.json; execute Run 2 & Run 3 independently.
  const holdoutFinal = JSON.parse(
    fs.readFileSync(path.join(RUNS_DIR, 'holdout__D_v2_final.json'), 'utf8'),
  );
  const varianceOutPath = path.join(ROOT, 'docs/review-engine-v2/raw/holdout-variance-runs.json');
  const varianceData = fs.existsSync(varianceOutPath)
    ? JSON.parse(fs.readFileSync(varianceOutPath, 'utf8'))
    : { samples: {} };

  for (const sampleId of ['HOLD-04', 'HOLD-06']) {
    const sample = ds.samples.find((s) => s.id === sampleId);
    if (!varianceData.samples[sampleId]) {
      const run1 = holdoutFinal.runs[sampleId];
      const eval1 = evaluateSampleRun(sample, run1, AUDIT_MAP);
      varianceData.samples[sampleId] = [{ runIndex: 1, result: run1, eval: eval1 }];
    }

    while (varianceData.samples[sampleId].length < 3) {
      const nextRunIdx = varianceData.samples[sampleId].length + 1;
      const budget = getBudgetStatus();
      if (budget.remaining < 6) {
        console.log('Stopping repeat variance runs to preserve live CLI/Web QA call reserve.');
        break;
      }
      console.log(
        `[VARIANCE RUN ${nextRunIdx}/3] ${sampleId} (${sample.repo}) | Budget: ${budget.used}/${budget.limit}`,
      );
      const inp = loadSampleCaseInput(sample);
      const res = await runArchD_V2MultiAgent(
        inp,
        sampleId,
        `D_v2_variance_r${nextRunIdx}`,
        { reviewMode: 'deep', reasoningEffort: 'high' },
        'phase-4.4-variance',
      );
      const cleanRes = JSON.parse(redactSecrets(res));
      const ev = evaluateSampleRun(sample, cleanRes, AUDIT_MAP);
      varianceData.samples[sampleId].push({ runIndex: nextRunIdx, result: cleanRes, eval: ev });
      fs.writeFileSync(varianceOutPath, JSON.stringify(varianceData, null, 2), 'utf8');
    }
  }

  console.log('\n=== REPEAT VARIANCE SUMMARY ===');
  for (const [sid, runs] of Object.entries(varianceData.samples)) {
    console.log(
      sid,
      runs.map((r) => ({
        run: r.runIndex,
        tpKnown: r.eval.tpKnown,
        fp: r.eval.fp,
        verdict: r.result.verdict,
        score: r.result.integrityScore,
        calls: r.result.apiCallsCount,
        sec: Number((r.result.durationMs / 1000).toFixed(1)),
        tokens: r.result.totalTokens,
      })),
    );
  }
  console.log('Final budget after Phase 4.4:', getBudgetStatus());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
