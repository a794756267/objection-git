import { formatParsedFileForPrompt } from './diffParser.js';
import type {
  ParsedDiff,
  ParsedDiffFile,
  ParsedDiffHunk,
  ReviewMode,
  SkippedFileRecord,
} from './types.js';

export interface PlannedFileEntry {
  file: ParsedDiffFile;
  filePath: string;
  partIndex?: number;
  partsTotal?: number;
  riskScore: number;
  groupKey: string;
  formattedDiff: string;
  partiallyTruncated: boolean;
}

export interface ReviewChunk {
  chunkId: string;
  groupLabel: string;
  entries: PlannedFileEntry[];
  totalChars: number;
}

export interface ReviewPlan {
  chunks: ReviewChunk[];
  fullyPlannedFiles: string[];
  partiallyPlannedFiles: string[];
  budgetSkippedFiles: SkippedFileRecord[];
  prFileIndexSummary: string;
}

const HIGH_RISK_KEYWORDS_RE =
  /(?:auth|security|crypto|token|secret|permission|stream|http|proxy|fetch|parser|engine|verdict|poster|i18n|translate|locale|logger|error|handler|context|router|middleware|sql|db)/i;

export function getEffectiveFilePath(file: ParsedDiffFile): string {
  return (file.newPath !== '/dev/null' ? file.newPath : file.oldPath)
    .replace(/\\/g, '/')
    .replace(/^\.\//, '');
}

/**
 * Deterministic risk scoring by Forensic Clerk so high-impact production code
 * is always prioritized ahead of docs and unit test fixtures.
 */
export function scoreFileRisk(file: ParsedDiffFile): number {
  const path = getEffectiveFilePath(file);
  const changeSize = file.additions + file.deletions;
  let score = 50;

  const isTest = /(?:^|\/)(?:__tests__|test|tests|fixtures?)\/|\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(path);
  const isDoc = /\.(?:md|mdx|txt)$/i.test(path) || /(?:^|\/)docs\//i.test(path);
  const isCode = /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|rb|php|c|cc|cpp|h|cs|swift|vue|svelte|css|scss)$/i.test(
    path,
  );
  const isConfig = /(?:package\.json|tsconfig.*\.json|\.html|vite\.config|dockerfile|ya?ml)$/i.test(path);

  if (isTest) {
    score = 28;
  } else if (isDoc) {
    score = 18;
  } else if (isCode) {
    score = 75;
    if (HIGH_RISK_KEYWORDS_RE.test(path)) score += 15;
    if (/\.(?:css|scss)$/i.test(path) || /Poster|Canvas|Pipeline|i18n|translations/i.test(path)) {
      score += 6;
    }
  } else if (isConfig) {
    score = 55;
  }

  score += Math.min(12, Math.floor(changeSize / 25));
  return Math.min(100, Math.max(1, score));
}

function computeSubsystemGroupKey(filePath: string): string {
  const parts = filePath.split('/');
  if (parts[0] === 'packages' && parts.length >= 2) {
    return `pkg:${parts[1]}`;
  }
  if (parts[0] === 'src' && parts.length >= 2) {
    return `src:${parts[1]}`;
  }
  if (/\.(?:md|mdx)$/i.test(filePath) || parts[0] === 'docs') {
    return 'docs';
  }
  return parts.length > 1 ? `dir:${parts[0]}` : 'root';
}

function formatHunkBlock(hunk: ParsedDiffHunk): string {
  const linesText = hunk.lines
    .map((l) => {
      const prefix = l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' ';
      const num = l.newLineNumber ?? l.oldLineNumber ?? '';
      return `${num}:${prefix}${l.content}`;
    })
    .join('\n');
  return `${hunk.header}\n${linesText}`;
}

/**
 * Splits a single large multi-hunk file into multiple hunk-window entries so no trailing hunks
 * (e.g. line 725 at the end of a 750-line file) are ever silently sliced off!
 */
function buildFileEntriesWithHunkSplitting(
  file: ParsedDiffFile,
  maxPartChars: number,
  allowMultiPart: boolean,
): PlannedFileEntry[] {
  const filePath = getEffectiveFilePath(file);
  const riskScore = scoreFileRisk(file);
  const groupKey = computeSubsystemGroupKey(filePath);

  if (!allowMultiPart || file.hunks.length <= 1) {
    const { text, partiallyTruncated } = formatParsedFileForPrompt(file, maxPartChars);
    return [
      {
        file,
        filePath,
        riskScore,
        groupKey,
        formattedDiff: text,
        partiallyTruncated,
      },
    ];
  }

  const hunkBlocks = file.hunks.map((h) => ({ hunk: h, text: formatHunkBlock(h) }));
  const totalLen = hunkBlocks.reduce((s, b) => s + b.text.length + 1, 120);
  if (totalLen <= maxPartChars) {
    const { text, partiallyTruncated } = formatParsedFileForPrompt(file, maxPartChars);
    return [
      {
        file,
        filePath,
        riskScore,
        groupKey,
        formattedDiff: text,
        partiallyTruncated,
      },
    ];
  }

  // Partition hunks into sequential slices <= maxPartChars
  const slices: Array<{ hunks: ParsedDiffHunk[]; blocks: string[]; truncated: boolean }> = [];
  let curHunks: ParsedDiffHunk[] = [];
  let curBlocks: string[] = [];
  let curLen = 140;

  for (const hb of hunkBlocks) {
    if (curBlocks.length > 0 && curLen + hb.text.length > maxPartChars) {
      slices.push({ hunks: curHunks, blocks: curBlocks, truncated: false });
      curHunks = [];
      curBlocks = [];
      curLen = 140;
    }

    if (hb.text.length + 140 > maxPartChars) {
      const clipped = `${hb.text.slice(0, Math.max(400, maxPartChars - 220))}\n... [oversized single hunk trimmed at ${maxPartChars} chars] ...`;
      slices.push({ hunks: [hb.hunk], blocks: [clipped], truncated: true });
    } else {
      curHunks.push(hb.hunk);
      curBlocks.push(hb.text);
      curLen += hb.text.length + 1;
    }
  }
  if (curBlocks.length > 0) {
    slices.push({ hunks: curHunks, blocks: curBlocks, truncated: false });
  }

  return slices.map((sl, idx) => {
    const partLabel = slices.length > 1 ? ` [Part ${idx + 1}/${slices.length}]` : '';
    const header = `=== FILE: ${filePath}${partLabel} (${file.status}, +${file.additions} / -${file.deletions}) ===`;
    return {
      file: { ...file, hunks: sl.hunks },
      filePath,
      partIndex: idx + 1,
      partsTotal: slices.length,
      riskScore,
      groupKey,
      formattedDiff: `${header}\n${sl.blocks.join('\n')}`,
      partiallyTruncated: sl.truncated,
    };
  });
}

export interface PlanChunksOptions {
  mode: ReviewMode;
  maxChunks?: number;
  maxChunkChars?: number;
  maxSingleFileChars?: number;
}

/**
 * Forensic Clerk's deterministic chunk planner:
 * - Builds a global PR file index so every chunk knows what other files changed in the PR.
 * - Splits large multi-hunk files across sequential parts in deep mode instead of chopping tails.
 * - Groups related files (e.g. CSS + Canvas components + i18n within `packages/web`) together.
 * - Never silently drops files: any file exceeding chunk budget is explicitly recorded in `budgetSkippedFiles`.
 */
export function planReviewChunks(parsed: ParsedDiff, options: PlanChunksOptions): ReviewPlan {
  const isFast = options.mode === 'fast';
  const maxChunks = options.maxChunks ?? (isFast ? 2 : 10);
  const maxChunkChars = options.maxChunkChars ?? (isFast ? 16_000 : 22_000);
  const maxSingleFileChars = options.maxSingleFileChars ?? (isFast ? 12_000 : 18_500);

  const prFileIndexSummary = parsed.files
    .slice(0, 60)
    .map((f) => {
      const p = getEffectiveFilePath(f);
      return `- ${p} (${f.status}, +${f.additions}/-${f.deletions})`;
    })
    .concat(
      parsed.files.length > 60
        ? [`... and ${parsed.files.length - 60} additional changed files in PR`]
        : [],
    )
    .join('\n');

  const entries: PlannedFileEntry[] = parsed.files.flatMap((file) =>
    buildFileEntriesWithHunkSplitting(file, maxSingleFileChars, !isFast),
  );

  entries.sort((a, b) => {
    const tierA = Math.floor(a.riskScore / 15);
    const tierB = Math.floor(b.riskScore / 15);
    if (tierB !== tierA) return tierB - tierA;
    const grp = a.groupKey.localeCompare(b.groupKey);
    if (grp !== 0) return grp;
    if (a.filePath === b.filePath) return (a.partIndex ?? 1) - (b.partIndex ?? 1);
    return b.riskScore - a.riskScore;
  });

  const chunks: ReviewChunk[] = [];
  const budgetSkippedMap = new Map<string, SkippedFileRecord>();
  const filePartsPlanned = new Map<string, { planned: number; total: number; anyTrunc: boolean }>();

  for (const entry of entries) {
    const prevStat = filePartsPlanned.get(entry.filePath) ?? {
      planned: 0,
      total: entry.partsTotal ?? 1,
      anyTrunc: false,
    };
    filePartsPlanned.set(entry.filePath, prevStat);

    let targetChunk = chunks.find(
      (c) =>
        c.groupLabel === entry.groupKey &&
        c.totalChars + entry.formattedDiff.length + 2 <= maxChunkChars,
    );

    if (!targetChunk) {
      targetChunk = chunks.find(
        (c) => c.totalChars + entry.formattedDiff.length + 2 <= maxChunkChars,
      );
    }

    if (!targetChunk) {
      if (chunks.length < maxChunks) {
        targetChunk = {
          chunkId: `chunk-${chunks.length + 1}`,
          groupLabel: entry.groupKey,
          entries: [],
          totalChars: 0,
        };
        chunks.push(targetChunk);
      } else {
        if (!budgetSkippedMap.has(entry.filePath) && prevStat.planned === 0) {
          budgetSkippedMap.set(entry.filePath, {
            filePath: entry.filePath,
            reasonCode: 'llm_budget_exhausted',
            detail: `Skipped by LLM chunk cap (${maxChunks} chunks in ${options.mode} mode; risk=${entry.riskScore})`,
          });
        }
        continue;
      }
    }

    targetChunk.entries.push(entry);
    targetChunk.totalChars += entry.formattedDiff.length + 2;
    prevStat.planned += 1;
    if (entry.partiallyTruncated) prevStat.anyTrunc = true;
  }

  const fullyPlannedFiles: string[] = [];
  const partiallyPlannedFiles: string[] = [];

  for (const [fp, st] of filePartsPlanned.entries()) {
    if (st.planned === 0) continue;
    if (st.planned === st.total && !st.anyTrunc) {
      fullyPlannedFiles.push(fp);
    } else {
      partiallyPlannedFiles.push(fp);
    }
  }

  return {
    chunks,
    fullyPlannedFiles,
    partiallyPlannedFiles,
    budgetSkippedFiles: [...budgetSkippedMap.values()],
    prFileIndexSummary,
  };
}
