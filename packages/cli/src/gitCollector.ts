import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  isSensitiveFilePath,
  type CaseInput,
  type ContextFileReadRequest,
  type ContextFileSnippet,
  type ContextProvider,
} from '@objection-git/core';

function runGit(args: string[], cwd: string): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 15 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function safeRunGit(args: string[], cwd: string): string {
  try {
    return runGit(args, cwd).trim();
  } catch {
    return '';
  }
}

/**
 * Creates a strictly read-only local Git context provider confined to `topLevel`,
 * blocking `.env`/secret paths and path traversal outside the repository root.
 */
export function createLocalGitContextProvider(params: {
  topLevel: string;
  baseSha?: string;
  headSha?: string;
  preferWorkingTree?: boolean;
}): ContextProvider {
  const rootResolved = path.resolve(params.topLevel);

  return {
    async readFile(req: ContextFileReadRequest): Promise<ContextFileSnippet | null> {
      const cleanRel = req.filePath.replace(/\\/g, '/').replace(/^\/+/, '').trim();
      if (!cleanRel || isSensitiveFilePath(cleanRel)) return null;

      const absCandidate = path.resolve(rootResolved, cleanRel);
      if (!absCandidate.startsWith(`${rootResolved}${path.sep}`)) {
        return null;
      }

      const rev = req.revision ?? 'head';
      let rawText = '';
      let shaUsed = rev === 'base' ? params.baseSha : params.headSha;

      if (rev === 'head' && params.preferWorkingTree && fs.existsSync(absCandidate)) {
        try {
          const stat = fs.statSync(absCandidate);
          if (stat.isFile() && stat.size <= 250_000) {
            rawText = fs.readFileSync(absCandidate, 'utf8');
            shaUsed = 'working-tree';
          }
        } catch {
          rawText = '';
        }
      }

      if (!rawText && shaUsed) {
        try {
          rawText = runGit(['show', `${shaUsed}:${cleanRel}`], rootResolved);
        } catch {
          rawText = '';
        }
      }

      if (!rawText) return null;

      const allLines = rawText.replace(/\r\n/g, '\n').split('\n');
      const totalLines = allLines.length;
      let start = Math.max(1, req.lineStart ?? 1);
      const maxWindow = 160;
      if (req.symbolHint) {
        const escaped = req.symbolHint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const defRe = new RegExp(
          `(?:function\\s+${escaped}\\b|(?:const|let|var|class|type|interface)\\s+${escaped}\\b|${escaped}\\s*[:=]\\s*(?:async\\s*)?\\()`,
        );
        const foundIdx = allLines.findIndex((l) => defRe.test(l));
        if (foundIdx !== -1) {
          start = Math.max(1, foundIdx + 1 - 12);
        }
      }
      const requestedEnd = req.symbolHint
        ? Math.min(totalLines, start + 110)
        : (req.lineEnd ?? Math.min(totalLines, start + maxWindow - 1));
      const end = Math.min(totalLines, start + maxWindow - 1, Math.max(start, requestedEnd));
      const slice = allLines
        .slice(start - 1, end)
        .map((line, idx) => `${String(start + idx).padStart(4, ' ')} | ${line}`)
        .join('\n');

      return {
        filePath: cleanRel,
        revision: rev,
        sha: shaUsed,
        lineStart: start,
        lineEnd: end,
        totalLines,
        content: slice,
        truncated: end < totalLines || start > 1,
      };
    },
  };
}

export function collectLocalGitCase(options: {
  cwd: string;
  staged?: boolean;
  commit?: string;
  range?: string;
}): CaseInput {
  const { cwd, staged, commit, range } = options;

  const isRepo = safeRunGit(['rev-parse', '--is-inside-work-tree'], cwd);
  if (isRepo !== 'true') {
    throw new Error(`Not inside a Git repository: ${cwd}`);
  }

  const topLevel = safeRunGit(['rev-parse', '--show-toplevel'], cwd) || cwd;
  const repoName = path.basename(topLevel);
  const branch = safeRunGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd) || 'HEAD';
  const defaultAuthor = safeRunGit(['config', 'user.name'], cwd) || 'local-dev';

  let diff = '';
  let refLabel = branch;
  let commitMessage = '';
  let author = defaultAuthor;
  let title = '';
  let baseSha: string | undefined;
  let headSha: string | undefined;
  let preferWorkingTree = false;

  if (commit) {
    diff = runGit(['show', '--format=', '--patch', commit], cwd);
    commitMessage = safeRunGit(['show', '-s', '--format=%s', commit], cwd) || commit;
    author = safeRunGit(['show', '-s', '--format=%an', commit], cwd) || defaultAuthor;
    headSha = safeRunGit(['rev-parse', commit], cwd) || undefined;
    baseSha = safeRunGit(['rev-parse', `${commit}~1`], cwd) || undefined;
    refLabel = safeRunGit(['rev-parse', '--short', commit], cwd) || commit;
    title = commitMessage;
  } else if (range) {
    diff = runGit(['diff', range], cwd);
    refLabel = range;
    const parts = range.split(/\.{2,3}/);
    if (parts.length === 2) {
      baseSha = safeRunGit(['rev-parse', parts[0]], cwd) || undefined;
      headSha = safeRunGit(['rev-parse', parts[1]], cwd) || undefined;
    }
    commitMessage = `Diff ${range}`;
    title = `Branch Diff (${range})`;
  } else if (staged) {
    diff = runGit(['diff', '--cached'], cwd);
    baseSha = safeRunGit(['rev-parse', 'HEAD'], cwd) || undefined;
    headSha = baseSha;
    preferWorkingTree = true;
    refLabel = `${branch} (staged)`;
    commitMessage = 'Staged working tree changes';
    title = `Staged Changes on ${branch}`;
  } else {
    const workingDiff = safeRunGit(['diff', 'HEAD'], cwd) || safeRunGit(['diff'], cwd);
    if (workingDiff) {
      diff = workingDiff;
      baseSha = safeRunGit(['rev-parse', 'HEAD'], cwd) || undefined;
      headSha = baseSha;
      preferWorkingTree = true;
      refLabel = `${branch} (working-tree)`;
      commitMessage = 'Uncommitted working tree changes';
      title = `Working Tree on ${branch}`;
    } else {
      diff = runGit(['show', '--format=', '--patch', 'HEAD'], cwd);
      commitMessage = safeRunGit(['show', '-s', '--format=%s', 'HEAD'], cwd) || 'HEAD';
      author = safeRunGit(['show', '-s', '--format=%an', 'HEAD'], cwd) || defaultAuthor;
      headSha = safeRunGit(['rev-parse', 'HEAD'], cwd) || undefined;
      baseSha = safeRunGit(['rev-parse', 'HEAD~1'], cwd) || undefined;
      refLabel = safeRunGit(['rev-parse', '--short', 'HEAD'], cwd) || 'HEAD';
      title = commitMessage;
    }
  }

  if (!diff.trim()) {
    throw new Error('No textual diff found to put on trial. Make a code change or pass --commit / --range.');
  }

  const contextProvider = createLocalGitContextProvider({
    topLevel,
    baseSha,
    headSha,
    preferWorkingTree,
  });

  return {
    source: 'local_git',
    title,
    repoName,
    refLabel,
    author,
    commitMessage,
    baseSha,
    headSha,
    contextProvider,
    diff,
  };
}
