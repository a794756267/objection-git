const SEV_RANK = { minor: 1, major: 2, critical: 3 };

function normPath(p) {
  return String(p || '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^[ab]\//, '')
    .trim()
    .toLowerCase();
}

function fileMatchesGt(findingPath, gt) {
  const fp = normPath(findingPath);
  const candidates = [gt.filePath, ...(gt.altFilePaths || [])].map(normPath);
  return candidates.some((c) => fp === c || fp.endsWith(`/${c}`) || c.endsWith(`/${fp}`));
}

function scoreFindingAgainstGt(finding, gt) {
  if (!fileMatchesGt(finding.filePath, gt)) return 0;

  const blob = `${finding.title} ${finding.summary} ${finding.remediation}`.toLowerCase();
  const matchedKeywords = (gt.keywords || []).filter((kw) =>
    blob.includes(String(kw).toLowerCase()),
  );
  const lineDist = Math.abs((Number(finding.lineStart) || 1) - (Number(gt.lineHint) || 1));

  if (matchedKeywords.length >= 2) {
    return 100 + matchedKeywords.length * 10 - Math.min(40, lineDist * 0.2);
  }
  if (matchedKeywords.length === 1 && lineDist <= 45) {
    return 70 - lineDist * 0.5;
  }
  if (lineDist <= 12 && (gt.keywords || []).length <= 2) {
    return 55 - lineDist;
  }
  return 0;
}

/**
 * Evaluates a run's active findings against a sample's groundTruthIssues + optional manualAuditMap
 * (`key = "${sampleId}::${filePath}::${title}"` -> `{ classification: 'TP_EXTRA' | 'FP' | 'UNVERIFIED', note }`).
 */
export function evaluateSampleRun(sample, runResult, manualAuditMap = {}) {
  const gts = sample.groundTruthIssues || [];
  const findings = runResult.findings || [];

  const matchedGtIds = new Set();
  const matchedFindingIndices = new Set();
  const tpKnownDetails = [];

  // Greedy highest-score bipartite matching between findings and ground-truth defects
  const pairs = [];
  for (let fi = 0; fi < findings.length; fi++) {
    for (const gt of gts) {
      const sc = scoreFindingAgainstGt(findings[fi], gt);
      if (sc > 0) {
        pairs.push({ fi, gt, sc });
      }
    }
  }
  pairs.sort((a, b) => b.sc - a.sc);

  for (const pair of pairs) {
    if (matchedFindingIndices.has(pair.fi) || matchedGtIds.has(pair.gt.issueId)) continue;
    matchedFindingIndices.add(pair.fi);
    matchedGtIds.add(pair.gt.issueId);
    const f = findings[pair.fi];
    const lineDist = Math.abs((Number(f.lineStart) || 1) - (Number(pair.gt.lineHint) || 1));
    const sevDiff = Math.abs((SEV_RANK[f.severity] || 2) - (SEV_RANK[pair.gt.severity] || 2));
    tpKnownDetails.push({
      issueId: pair.gt.issueId,
      findingId: f.id,
      title: f.title,
      filePath: f.filePath,
      lineStart: f.lineStart,
      gtLineHint: pair.gt.lineHint,
      locationAccurate: lineDist <= 30,
      exactSeverity: f.severity === pair.gt.severity,
      closeSeverity: sevDiff <= 1,
    });
  }

  let tpExtra = 0;
  let fpCount = 0;
  let unverifiedCount = 0;
  const extraDetails = [];

  for (let fi = 0; fi < findings.length; fi++) {
    if (matchedFindingIndices.has(fi)) continue;
    const f = findings[fi];
    const auditKeyExact = `${sample.id}::${normPath(f.filePath)}::${f.title.trim().toLowerCase()}`;
    const auditEntry =
      manualAuditMap[auditKeyExact] ||
      Object.values(manualAuditMap).find(
        (entry) =>
          entry.sampleId === sample.id &&
          normPath(entry.filePath) === normPath(f.filePath) &&
          entry.keyword &&
          `${f.title} ${f.summary}`.toLowerCase().includes(entry.keyword.toLowerCase()),
      );

    let classification = 'FP';
    let note = 'Unmatched finding not corresponding to a verified defect in diff/source.';
    if (auditEntry) {
      classification = auditEntry.classification;
      note = auditEntry.note;
    }

    if (classification === 'TP_EXTRA') tpExtra += 1;
    else if (classification === 'UNVERIFIED') unverifiedCount += 1;
    else fpCount += 1;

    extraDetails.push({
      findingId: f.id,
      filePath: f.filePath,
      lineStart: f.lineStart,
      severity: f.severity,
      title: f.title,
      summary: f.summary?.slice(0, 220),
      classification,
      note,
    });
  }

  const tpKnown = tpKnownDetails.length;
  const fnKnown = gts.length - tpKnown;
  const missedGtIds = gts.filter((g) => !matchedGtIds.has(g.issueId)).map((g) => g.issueId);

  return {
    sampleId: sample.id,
    arch: runResult.arch,
    knownIssuesTotal: gts.length,
    tpKnown,
    tpExtra,
    tpTotal: tpKnown + tpExtra,
    fp: fpCount,
    fnKnown,
    unverified: unverifiedCount,
    missedGtIds,
    tpKnownDetails,
    extraDetails,
    locationAccurateHits: tpKnownDetails.filter((d) => d.locationAccurate).length,
    exactSeverityHits: tpKnownDetails.filter((d) => d.exactSeverity).length,
    closeSeverityHits: tpKnownDetails.filter((d) => d.closeSeverity).length,
    fileCoverageRatio: runResult.fileCoverageRatio,
    apiCallsCount: runResult.apiCallsCount,
    failedCallsCount: runResult.failedCallsCount,
    jsonFailCount: runResult.jsonFailCount,
    degraded: runResult.degraded,
    durationMs: runResult.durationMs,
    promptTokens: runResult.promptTokens,
    completionTokens: runResult.completionTokens,
    reasoningTokens: runResult.reasoningTokens,
    totalTokens: runResult.totalTokens,
    verdict: runResult.verdict,
    posterVerdictContradiction: Boolean(runResult.posterVerdictContradiction),
  };
}

export function aggregateEvaluations(archName, evalList) {
  const totalKnown = evalList.reduce((s, e) => s + e.knownIssuesTotal, 0);
  const tpKnown = evalList.reduce((s, e) => s + e.tpKnown, 0);
  const tpExtra = evalList.reduce((s, e) => s + e.tpExtra, 0);
  const tpTotal = tpKnown + tpExtra;
  const fp = evalList.reduce((s, e) => s + e.fp, 0);
  const fnKnown = evalList.reduce((s, e) => s + e.fnKnown, 0);
  const unverified = evalList.reduce((s, e) => s + e.unverified, 0);

  const precision = tpTotal + fp === 0 ? 1 : tpTotal / (tpTotal + fp);
  // Recall is computed strictly on Known Ground-Truth Defects: TP_known / (TP_known + FN_known)
  // (or standard TP_total / (TP_total + FN_known) — report BOTH transparently!)
  const knownDefectRecall = totalKnown === 0 ? 1 : tpKnown / totalKnown;
  const verifiedRecall = tpTotal + fnKnown === 0 ? 1 : tpTotal / (tpTotal + fnKnown);
  const f1Known =
    precision + knownDefectRecall === 0
      ? 0
      : (2 * precision * knownDefectRecall) / (precision + knownDefectRecall);
  const f1Verified =
    precision + verifiedRecall === 0
      ? 0
      : (2 * precision * verifiedRecall) / (precision + verifiedRecall);

  const locHits = evalList.reduce((s, e) => s + e.locationAccurateHits, 0);
  const exactSevHits = evalList.reduce((s, e) => s + e.exactSeverityHits, 0);
  const avgCoverage =
    evalList.reduce((s, e) => s + e.fileCoverageRatio, 0) / Math.max(1, evalList.length);

  const totalCalls = evalList.reduce((s, e) => s + e.apiCallsCount, 0);
  const failedCalls = evalList.reduce((s, e) => s + e.failedCallsCount, 0);
  const jsonFails = evalList.reduce((s, e) => s + e.jsonFailCount, 0);
  const degradedRuns = evalList.filter((e) => e.degraded).length;
  const posterContradictions = evalList.filter((e) => e.posterVerdictContradiction).length;

  return {
    arch: archName,
    samplesCount: evalList.length,
    avgFileCoverageRatio: Number(avgCoverage.toFixed(4)),
    knownIssuesTotal: totalKnown,
    tpKnown,
    tpExtra,
    tpTotal,
    fp,
    fnKnown,
    unverified,
    precision: Number(precision.toFixed(4)),
    knownDefectRecall: Number(knownDefectRecall.toFixed(4)),
    verifiedRecall: Number(verifiedRecall.toFixed(4)),
    f1: Number(f1Known.toFixed(4)),
    f1Verified: Number(f1Verified.toFixed(4)),
    locationAccuracy: tpKnown === 0 ? 0 : Number((locHits / tpKnown).toFixed(4)),
    severityExactAccuracy: tpKnown === 0 ? 0 : Number((exactSevHits / tpKnown).toFixed(4)),
    totalApiCalls: totalCalls,
    failedCalls,
    callSuccessRate: totalCalls === 0 ? 1 : Number(((totalCalls - failedCalls) / totalCalls).toFixed(4)),
    jsonFailRate: totalCalls === 0 ? 0 : Number((jsonFails / totalCalls).toFixed(4)),
    degradedRuns,
    posterContradictions,
    totalDurationMs: evalList.reduce((s, e) => s + e.durationMs, 0),
    avgDurationMs: Math.round(
      evalList.reduce((s, e) => s + e.durationMs, 0) / Math.max(1, evalList.length),
    ),
    promptTokens: evalList.reduce((s, e) => s + e.promptTokens, 0),
    completionTokens: evalList.reduce((s, e) => s + e.completionTokens, 0),
    reasoningTokens: evalList.reduce((s, e) => s + e.reasoningTokens, 0),
    totalTokens: evalList.reduce((s, e) => s + e.totalTokens, 0),
  };
}
