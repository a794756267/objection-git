import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { CACHE_DIR, REPO_ROOT } from './apiMeter.mjs';

function ghApiJson(endpoint) {
  const out = execFileSync('gh', ['api', endpoint], {
    encoding: 'utf8',
    maxBuffer: 40 * 1024 * 1024,
  });
  return JSON.parse(out);
}

function fetchCompareOrCommitFiles(repo, baseSha, headSha) {
  const dsCacheDir = path.join(CACHE_DIR, 'dataset');
  fs.mkdirSync(dsCacheDir, { recursive: true });
  const key = `${repo.replace('/', '__')}__${baseSha ? baseSha.slice(0, 10) + '..' : ''}${headSha.slice(0, 10)}.json`;
  const cachePath = path.join(dsCacheDir, key);
  if (fs.existsSync(cachePath)) {
    return JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  }

  let files = [];
  let resolvedBaseSha = baseSha;
  let resolvedHeadSha = headSha;
  let commitMessage = '';

  if (baseSha) {
    // Paginate compare files cleanly if needed, or fetch compare endpoint
    const cmp = ghApiJson(`repos/${repo}/compare/${baseSha}...${headSha}`);
    resolvedBaseSha = cmp.merge_base_commit?.sha || baseSha;
    resolvedHeadSha = headSha;
    files = cmp.files || [];
    const lastCommit = (cmp.commits || [])[cmp.commits.length - 1];
    commitMessage = lastCommit?.commit?.message?.split('\n')[0] || `compare ${baseSha.slice(0, 7)}...${headSha.slice(0, 7)}`;
  } else {
    const c = ghApiJson(`repos/${repo}/commits/${headSha}`);
    resolvedBaseSha = c.parents?.[0]?.sha || '';
    resolvedHeadSha = c.sha;
    files = c.files || [];
    commitMessage = c.commit?.message?.split('\n')[0] || headSha.slice(0, 7);
  }

  const snapshot = {
    repo,
    baseSha: resolvedBaseSha,
    headSha: resolvedHeadSha,
    commitMessage,
    totalFiles: files.length,
    totalAdditions: files.reduce((s, f) => s + (f.additions || 0), 0),
    totalDeletions: files.reduce((s, f) => s + (f.deletions || 0), 0),
    files: files.map((f) => ({
      filename: f.filename,
      previous_filename: f.previous_filename,
      status: f.status,
      additions: f.additions,
      deletions: f.deletions,
      changes: f.changes,
      patch: f.patch ?? null,
    })),
  };

  fs.writeFileSync(cachePath, JSON.stringify(snapshot, null, 2), 'utf8');
  return snapshot;
}

const RAW_SAMPLES = [
  // ==================== DEV SPLIT (8 samples) ====================
  {
    id: 'DEV-01',
    split: 'dev',
    repo: 'a794756267/objection-git',
    prNumber: 4,
    url: 'https://github.com/a794756267/objection-git/pull/4',
    baseSha: null,
    headSha: '30eaf9e8d4ad7c48761f210be8e9ff5b03f6cb28',
    title: 'feat(i18n): add Japanese (ja) courtroom localization (異議あり! mode)',
    difficulty: 'hard',
    categories: ['i18n', 'ui_overflow', 'regression', 'multi_file'],
    isCleanSample: false,
    groundTruthIssues: [
      {
        issueId: 'DEV-01-A',
        filePath: 'packages/web/src/components/VerdictPoster.tsx',
        lineHint: 246,
        severity: 'major',
        category: 'ui_overflow',
        summary: 'Japanese NOT GUILTY message uses single-line ctx.fillText without wrapText(), overflowing and clipping past the right canvas border.',
        evidenceSource: 'Browser visual reproduction + Maintainer review comment r4852979913',
        knownFix: 'Wrap the message via wrapText(ctx, text, W - 196, 2) and render lines vertically.',
        keywords: ['verdictposter', 'wraptext', 'filltext', 'overflow', 'clip', '越界', '裁切', '换行'],
      },
      {
        issueId: 'DEV-01-B',
        filePath: 'packages/web/src/components/AgentPipelineBar.tsx',
        lineHint: 65,
        severity: 'minor',
        category: 'i18n',
        summary: 'Simplified Chinese phrase "法医取证" leaked into Japanese (ja) pipeline stage label.',
        evidenceSource: 'Maintainer review comment r4852979935',
        knownFix: 'Replace "法医取证" with Japanese "証拠収集" or "法医検証".',
        keywords: ['agentpipelinebar', '法医取证', '证', 'simplified chinese', '简体'],
      },
      {
        issueId: 'DEV-01-C',
        filePath: 'packages/core/src/forensicRules.ts',
        lineHint: 725,
        severity: 'minor',
        category: 'i18n',
        summary: 'Mistranslated "Reviewer" as "レビュイー" (reviewee) instead of "レビュアー" (reviewer) in mega-diff rule title.',
        evidenceSource: 'Maintainer review comment r4852979942',
        knownFix: 'Change "レビュイー" to "レビュアー".',
        keywords: ['forensicrules', 'レビュイー', 'レビュアー', 'reviewee', 'reviewer'],
      },
      {
        issueId: 'DEV-01-D',
        filePath: 'packages/web/src/index.css',
        altFilePaths: ['packages/web/src/components/VerdictPoster.tsx'],
        lineHint: 5,
        severity: 'major',
        category: 'regression',
        summary: 'Font stack precedence error: Noto Sans JP placed ahead of Noto Sans SC globally in index.css while VerdictPoster hardcodes/prioritizes Noto Sans SC for ja canvas calls.',
        evidenceSource: 'Maintainer review comments r4852979950 & r4852979926',
        knownFix: 'Keep Noto Sans SC first for default/zh and scope Noto Sans JP to ja locale both in CSS (:lang(ja)) and VerdictPoster canvas fonts.',
        keywords: ['noto sans jp', 'noto sans sc', 'font', '字体', 'glyph', '字形'],
      },
    ],
  },
  {
    id: 'DEV-02',
    split: 'dev',
    repo: 'honojs/hono',
    prNumber: 5693,
    url: 'https://github.com/honojs/hono/pull/5693',
    baseSha: '9283c1559b',
    headSha: '118de312ef',
    title: 'feat(handler): add hono/handler and composeHandlers()',
    difficulty: 'hard',
    categories: ['concurrency', 'shared_state_race'],
    isCleanSample: false,
    groundTruthIssues: [
      {
        issueId: 'DEV-02-A',
        filePath: 'src/hono-base.ts',
        altFilePaths: ['src/helper/handler/index.ts'],
        lineHint: 218,
        severity: 'major',
        category: 'concurrency',
        summary: 'Mutating shared app/context errorHandler before awaiting an async sub-app handler and restoring it afterwards causes race conditions across concurrent requests.',
        evidenceSource: 'Maintainer inline review on commit 118de312ef in hono#5693',
        knownFix: 'Avoid mutating shared mutable errorHandler state across async boundaries; scope error handling per invocation/context.',
        keywords: ['errorhandler', 'concurrent', 'race', 'async', 'restore', 'shared', '并发', '竞态'],
      },
    ],
  },
  {
    id: 'DEV-03',
    split: 'dev',
    repo: 'fastify/fastify',
    prNumber: 7239,
    url: 'https://github.com/fastify/fastify/pull/7239',
    baseSha: 'a94dc370a0',
    headSha: '0a949c34e2',
    title: 'fix(hooks): tear down HTTP/2 stream on onTimeout to match HTTP/1',
    difficulty: 'hard',
    categories: ['exception_handling', 'protocol_stream'],
    isCleanSample: false,
    groundTruthIssues: [
      {
        issueId: 'DEV-03-A',
        filePath: 'lib/route.js',
        lineHint: 638,
        severity: 'critical',
        category: 'exception_handling',
        summary: 'Calling stream destroy() without an HTTP/2 error code closes the HTTP/2 stream with NO_ERROR, so a mid-body timeout delivers HTTP 200 with a truncated payload cleanly.',
        evidenceSource: 'Maintainer inline review on commit 0a949c34e2 in fastify#7239',
        knownFix: 'Close/reset the HTTP/2 stream with an explicit error/reset code (e.g. NGHTTP2_INTERNAL_ERROR / close with error) when headers were already sent or timeout fires mid-stream.',
        keywords: ['destroy', 'no_error', 'truncated', '200', 'http/2', 'stream', 'timeout', '截断'],
      },
    ],
  },
  {
    id: 'DEV-04',
    split: 'dev',
    repo: 'vitejs/vite',
    prNumber: 23555,
    url: 'https://github.com/vitejs/vite/pull/23555',
    baseSha: 'bf30f285e9',
    headSha: '2038fa22fa',
    title: 'fix(asset): rewrite references in SVG assets',
    difficulty: 'medium',
    categories: ['boundary_condition', 'logic_error'],
    isCleanSample: false,
    groundTruthIssues: [
      {
        issueId: 'DEV-04-A',
        filePath: 'packages/vite/src/node/plugins/asset.ts',
        lineHint: 488,
        severity: 'major',
        category: 'boundary_condition',
        summary: 'match[0].indexOf(url) searches the entire attribute string including the attribute name (href=/xlink:href=/src=), corrupting offsets when url matches part of the attribute prefix such as "ref".',
        evidenceSource: 'Maintainer review on 2038fa22fa + author fix commit 7c6ad91b in vite#23555',
        knownFix: 'Compute the URL offset from the opening/closing quote position instead of match[0].indexOf(url).',
        keywords: ['indexof', 'href', 'quote', 'offset', 'attribute', 'ref', '偏移', '引号'],
      },
    ],
  },
  {
    id: 'DEV-05',
    split: 'dev',
    repo: 'vitejs/vite',
    prNumber: 24355,
    url: 'https://github.com/vitejs/vite/pull/24355',
    baseSha: '2b68154375',
    headSha: '2bcacd4769',
    title: 'fix(logger): avoid crash when logging a primitive error',
    difficulty: 'hard',
    categories: ['cross_file_dependency', 'exception_handling'],
    isCleanSample: false,
    groundTruthIssues: [
      {
        issueId: 'DEV-05-A',
        filePath: 'packages/vite/src/node/cli.ts',
        altFilePaths: ['packages/vite/src/node/logger.ts'],
        lineHint: 186,
        severity: 'major',
        category: 'cross_file_dependency',
        summary: 'When a primitive non-object value (e.g. string) is thrown, cli.ts passes it to buildErrorMessage(e) (in logger.ts) or accesses Error properties without normalizing to an Error object, still crashing.',
        evidenceSource: 'Maintainer inline review on 2bcacd4769 in vite#24355',
        knownFix: 'Normalize non-object / primitive thrown values into an Error instance (e.g. e instanceof Error ? e : new Error(String(e))) before passing to buildErrorMessage / logger.',
        keywords: ['builderrormessage', 'primitive', 'object', 'instanceof error', 'string', '非对象', '原始类型'],
      },
    ],
  },
  {
    id: 'DEV-06',
    split: 'dev',
    repo: 'honojs/hono',
    prNumber: null,
    url: 'https://github.com/honojs/hono/commit/531e9c5a3ae058d10de33f643055bd4009a87178',
    baseSha: null,
    headSha: '531e9c5a3ae058d10de33f643055bd4009a87178',
    title: 'fix(utils/body): limit nesting depth and guard __proto__ in parseBody()',
    difficulty: 'hard',
    categories: ['security', 'prototype_pollution'],
    isCleanSample: false,
    groundTruthIssues: [
      {
        issueId: 'DEV-06-A',
        filePath: 'src/utils/body.ts',
        lineHint: 229,
        severity: 'critical',
        category: 'security',
        summary: 'Incomplete prototype pollution guard in dot-notation body parser: checks __proto__ (or Object.create(null) on root only) while leaving constructor.prototype / nested prototype traversal exploitable.',
        evidenceSource: 'Subsequent security fix PR honojs/hono#5681',
        knownFix: 'Also block constructor.prototype (/(?:^|\\.)(?:__proto__|constructor\\.prototype)\\./) or use null-prototype objects at every nested level.',
        keywords: ['constructor', 'prototype', 'pollution', '__proto__', '原型污染', '原型链'],
      },
    ],
  },
  {
    id: 'DEV-07',
    split: 'dev',
    repo: 'vitejs/vite',
    prNumber: 24322,
    url: 'https://github.com/vitejs/vite/pull/24322',
    baseSha: 'c126c33a8b',
    headSha: '3964314eb2',
    title: 'fix(preview): close the preview server when it fails to start',
    difficulty: 'medium',
    categories: ['clean_code'],
    isCleanSample: true,
    groundTruthIssues: [],
  },
  {
    id: 'DEV-08',
    split: 'dev',
    repo: 'honojs/hono',
    prNumber: 5681,
    url: 'https://github.com/honojs/hono/pull/5681',
    baseSha: 'd867b9deb6',
    headSha: 'c406e2c46e',
    title: 'fix(utils/body): skip keys with constructor.prototype in parseBody()',
    difficulty: 'easy',
    categories: ['clean_code'],
    isCleanSample: true,
    groundTruthIssues: [],
  },

  // ==================== HOLDOUT SPLIT (7 samples — SEALED UNTIL PHASE 4.4) ====================
  {
    id: 'HOLD-01',
    split: 'holdout',
    repo: 'colinhacks/zod',
    prNumber: 6588,
    url: 'https://github.com/colinhacks/zod/pull/6588',
    baseSha: '413cce9a8c',
    headSha: '2512699014',
    title: 'perf: reduce validation and schema allocation overhead',
    difficulty: 'hard',
    categories: ['logic_error', 'stale_state'],
    isCleanSample: false,
    groundTruthIssues: [
      {
        issueId: 'HOLD-01-A',
        filePath: 'packages/zod/src/v4/core/parse.ts',
        altFilePaths: ['packages/zod/src/v4/core/api.ts', 'packages/zod/src/v4/core/schemas.ts'],
        lineHint: 150,
        severity: 'major',
        category: 'logic_error',
        summary: 'Construction-time fast-path marker becomes stale when live public properties (def.when / def.coerce or mutated checks array) change after construction, skipping active validation options.',
        evidenceSource: 'Maintainer review on 2512699014 + fix commit aca427f39e in zod#6588',
        knownFix: 'Check live def.when and def.coerce properties at parse time (and clone caller checks array) instead of relying solely on a cached construction flag.',
        keywords: ['when', 'coerce', 'stale', 'live', 'checks', 'fast-path', 'shortcut', '缓存', '陈旧'],
      },
    ],
  },
  {
    id: 'HOLD-02',
    split: 'holdout',
    repo: 'colinhacks/zod',
    prNumber: 6789,
    url: 'https://github.com/colinhacks/zod/pull/6789',
    baseSha: 'd40c329910',
    headSha: '8f8301f321',
    title: 'fix(v4): make fromJSONSchema reject a key any allOf member rejects',
    difficulty: 'medium',
    categories: ['resource_leak', 'performance_quadratic'],
    isCleanSample: false,
    groundTruthIssues: [
      {
        issueId: 'HOLD-02-A',
        filePath: 'packages/zod/src/v4/core/json-schema-processors.ts',
        lineHint: 512,
        severity: 'major',
        category: 'resource_leak',
        summary: 'Linear array/list scan of visited intersections on export context causes O(N^2) quadratic behavior and retains schema references across sibling schemas instead of O(1) WeakSet lookup.',
        evidenceSource: 'Maintainer review on 8f8301f321 + fix commit 35fa2d21de in zod#6789',
        knownFix: 'Use a WeakSet on the export context to track visited intersections in O(1) without retaining strong references.',
        keywords: ['weakset', 'quadratic', 'o(n', 'scan', 'intersection', 'visited', '线性', '复杂度'],
      },
    ],
  },
  {
    id: 'HOLD-03',
    split: 'holdout',
    repo: 'axios/axios',
    prNumber: 11470,
    url: 'https://github.com/axios/axios/pull/11470',
    baseSha: '26fd9fd43a',
    headSha: '8826ee9260',
    title: 'fix(core): do not write url into the caller config in axios(url, config)',
    difficulty: 'hard',
    categories: ['logic_error', 'boundary_condition'],
    isCleanSample: false,
    groundTruthIssues: [
      {
        issueId: 'HOLD-03-A',
        filePath: 'lib/core/Axios.js',
        lineHint: 135,
        severity: 'major',
        category: 'logic_error',
        summary: 'Shallow spread / enumerable copy of caller config drops non-enumerable options or evaluates/rebinds config getters improperly and still risks url key merge collision.',
        evidenceSource: 'Review + subsequent fix commits c29339b60f, 539180b101, 616a548042 in axios#11470',
        knownFix: 'Preserve non-enumerable properties / descriptors or merge via mergeConfigWithUrl skipping the url key while invoking getters on the caller object.',
        keywords: ['enumerable', 'getter', 'url', 'mergeconfig', 'spread', 'descriptor', '枚举'],
      },
    ],
  },
  {
    id: 'HOLD-04',
    split: 'holdout',
    repo: 'sindresorhus/ky',
    prNumber: null,
    url: 'https://github.com/sindresorhus/ky/commit/7d32b1e39c',
    baseSha: null,
    headSha: '7d32b1e39c',
    title: 'Fix deepMerge concatenating retry array options instead of replacing them',
    difficulty: 'medium',
    categories: ['testing_defect'],
    isCleanSample: false,
    groundTruthIssues: [
      {
        issueId: 'HOLD-04-A',
        filePath: 'test/retry.ts',
        lineHint: 1705,
        severity: 'minor',
        category: 'testing_defect',
        summary: 'The added retry.afterStatusCodes regression test does not actually prove replacement semantics (it passes even under concatenation semantics because default status codes are not exercised).',
        evidenceSource: 'Maintainer inline review on commit 7d32b1e39c in sindresorhus/ky',
        knownFix: 'Assert that a status code present in the default afterStatusCodes (such as 413/429/503) is no longer retried/honored when overridden with a custom array.',
        keywords: ['afterstatuscodes', 'replace', 'concat', 'test', 'default', '替换', '测试'],
      },
    ],
  },
  {
    id: 'HOLD-05',
    split: 'holdout',
    repo: 'honojs/hono',
    prNumber: 5657,
    url: 'https://github.com/honojs/hono/pull/5657',
    baseSha: null,
    headSha: 'dfcb727ab4', // tested via actual PR 5657 head below
    usePrEndpoint: true,
    title: 'feat(jsx): introduce hono/jsx/signal',
    difficulty: 'hard',
    categories: ['concurrency', 'resource_leak', 'multi_file'],
    isCleanSample: false,
    groundTruthIssues: [
      {
        issueId: 'HOLD-05-A',
        filePath: 'src/jsx/signal.ts',
        altFilePaths: ['src/jsx/streaming.ts', 'src/jsx/base.ts'],
        lineHint: 1,
        severity: 'critical',
        category: 'concurrency',
        summary: 'Writing to a module/shared signal during SSR mutates shared signal value on the server across requests, leaking state between concurrent server renders.',
        evidenceSource: 'Subsequent bugfix PR honojs/hono#5703 (fix(jsx): ignore a value written to a shared signal on the server)',
        knownFix: 'Prevent or isolate writes to shared signals during server-side rendering so concurrent requests only read initial/request-scoped values.',
        keywords: ['signal', 'server', 'ssr', 'shared', 'concurrent', 'request', 'leak', '共享'],
      },
    ],
  },
  {
    id: 'HOLD-06',
    split: 'holdout',
    repo: 'honojs/hono',
    prNumber: 5703,
    url: 'https://github.com/honojs/hono/pull/5703',
    baseSha: 'dfcb727ab4',
    headSha: '53c17cd385',
    title: 'fix(jsx): ignore a value written to a shared signal on the server',
    difficulty: 'easy',
    categories: ['clean_code'],
    isCleanSample: true,
    groundTruthIssues: [],
  },
  {
    id: 'HOLD-07',
    split: 'holdout',
    repo: 'vitejs/vite',
    prNumber: 24335,
    url: 'https://github.com/vitejs/vite/pull/24335',
    baseSha: '9faa0e913e',
    headSha: '2b4484ed87',
    title: 'fix(deps): update all non-major dependencies (39-file large PR pagination & filter test)',
    difficulty: 'easy',
    categories: ['large_diff', 'clean_code'],
    isCleanSample: true,
    groundTruthIssues: [],
  },
];

async function main() {
  const enriched = [];

  for (const sample of RAW_SAMPLES) {
    let baseSha = sample.baseSha;
    let headSha = sample.headSha;
    if (sample.usePrEndpoint && sample.prNumber) {
      const pr = ghApiJson(`repos/${sample.repo}/pulls/${sample.prNumber}`);
      baseSha = pr.base.sha;
      headSha = pr.head.sha;
    }

    const snap = fetchCompareOrCommitFiles(sample.repo, baseSha, headSha);
    enriched.push({
      id: sample.id,
      split: sample.split,
      repo: sample.repo,
      prNumber: sample.prNumber,
      url: sample.url,
      baseSha: snap.baseSha,
      headSha: snap.headSha,
      title: sample.title,
      commitMessage: snap.commitMessage,
      difficulty: sample.difficulty,
      categories: sample.categories,
      isCleanSample: sample.isCleanSample,
      stats: {
        totalFiles: snap.totalFiles,
        totalAdditions: snap.totalAdditions,
        totalDeletions: snap.totalDeletions,
      },
      groundTruthIssues: sample.groundTruthIssues,
    });
    console.log(
      `[${sample.id}] (${sample.split}) ${sample.repo} files=${snap.totalFiles} +${snap.totalAdditions}/-${snap.totalDeletions} issues=${sample.groundTruthIssues.length}`,
    );
  }

  const dataset = {
    version: '2.0.0',
    createdAt: new Date().toISOString(),
    description:
      'Real-world public GitHub PR & commit code review benchmark covering 11 defect categories + clean negative controls, strictly split into dev (8) and sealed holdout (7). Maintainer comments are NEVER included in model inputs.',
    labelCompletenessNote:
      'Ground truth labels are derived from documented maintainer inline review catches and/or subsequent verified bugfix PRs. Because real-world PRs may contain additional latent defects not noted by maintainers, any extra model findings must be independently audited against source code rather than blindly scored as false positives, and Recall measures Known-Defect Recall rather than omniscient total-defect recall.',
    summary: {
      totalSamples: enriched.length,
      devSamples: enriched.filter((s) => s.split === 'dev').length,
      holdoutSamples: enriched.filter((s) => s.split === 'holdout').length,
      cleanSamples: enriched.filter((s) => s.isCleanSample).length,
      defectiveSamples: enriched.filter((s) => !s.isCleanSample).length,
      totalKnownDefects: enriched.reduce((s, x) => s + x.groundTruthIssues.length, 0),
    },
    samples: enriched,
  };

  const outFile = path.resolve(REPO_ROOT, 'docs/review-engine-v2/02-benchmark-dataset.json');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(dataset, null, 2), 'utf8');
  console.log('Saved benchmark dataset to:', outFile);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
