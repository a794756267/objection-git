import type {
  DiffLine,
  ParsedDiff,
  ParsedDiffFile,
  ParsedDiffHunk,
} from './types.js';

const IGNORED_PATH_RULES: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /(^|\/)package-lock\.json$/i, reason: 'npm lockfile' },
  { pattern: /(^|\/)pnpm-lock\.yaml$/i, reason: 'pnpm lockfile' },
  { pattern: /(^|\/)yarn\.lock$/i, reason: 'yarn lockfile' },
  { pattern: /(^|\/)bun\.lockb?$/i, reason: 'bun lockfile' },
  { pattern: /(^|\/)Cargo\.lock$/i, reason: 'Cargo lockfile' },
  { pattern: /(^|\/)poetry\.lock$/i, reason: 'Poetry lockfile' },
  { pattern: /(^|\/)uv\.lock$/i, reason: 'uv lockfile' },
  { pattern: /(^|\/)go\.sum$/i, reason: 'Go checksum lockfile' },
  { pattern: /\.min\.(js|css)$/i, reason: 'minified asset' },
  { pattern: /\.map$/i, reason: 'source map' },
  { pattern: /(^|\/)dist\//i, reason: 'generated dist artifact' },
  { pattern: /(^|\/)build\//i, reason: 'generated build artifact' },
  { pattern: /\.(png|jpg|jpeg|gif|webp|ico|woff2?|ttf|eot|pdf|zip|tar|gz)$/i, reason: 'binary media/font asset' },
];

export function matchIgnoredPath(filePath: string): string | null {
  for (const rule of IGNORED_PATH_RULES) {
    if (rule.pattern.test(filePath)) return rule.reason;
  }
  return null;
}

function cleanDiffPath(raw: string): string {
  const trimmed = raw.trim().replace(/^"(.*)"$/, '$1');
  if (trimmed === '/dev/null') return '/dev/null';
  return trimmed.replace(/^[ab]\//, '');
}

/**
 * Checks if raw input looks like a unified diff. If the user pasted raw source code,
 * wraps it as a synthetic single-file unified diff.
 */
export function normalizeToUnifiedDiff(rawInput: string, fallbackFile = 'suspect.ts'): string {
  const text = rawInput.replace(/\r\n/g, '\n').trim();
  if (!text) return '';

  const hasDiffHeader =
    /^diff --git /m.test(text) ||
    (/^--- /m.test(text) && /^\+\+\+ /m.test(text)) ||
    /^@@ -\d+(,\d+)? \+\d+(,\d+)? @@/m.test(text);

  if (hasDiffHeader) {
    if (!/^--- /m.test(text) && !/^diff --git /m.test(text)) {
      return `diff --git a/${fallbackFile} b/${fallbackFile}\n--- a/${fallbackFile}\n+++ b/${fallbackFile}\n${text}`;
    }
    return text;
  }

  const lines = text.split('\n');
  const added = lines.map((line) => `+${line}`).join('\n');
  return [
    `diff --git a/${fallbackFile} b/${fallbackFile}`,
    'new file mode 100644',
    '--- /dev/null',
    `+++ b/${fallbackFile}`,
    `@@ -0,0 +1,${lines.length} @@`,
    added,
  ].join('\n');
}

/**
 * V2 Complete Structural Diff Parser:
 * Separates full structural parsing from single-prompt LLM token budgets.
 * Default safety cap is 15 MB (preventing OOM on accidental multi-hundred-MB dumps),
 * NEVER silently chopping normal multi-file PRs at 60 KB.
 */
export function parseUnifiedDiff(rawInput: string, safetyMaxChars = 15_000_000): ParsedDiff {
  const normalized = normalizeToUnifiedDiff(rawInput);
  if (!normalized) {
    return {
      files: [],
      allFiles: [],
      totalAdditions: 0,
      totalDeletions: 0,
      ignoredFiles: [],
      binaryFiles: [],
      emptyRenameFiles: [],
      truncated: false,
    };
  }

  let truncated = false;
  let workingText = normalized;
  if (normalized.length > safetyMaxChars) {
    truncated = true;
    workingText = normalized.slice(0, safetyMaxChars);
  }

  const rawLines = workingText.split('\n');

  const allFiles: ParsedDiffFile[] = [];
  const ignoredFiles: string[] = [];
  const binaryFiles: string[] = [];
  const emptyRenameFiles: string[] = [];

  let currentFile: ParsedDiffFile | null = null;
  let currentHunk: ParsedDiffHunk | null = null;
  let oldLine = 0;
  let newLine = 0;
  let fileCharCount = 0;

  const commitCurrentFile = () => {
    if (!currentFile) return;
    currentFile.rawCharLength = fileCharCount;
    const effectivePath = currentFile.newPath !== '/dev/null' ? currentFile.newPath : currentFile.oldPath;
    const ignoreReason = matchIgnoredPath(effectivePath);
    if (ignoreReason) {
      currentFile.isIgnored = true;
      currentFile.ignoreReason = ignoreReason;
      ignoredFiles.push(effectivePath);
    } else if (currentFile.isBinary) {
      binaryFiles.push(effectivePath);
    } else if (currentFile.hunks.length === 0 && currentFile.status === 'renamed') {
      emptyRenameFiles.push(effectivePath);
    }
    allFiles.push(currentFile);
    currentFile = null;
    currentHunk = null;
    fileCharCount = 0;
  };

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    fileCharCount += line.length + 1;

    if (line.startsWith('diff --git ')) {
      commitCurrentFile();
      fileCharCount = line.length + 1;
      const match = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
      const oldPath = match ? cleanDiffPath(match[1]) : 'unknown';
      const newPath = match ? cleanDiffPath(match[2]) : 'unknown';
      currentFile = {
        oldPath,
        newPath,
        status: 'modified',
        additions: 0,
        deletions: 0,
        isBinary: false,
        isIgnored: false,
        hunks: [],
      };
      continue;
    }

    if (line.startsWith('new file mode')) {
      if (currentFile) currentFile.status = 'added';
      continue;
    }

    if (line.startsWith('deleted file mode')) {
      if (currentFile) currentFile.status = 'deleted';
      continue;
    }

    if (line.startsWith('rename from ')) {
      if (currentFile) {
        currentFile.status = 'renamed';
        currentFile.oldPath = cleanDiffPath(line.slice('rename from '.length));
      }
      continue;
    }

    if (line.startsWith('rename to ')) {
      if (currentFile) {
        currentFile.status = 'renamed';
        currentFile.newPath = cleanDiffPath(line.slice('rename to '.length));
      }
      continue;
    }

    if (line.startsWith('Binary files ') || line.startsWith('GIT binary patch')) {
      if (currentFile) currentFile.isBinary = true;
      continue;
    }

    if (line.startsWith('--- ')) {
      const oldPath = cleanDiffPath(line.slice(4));
      if (!currentFile) {
        currentFile = {
          oldPath,
          newPath: oldPath,
          status: oldPath === '/dev/null' ? 'added' : 'modified',
          additions: 0,
          deletions: 0,
          isBinary: false,
          isIgnored: false,
          hunks: [],
        };
      } else {
        currentFile.oldPath = oldPath;
        if (oldPath === '/dev/null') currentFile.status = 'added';
      }
      continue;
    }

    if (line.startsWith('+++ ')) {
      const newPath = cleanDiffPath(line.slice(4));
      if (!currentFile) {
        currentFile = {
          oldPath: newPath,
          newPath,
          status: newPath === '/dev/null' ? 'deleted' : 'modified',
          additions: 0,
          deletions: 0,
          isBinary: false,
          isIgnored: false,
          hunks: [],
        };
      } else {
        currentFile.newPath = newPath;
        if (newPath === '/dev/null') currentFile.status = 'deleted';
      }
      continue;
    }

    const hunkMatch = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/.exec(line);
    if (hunkMatch) {
      if (!currentFile) {
        currentFile = {
          oldPath: 'suspect.ts',
          newPath: 'suspect.ts',
          status: 'modified',
          additions: 0,
          deletions: 0,
          isBinary: false,
          isIgnored: false,
          hunks: [],
        };
      }
      oldLine = Number.parseInt(hunkMatch[1], 10);
      newLine = Number.parseInt(hunkMatch[3], 10);
      currentHunk = {
        header: line,
        oldStart: oldLine,
        oldLines: hunkMatch[2] ? Number.parseInt(hunkMatch[2], 10) : 1,
        newStart: newLine,
        newLines: hunkMatch[4] ? Number.parseInt(hunkMatch[4], 10) : 1,
        lines: [],
      };
      currentFile.hunks.push(currentHunk);
      continue;
    }

    if (currentFile && currentHunk) {
      if (line.startsWith('\\ No newline at end of file')) {
        continue;
      }
      if (line.startsWith('+')) {
        const dl: DiffLine = {
          type: 'add',
          content: line.slice(1),
          oldLineNumber: null,
          newLineNumber: newLine,
        };
        currentHunk.lines.push(dl);
        currentFile.additions += 1;
        newLine += 1;
      } else if (line.startsWith('-')) {
        const dl: DiffLine = {
          type: 'del',
          content: line.slice(1),
          oldLineNumber: oldLine,
          newLineNumber: null,
        };
        currentHunk.lines.push(dl);
        currentFile.deletions += 1;
        oldLine += 1;
      } else if (line.startsWith(' ') || line === '') {
        const dl: DiffLine = {
          type: 'context',
          content: line.startsWith(' ') ? line.slice(1) : '',
          oldLineNumber: oldLine,
          newLineNumber: newLine,
        };
        currentHunk.lines.push(dl);
        oldLine += 1;
        newLine += 1;
      }
    }
  }

  commitCurrentFile();

  const activeFiles = allFiles.filter((f) => !f.isIgnored && !f.isBinary && f.hunks.length > 0);
  const totalAdditions = activeFiles.reduce((acc, f) => acc + f.additions, 0);
  const totalDeletions = activeFiles.reduce((acc, f) => acc + f.deletions, 0);

  return {
    files: activeFiles,
    allFiles,
    totalAdditions,
    totalDeletions,
    ignoredFiles,
    binaryFiles,
    emptyRenameFiles,
    truncated,
  };
}

export function formatHunkSnippet(
  hunk: ParsedDiffHunk,
  centerIndex: number,
  radius = 3,
): { snippet: string; lineStart: number; lineEnd: number } {
  const start = Math.max(0, centerIndex - radius);
  const end = Math.min(hunk.lines.length - 1, centerIndex + radius);
  const slice = hunk.lines.slice(start, end + 1);

  const lineNumbers = slice
    .map((l) => l.newLineNumber ?? l.oldLineNumber)
    .filter((n): n is number => n !== null);
  const lineStart = lineNumbers.length > 0 ? Math.min(...lineNumbers) : hunk.newStart;
  const lineEnd = lineNumbers.length > 0 ? Math.max(...lineNumbers) : lineStart;

  const snippet = slice
    .map((l) => {
      const prefix = l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' ';
      const num = l.newLineNumber ?? l.oldLineNumber ?? 0;
      return `${String(num).padStart(4, ' ')} ${prefix} ${l.content}`;
    })
    .join('\n');

  return { snippet, lineStart, lineEnd };
}

export function formatParsedFileForPrompt(file: ParsedDiffFile, maxFileChars = 14_000): {
  text: string;
  partiallyTruncated: boolean;
} {
  const effectivePath = file.newPath !== '/dev/null' ? file.newPath : file.oldPath;
  const header = `=== FILE: ${effectivePath} (${file.status}, +${file.additions} / -${file.deletions}) ===`;
  const parts: string[] = [header];
  let len = header.length + 1;
  let partiallyTruncated = false;

  for (const hunk of file.hunks) {
    const linesText = hunk.lines
      .map((l) => {
        const prefix = l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' ';
        const num = l.newLineNumber ?? l.oldLineNumber ?? '';
        return `${num}:${prefix}${l.content}`;
      })
      .join('\n');
    const block = `${hunk.header}\n${linesText}`;
    if (len + block.length > maxFileChars) {
      const remaining = Math.max(0, maxFileChars - len - 80);
      if (remaining > 200) {
        parts.push(block.slice(0, remaining));
      }
      parts.push(`... [hunks in ${effectivePath} trimmed at ${maxFileChars} chars; request full file context if needed] ...`);
      partiallyTruncated = true;
      break;
    }
    parts.push(block);
    len += block.length + 1;
  }

  return { text: parts.join('\n'), partiallyTruncated };
}

export function buildCompactDiffSummary(parsed: ParsedDiff, maxChars = 12_000): string {
  const parts: string[] = [];
  let length = 0;

  for (const file of parsed.files) {
    if (file.isBinary) continue;
    const { text } = formatParsedFileForPrompt(file, Math.min(maxChars, 12_000));
    if (length + text.length > maxChars) {
      parts.push('... [diff truncated for single-prompt budget] ...');
      return parts.join('\n');
    }
    parts.push(text);
    length += text.length + 1;
  }

  return parts.join('\n');
}
