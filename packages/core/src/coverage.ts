import type {
  CaseInput,
  Locale,
  ParsedDiff,
  ReviewCoverage,
  SkippedFileRecord,
} from './types.js';

export interface BuildCoverageParams {
  input: CaseInput;
  parsed: ParsedDiff;
  staticAnalyzedFiles: string[];
  fullyReviewedByLlm: string[];
  partiallyReviewedByLlm: string[];
  extraSkippedFiles?: SkippedFileRecord[];
  isOfflineMode: boolean;
  degradedFromLlmError?: string;
  locale: Locale;
}

export function buildReviewCoverage(params: BuildCoverageParams): ReviewCoverage {
  const {
    input,
    parsed,
    staticAnalyzedFiles,
    fullyReviewedByLlm,
    partiallyReviewedByLlm,
    extraSkippedFiles = [],
    isOfflineMode,
    degradedFromLlmError,
    locale,
  } = params;

  const skippedMap = new Map<string, SkippedFileRecord>();
  for (const s of input.preSkippedFiles ?? []) {
    skippedMap.set(s.filePath, s);
  }
  for (const f of parsed.allFiles ?? []) {
    const p = f.newPath !== '/dev/null' ? f.newPath : f.oldPath;
    if (f.isIgnored && !skippedMap.has(p)) {
      skippedMap.set(p, {
        filePath: p,
        reasonCode: 'ignored_lock_or_build',
        detail: f.ignoreReason || 'Ignored lockfile or build artifact',
      });
    } else if (f.isBinary && !skippedMap.has(p)) {
      skippedMap.set(p, {
        filePath: p,
        reasonCode: 'binary_file',
        detail: 'Binary file (not textual source code)',
      });
    } else if (f.hunks.length === 0 && f.status === 'renamed' && !skippedMap.has(p)) {
      skippedMap.set(p, {
        filePath: p,
        reasonCode: 'pure_rename_no_changes',
        detail: `Pure file rename from ${f.oldPath} with 0 line modifications`,
      });
    }
  }
  for (const s of extraSkippedFiles) {
    skippedMap.set(s.filePath, s);
  }

  const allKnownTotal =
    input.totalFilesInPr ??
    Math.max(
      (parsed.allFiles ?? parsed.files).length + (input.preSkippedFiles?.length ?? 0),
      parsed.files.length,
    );
  const fetchedFilesCount = input.fetchedFiles?.length ?? allKnownTotal;

  // Reviewable files = total files minus legitimate non-source skips (lockfiles, binaries, pure 0-line renames)
  const nonReviewableReasons = new Set([
    'ignored_lock_or_build',
    'binary_file',
    'pure_rename_no_changes',
  ]);
  const nonReviewableCount = [...skippedMap.values()].filter((s) =>
    nonReviewableReasons.has(s.reasonCode),
  ).length;
  const reviewableFilesCount = Math.max(0, allKnownTotal - nonReviewableCount);

  const uniqueFull = Array.from(new Set(fullyReviewedByLlm));
  const uniquePartial = Array.from(
    new Set(partiallyReviewedByLlm.filter((f) => !uniqueFull.includes(f))),
  );
  const llmReviewedFilesCount = uniqueFull.length + uniquePartial.length;

  let completionStatus: ReviewCoverage['completionStatus'] = 'complete';
  if (degradedFromLlmError) {
    completionStatus = 'degraded_offline';
  } else if (isOfflineMode) {
    // Offline static analysis: complete only if all reviewable files were statically parsed without truncation
    completionStatus =
      !parsed.truncated && staticAnalyzedFiles.length >= reviewableFilesCount
        ? 'complete'
        : 'partial';
  } else {
    const hasUnexpectedSkips = [...skippedMap.values()].some(
      (s) => !nonReviewableReasons.has(s.reasonCode) && s.reasonCode !== 'missing_patch_recovered',
    );
    if (
      parsed.truncated ||
      hasUnexpectedSkips ||
      uniquePartial.length > 0 ||
      uniqueFull.length < reviewableFilesCount
    ) {
      completionStatus = 'partial';
    }
  }

  const effectiveCoveredCount = isOfflineMode
    ? staticAnalyzedFiles.length
    : uniqueFull.length + uniquePartial.length * 0.5;
  const fileCoverageRatio =
    reviewableFilesCount === 0
      ? 1
      : Math.max(0, Math.min(1, Number((effectiveCoveredCount / reviewableFilesCount).toFixed(4))));

  const pct = Math.round(fileCoverageRatio * 100);
  let completionNote: string;
  if (completionStatus === 'degraded_offline') {
    completionNote =
      locale === 'zh'
        ? `LLM 调用异常降级为本地静态分析（静态覆盖 ${staticAnalyzedFiles.length}/${reviewableFilesCount} 个可审文件）：${degradedFromLlmError}`
        : locale === 'ja'
          ? `LLM 呼び出しの失敗によりローカル静的解析へフォールバックしました（審査対象 ${staticAnalyzedFiles.length}/${reviewableFilesCount} ファイルを静的走査）：${degradedFromLlmError}`
          : `Degraded to offline static analysis due to LLM error (${staticAnalyzedFiles.length}/${reviewableFilesCount} reviewable files scanned): ${degradedFromLlmError}`;
  } else if (completionStatus === 'partial') {
    completionNote =
      locale === 'zh'
        ? `部分审查 (${pct}%)：共 ${allKnownTotal} 个变更文件（${reviewableFilesCount} 个可审源码文件），完整深度审查 ${uniqueFull.length} 个，部分审查 ${uniquePartial.length} 个，跳过 ${skippedMap.size} 个。`
        : locale === 'ja'
          ? `部分審査 (${pct}%)：変更ファイル ${allKnownTotal} 件（うち審査対象のソース ${reviewableFilesCount} 件）を、完全審査 ${uniqueFull.length} 件・部分審査 ${uniquePartial.length} 件・スキップ ${skippedMap.size} 件。`
          : `Partial Review (${pct}%): ${uniqueFull.length}/${reviewableFilesCount} reviewable files fully reviewed, ${uniquePartial.length} partial, ${skippedMap.size} skipped (out of ${allKnownTotal} total PR files).`;
  } else {
    completionNote =
      locale === 'zh'
        ? isOfflineMode
          ? `静态规则全量覆盖 (${staticAnalyzedFiles.length}/${reviewableFilesCount} 个可审文件，跳过 ${skippedMap.size} 个非源码/锁文件)。`
          : `100% 完整审查 (${uniqueFull.length}/${reviewableFilesCount} 个可审源码文件全部覆盖${skippedMap.size > 0 ? `，另跳过 ${skippedMap.size} 个锁文件/二进制/纯重命名` : ''})。`
        : locale === 'ja'
          ? isOfflineMode
            ? `静的ルールによる全量カバレッジ（審査対象 ${staticAnalyzedFiles.length}/${reviewableFilesCount} ファイル、非ソース/ロックファイル ${skippedMap.size} 件を除外）。`
            : `100% 完全審査（審査対象ソース ${uniqueFull.length}/${reviewableFilesCount} ファイルをすべてカバー${skippedMap.size > 0 ? `、ほかにロック/バイナリ/リネームのみ ${skippedMap.size} 件を除外` : ''}）。`
          : isOfflineMode
          ? `100% static coverage (${staticAnalyzedFiles.length}/${reviewableFilesCount} reviewable files; ${skippedMap.size} non-source skipped).`
          : `100% complete review (${uniqueFull.length}/${reviewableFilesCount} reviewable files fully analyzed${skippedMap.size > 0 ? `, ${skippedMap.size} lock/binary/rename skipped` : ''}).`;
  }

  return {
    totalFilesInPr: allKnownTotal,
    fetchedFilesCount,
    parsedFilesCount: parsed.files.length,
    staticAnalyzedFilesCount: staticAnalyzedFiles.length,
    llmReviewedFilesCount,
    fullyReviewedFiles: uniqueFull,
    partiallyReviewedFiles: uniquePartial,
    skippedFiles: [...skippedMap.values()],
    reviewableFilesCount,
    fileCoverageRatio,
    completionStatus,
    completionNote,
  };
}
