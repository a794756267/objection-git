import type {
  EvidenceItem,
  EvidenceSeverity,
  FindingVerificationStatus,
  HumanFindingOverride,
  Locale,
  ParsedDiff,
  ReviewCoverage,
  TrialScript,
  VerdictCharge,
  VerdictGrade,
  VerdictSummary,
  VerdictType,
} from './types.js';

const TEST_OR_FIXTURE_FILE_RE =
  /(?:^|\/)(?:__tests__|__mocks__|fixtures?|test|tests)\/|\.(?:test|spec)\.[cm]?[jt]sx?$/i;

const CATALOG_OR_I18N_FILE_RE =
  /(?:forensicRules|presetCases|translations|locales?|i18n)\.[cm]?[jt]sx?$/i;

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^[ab]\//, '').trim();
}

function tokenizeText(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .split(/[^a-z0-9_\u4e00-\u9fff\u3040-\u30ff]+/)
    .filter((t) => t.length >= 2);
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const tok of a) {
    if (b.has(tok)) inter += 1;
  }
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

function extractAddedLineAt(parsed: ParsedDiff, filePath: string, lineNum: number): string | null {
  const norm = normalizePath(filePath);
  const file = parsed.files.find((f) => normalizePath(f.newPath) === norm || normalizePath(f.oldPath) === norm);
  if (!file) return null;
  for (const hunk of file.hunks) {
    for (const l of hunk.lines) {
      if ((l.newLineNumber === lineNum || l.oldLineNumber === lineNum) && l.type !== 'context') {
        return l.content;
      }
    }
  }
  return null;
}

function looksLikeCommentOrQuotedCatalogLine(codeLine: string): boolean {
  const trimmed = codeLine.trim();
  if (
    trimmed.startsWith('//') ||
    trimmed.startsWith('*') ||
    trimmed.startsWith('/*') ||
    trimmed.startsWith('#')
  ) {
    return true;
  }
  // Dictionary/catalog property holding a localized string literal, e.g. `ja: '...eval()...'`
  if (/^[A-Za-z0-9_-]+\s*:\s*['"`].*['"`]\s*,?$/.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Filters raw regex static hits to suppress obvious false positives (e.g. test fixtures,
 * rule/translation string catalogs, pure comments) while keeping them in the audit trail
 * with `verificationStatus: 'rejected'`.
 */
export function filterStaticForensicHints(
  rawStaticItems: EvidenceItem[],
  parsed: ParsedDiff,
  options?: { promoteRemainingToConfirmed?: boolean },
): EvidenceItem[] {
  const promote = options?.promoteRemainingToConfirmed ?? false;

  return rawStaticItems.map((item) => {
    const filePath = normalizePath(item.filePath);
    const isTestFile = TEST_OR_FIXTURE_FILE_RE.test(filePath);
    const isCatalogFile = CATALOG_OR_I18N_FILE_RE.test(filePath);
    const matchedLine = extractAddedLineAt(parsed, filePath, item.lineStart);

    let rejectReason: string | null = null;

    if (matchedLine && looksLikeCommentOrQuotedCatalogLine(matchedLine)) {
      if (item.ruleId !== 'hardcoded-secret') {
        rejectReason = 'Matched text inside a comment or localized string literal rather than executable code.';
      } else if (isTestFile || isCatalogFile) {
        rejectReason = 'Matched synthetic credential pattern inside test/catalog string literal.';
      }
    }

    if (!rejectReason && matchedLine && item.ruleId === 'ts-suppression') {
      const trimmed = matchedLine.trim();
      if (
        !/^\/\/\s*@ts-(?:ignore|expect-error|nocheck)/.test(trimmed) &&
        /['"`].*@ts-(?:ignore|expect-error).*['"`]/.test(trimmed)
      ) {
        rejectReason =
          'Matched @ts-ignore text inside a quoted UI string literal rather than a compiler directive comment.';
      }
    }

    if (!rejectReason && isTestFile && item.ruleId !== 'mass-test-deletion') {
      rejectReason = `Static pattern "${item.ruleId}" matched inside test/fixture file (${filePath}).`;
    }

    if (!rejectReason && isCatalogFile && item.ruleId !== 'giant-diff-dump') {
      rejectReason = `Static pattern "${item.ruleId}" matched inside rule/i18n catalog (${filePath}).`;
    }

    if (rejectReason) {
      return {
        ...item,
        filePath,
        sourceStage: 'static',
        verificationStatus: 'rejected',
        confidence: 0.1,
        defenseVerdictReason: rejectReason,
      };
    }

    return {
      ...item,
      filePath,
      sourceStage: 'static',
      verificationStatus: promote ? 'confirmed' : 'static_hint',
      confidence: promote ? 0.65 : 0.45,
      attribution: 'introduced_by_pr',
    };
  });
}

const STATUS_PRIORITY: Record<FindingVerificationStatus, number> = {
  confirmed: 5,
  llm_candidate: 4,
  uncertain: 3,
  static_hint: 2,
  rejected: 1,
};

const SEVERITY_WEIGHT: Record<EvidenceSeverity, number> = {
  critical: 3,
  major: 2,
  minor: 1,
};

/**
 * Deduplicates overlapping findings across static hints and multi-chunk LLM prosecutor runs
 * so the same defect never causes duplicate charges or double score deductions.
 */
export function deduplicateFindings(findings: EvidenceItem[]): EvidenceItem[] {
  const mergedList: EvidenceItem[] = [];

  for (const incoming of findings) {
    const normPath = normalizePath(incoming.filePath);
    const item: EvidenceItem = {
      ...incoming,
      filePath: normPath,
      verificationStatus: incoming.verificationStatus ?? 'confirmed',
    };
    const itemTokens = tokenizeText(`${item.title} ${item.summary} ${item.rootCause ?? ''}`);

    let duplicateIdx = -1;
    for (let i = 0; i < mergedList.length; i++) {
      const existing = mergedList[i];
      if (existing.filePath !== normPath) continue;

      const lineDist = Math.abs(existing.lineStart - item.lineStart);
      const sameRule = Boolean(existing.ruleId && item.ruleId && existing.ruleId === item.ruleId);
      const existingTokens = tokenizeText(`${existing.title} ${existing.summary} ${existing.rootCause ?? ''}`);
      const sim = jaccardSimilarity(itemTokens, existingTokens);

      const isSameLocationBug =
        (sameRule && lineDist <= 8) ||
        (lineDist <= 5 && (existing.category === item.category || sim >= 0.28)) ||
        (lineDist <= 25 && sim >= 0.52);

      if (isSameLocationBug) {
        duplicateIdx = i;
        break;
      }
    }

    if (duplicateIdx === -1) {
      mergedList.push(item);
      continue;
    }

    const prev = mergedList[duplicateIdx];
    const prevStatus = prev.verificationStatus ?? 'confirmed';
    const nextStatus = item.verificationStatus ?? 'confirmed';

    // Prefer non-static verified judgment over raw static hint; if an LLM explicitly rejected a static hint, honor rejection
    let winningStatus: FindingVerificationStatus;
    if (
      (prev.sourceStage === 'static' && nextStatus === 'rejected') ||
      (item.sourceStage === 'static' && prevStatus === 'rejected')
    ) {
      winningStatus = 'rejected';
    } else {
      winningStatus =
        STATUS_PRIORITY[nextStatus] >= STATUS_PRIORITY[prevStatus] ? nextStatus : prevStatus;
    }

    const preferIncoming =
      (item.sourceStage !== 'static' && prev.sourceStage === 'static') ||
      STATUS_PRIORITY[nextStatus] > STATUS_PRIORITY[prevStatus] ||
      ((item.confidence ?? 0.5) > (prev.confidence ?? 0.5) && nextStatus === prevStatus);

    const primary = preferIncoming ? item : prev;
    const secondary = preferIncoming ? prev : item;

    mergedList[duplicateIdx] = {
      ...secondary,
      ...primary,
      verificationStatus: winningStatus,
      severity:
        primary.sourceStage !== 'static'
          ? primary.severity
          : SEVERITY_WEIGHT[primary.severity] >= SEVERITY_WEIGHT[secondary.severity]
            ? primary.severity
            : secondary.severity,
      confidence: Math.max(prev.confidence ?? 0.5, item.confidence ?? 0.5),
      snippet:
        primary.snippet && primary.snippet.length >= 16 ? primary.snippet : secondary.snippet,
      sourceStage: prev.sourceStage !== item.sourceStage ? 'merged' : primary.sourceStage,
      contextFetched: Array.from(
        new Set([...(prev.contextFetched ?? []), ...(item.contextFetched ?? [])]),
      ),
    };
  }

  // Deterministic sort: status priority desc -> severity desc -> filePath asc -> lineStart asc
  mergedList.sort((a, b) => {
    const stA = STATUS_PRIORITY[a.verificationStatus ?? 'confirmed'];
    const stB = STATUS_PRIORITY[b.verificationStatus ?? 'confirmed'];
    if (stB !== stA) return stB - stA;
    const sevDiff = SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity];
    if (sevDiff !== 0) return sevDiff;
    const fileCmp = a.filePath.localeCompare(b.filePath);
    if (fileCmp !== 0) return fileCmp;
    return a.lineStart - b.lineStart;
  });

  return mergedList.map((f, idx) => ({
    ...f,
    id: `EX-${String(idx + 1).padStart(2, '0')}`,
  }));
}

export interface CanonicalVerdictParams {
  allFindings: EvidenceItem[];
  coverage?: ReviewCoverage;
  humanOverrides?: Record<string, HumanFindingOverride>;
  caseNumber: string;
  locale: Locale;
  quotes?: {
    prosecutorQuote?: string;
    defenseQuote?: string;
    judgeClosing?: string;
    remediationOrder?: string[];
  };
}

export interface CanonicalVerdictResult {
  verdictSummary: VerdictSummary;
  activeEvidence: EvidenceItem[];
  evaluatedFindings: EvidenceItem[];
}

/**
 * Single deterministic source of truth for Integrity Score, Grade, Verdict, and Active Evidence.
 * Eliminates discrepancies between Judge LLM, Courtroom UI, Poster Canvas, CLI, and Markdown reports.
 */
export function computeCanonicalVerdict(params: CanonicalVerdictParams): CanonicalVerdictResult {
  const { allFindings, coverage, humanOverrides, caseNumber, locale, quotes } = params;

  const evaluatedFindings: EvidenceItem[] = allFindings.map((finding) => {
    const ov = humanOverrides?.[finding.id];
    if (!ov) {
      return {
        ...finding,
        verificationStatus: finding.verificationStatus ?? 'confirmed',
      };
    }

    const nextStatus: FindingVerificationStatus =
      ov.action === 'accept'
        ? 'confirmed'
        : ov.action === 'reject'
          ? 'rejected'
          : 'uncertain';

    return {
      ...finding,
      verificationStatus: nextStatus,
      severity: ov.overrideSeverity ?? finding.severity,
    };
  });

  const confirmed = evaluatedFindings.filter((f) => f.verificationStatus === 'confirmed');
  const uncertain = evaluatedFindings.filter((f) => f.verificationStatus === 'uncertain');
  const rejected = evaluatedFindings.filter((f) => f.verificationStatus === 'rejected');

  // Score calculation: only confirmed findings deduct full severity penalties.
  // Uncertain items carry a small capped caution deduction (-3 each, max -9) and never force GUILTY.
  let deduction = 0;
  for (const item of confirmed) {
    if (item.severity === 'critical') deduction += 26;
    else if (item.severity === 'major') deduction += 14;
    else deduction += 6;
  }
  deduction += Math.min(9, uncertain.length * 3);

  const integrityScore = Math.max(0, Math.min(100, 100 - deduction));

  let grade: VerdictGrade;
  if (integrityScore >= 92) grade = 'S';
  else if (integrityScore >= 80) grade = 'A';
  else if (integrityScore >= 66) grade = 'B';
  else if (integrityScore >= 50) grade = 'C';
  else if (integrityScore >= 30) grade = 'D';
  else grade = 'F';

  const hasConfirmedCritical = confirmed.some((f) => f.severity === 'critical');
  const isIncompleteReview = Boolean(coverage && coverage.completionStatus !== 'complete');

  let verdict: VerdictType;
  if (hasConfirmedCritical || integrityScore < 52) {
    verdict = 'GUILTY';
  } else if (integrityScore >= 80) {
    // Safety invariant: never award full NOT_GUILTY certification when review coverage is incomplete!
    verdict = isIncompleteReview ? 'PROBATION' : 'NOT_GUILTY';
  } else {
    verdict = 'PROBATION';
  }

  // Active evidence displayed in Evidence Drawer & Poster includes all confirmed findings
  // (guaranteed to include any critical finding that caused GUILTY!) plus uncertain items marked clearly.
  const activeEvidence = [...confirmed, ...uncertain];

  const charges: VerdictCharge[] = confirmed.map((f) => ({
    findingId: f.id,
    title: f.title,
    severity: f.severity,
    fileRef: `${f.filePath}:${f.lineStart}`,
    category: f.category,
    verificationStatus: 'confirmed',
    confidence: f.confidence,
  }));

  const defaultRemediation =
    confirmed.length > 0
      ? Array.from(
          new Set(
            confirmed
              .slice(0, 8)
              .map((e) => `[${e.severity.toUpperCase()} · ${e.filePath}:${e.lineStart}] ${e.remediation}`),
          ),
        )
      : isIncompleteReview
        ? [
            locale === 'zh'
              ? `本次审查覆盖未达 100%（${coverage?.completionNote ?? '部分文件未审'}），建议开启深度模式或补充上下文完成复核。`
              : locale === 'ja'
                ? `今回の審査カバレッジは 100% に達していません（${coverage?.completionNote ?? '一部ファイル未審査'}）。深度モードで再審査するか、文脈を補って再確認してください。`
                : `Review coverage was incomplete (${coverage?.completionNote ?? 'partial coverage'}); re-run in Deep mode before merging.`,
          ]
        : [
            locale === 'zh'
              ? '未发现确凿代码缺陷，无需额外整改，准予合并。'
              : locale === 'ja'
                ? '確定したコード欠陥は見つかりませんでした。追加の改善は不要です——マージを許可します。'
                : 'No confirmed defects found—no remediation required.',
          ];

  const defaultClosing =
    locale === 'zh'
      ? verdict === 'GUILTY'
        ? `证据确凿！本庭确认 ${confirmed.length} 项成立指控（清白值 ${integrityScore}/100 · ${grade} 级），宣判【有罪】，驳回合并请求！`
        : verdict === 'PROBATION'
          ? isIncompleteReview
            ? `由于审查未完全覆盖全部可审文件（${coverage?.completionNote}），本庭依法不予签发完整无罪认证，暂判【缓刑复核】（${integrityScore}/100 · ${grade} 级）。`
            : `本庭确认 ${confirmed.length} 项非致命问题（清白值 ${integrityScore}/100 · ${grade} 级），宣判【缓刑合并】，请按优先级修复。`
          : `经全面取证与质证，未发现成立的重大缺陷（清白值 ${integrityScore}/100 · ${grade} 级），本庭宣判【无罪】！`
      : locale === 'ja'
        ? verdict === 'GUILTY'
          ? `証拠は揃いました。確定した告発 ${confirmed.length} 件（潔白スコア ${integrityScore}/100 · ランク ${grade}）を認定し、被告コードを【有罪】と判決します。マージ申請は却下！閉廷！`
          : verdict === 'PROBATION'
            ? isIncompleteReview
              ? `審査対象ファイルをすべて審査しきれていないため（${coverage?.completionNote}）、完全無罪の認定は行いません。本裁判所は【執行猶予付き再審査】（${integrityScore}/100 · ランク ${grade}）とします。閉廷！`
              : `致命的ではない問題 ${confirmed.length} 件（潔白スコア ${integrityScore}/100 · ランク ${grade}）を認定し、【執行猶予付きマージ】を言い渡します。優先度順に修正してください。閉廷！`
            : `全量の取証と反対尋問を経て、成立する重大欠陥は確認されませんでした（潔白スコア ${integrityScore}/100 · ランク ${grade}）。本裁判所は【無罪】を言い渡します！閉廷！`
        : verdict === 'GUILTY'
        ? `Based on ${confirmed.length} confirmed finding(s) (Integrity ${integrityScore}/100 · Grade ${grade}), this court finds the diff GUILTY. Merge blocked!`
        : verdict === 'PROBATION'
          ? isIncompleteReview
            ? `Because review coverage is incomplete (${coverage?.completionNote}), full acquittal is withheld. Sentenced to PROBATION (${integrityScore}/100 · Grade ${grade}).`
            : `With ${confirmed.length} non-critical finding(s) (Integrity ${integrityScore}/100 · Grade ${grade}), sentenced to PROBATION.`
          : `Following complete review and cross-examination, this court finds the diff NOT GUILTY (${integrityScore}/100 · Grade ${grade})!`;

  const verdictSummary: VerdictSummary = {
    verdict,
    integrityScore,
    grade,
    caseNumber,
    isIncompleteReview: isIncompleteReview || undefined,
    incompleteReason: isIncompleteReview ? coverage?.completionNote : undefined,
    charges,
    rejectedFindingsCount: rejected.length,
    uncertainFindingsCount: uncertain.length,
    prosecutorQuote:
      quotes?.prosecutorQuote ||
      confirmed[0]?.prosecutorArgument ||
      (locale === 'zh'
        ? '每一行变更都已置于显微镜之下，唯有真实证据能够说话。'
        : locale === 'ja'
          ? '変更されたすべての hunk は顕微鏡の下に置かれました。この法廷で語れるのは、具体的な証拠だけです。'
          : 'Every changed hunk was placed under the microscope—only concrete evidence speaks in this court.'),
    defenseQuote:
      quotes?.defenseQuote ||
      confirmed[0]?.defenseExcuse ||
      (locale === 'zh'
        ? '所有缺乏代码上下文支撑的臆测指控均已被辩方驳回！'
        : locale === 'ja'
          ? 'コード上の裏付けを欠く憶測の告発は、すべて弁護側が記録から抹消しました！'
          : 'Every unsubstantiated accusation lacking code proof was struck from the record!'),
    judgeClosing: quotes?.judgeClosing || defaultClosing,
    remediationOrder:
      quotes?.remediationOrder && quotes.remediationOrder.length > 0 && confirmed.length > 0
        ? quotes.remediationOrder
        : defaultRemediation,
  };

  return {
    verdictSummary,
    activeEvidence,
    evaluatedFindings,
  };
}

/**
 * Idempotently applies user Human-in-the-Loop overrides to a TrialScript,
 * preserving `aiOriginalVerdict` and recomputing `verdict` + `evidence` deterministically.
 */
export function applyHumanOverridesToScript(
  script: TrialScript,
  humanOverrides: Record<string, HumanFindingOverride>,
): TrialScript {
  const aiOriginalVerdict = script.aiOriginalVerdict ?? structuredClone(script.verdict);
  const baseFindings =
    script.allFindings && script.allFindings.length > 0 ? script.allFindings : script.evidence;

  const hasOverrides = Object.keys(humanOverrides).length > 0;
  const { verdictSummary, activeEvidence, evaluatedFindings } = computeCanonicalVerdict({
    allFindings: baseFindings,
    coverage: script.coverage,
    humanOverrides,
    caseNumber: aiOriginalVerdict.caseNumber,
    locale: script.locale,
    quotes: {
      prosecutorQuote: aiOriginalVerdict.prosecutorQuote,
      defenseQuote: aiOriginalVerdict.defenseQuote,
      judgeClosing: hasOverrides ? undefined : aiOriginalVerdict.judgeClosing,
      remediationOrder: hasOverrides ? undefined : aiOriginalVerdict.remediationOrder,
    },
  });

  return {
    ...script,
    aiOriginalVerdict,
    evidence: activeEvidence,
    allFindings: evaluatedFindings,
    verdict: verdictSummary,
  };
}
