import { matchIgnoredPath } from './diffParser.js';
import type {
  CaseInput,
  ContextFileReadRequest,
  ContextFileSnippet,
  ContextProvider,
  FetchedFileMeta,
  SkippedFileRecord,
} from './types.js';

export type ParsedGitHubTarget =
  | { type: 'pr'; owner: string; repo: string; pullNumber: number; url: string }
  | { type: 'commit'; owner: string; repo: string; sha: string; url: string };

const SENSITIVE_FILE_PATTERN =
  /(^|\/)\.env(\..+)?$|(^|\/)(?:id_rsa|id_ed25519|credentials\.json|secrets?\.ya?ml|\.npmrc|\.pypirc)$|\.(?:pem|key|p12|pfx)$/i;

export function isSensitiveFilePath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/').trim();
  if (normalized.includes('..')) return true;
  return SENSITIVE_FILE_PATTERN.test(normalized);
}

export function parseGitHubUrl(input: string): ParsedGitHubTarget | null {
  const trimmed = input.trim();

  const shorthandPr = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#(\d+)$/.exec(trimmed);
  if (shorthandPr) {
    const [, owner, repo, num] = shorthandPr;
    return {
      type: 'pr',
      owner,
      repo,
      pullNumber: Number.parseInt(num, 10),
      url: `https://github.com/${owner}/${repo}/pull/${num}`,
    };
  }

  const shorthandCommit = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)@([0-9a-fA-F]{7,40})$/.exec(trimmed);
  if (shorthandCommit) {
    const [, owner, repo, sha] = shorthandCommit;
    return {
      type: 'commit',
      owner,
      repo,
      sha,
      url: `https://github.com/${owner}/${repo}/commit/${sha}`,
    };
  }

  const prMatch = /github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)/i.exec(trimmed);
  if (prMatch) {
    const [, owner, repo, num] = prMatch;
    return {
      type: 'pr',
      owner,
      repo,
      pullNumber: Number.parseInt(num, 10),
      url: `https://github.com/${owner}/${repo}/pull/${num}`,
    };
  }

  const commitMatch = /github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/commit\/([0-9a-fA-F]{7,40})/i.exec(trimmed);
  if (commitMatch) {
    const [, owner, repo, sha] = commitMatch;
    return {
      type: 'commit',
      owner,
      repo,
      sha,
      url: `https://github.com/${owner}/${repo}/commit/${sha}`,
    };
  }

  return null;
}

interface GitHubFilePatch {
  filename: string;
  previous_filename?: string;
  status: string;
  additions?: number;
  deletions?: number;
  changes?: number;
  patch?: string;
}

async function fetchWithRetryAndTimeout(
  url: string,
  headers: Record<string, string>,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number; maxRetries?: number },
): Promise<Response> {
  const doFetch = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 20_000;
  const maxRetries = options?.maxRetries ?? 2;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await doFetch(url, { headers, signal: controller.signal });
      clearTimeout(timer);

      if (res.status === 403 || res.status === 429) {
        const remaining = res.headers.get('x-ratelimit-remaining');
        if (remaining === '0') {
          const resetEpoch = Number(res.headers.get('x-ratelimit-reset') || 0);
          const resetHint = resetEpoch
            ? ` (resets at ${new Date(resetEpoch * 1000).toISOString()})`
            : '';
          throw new Error(
            `GitHub API rate limit exhausted (HTTP ${res.status})${resetHint}. Provide a GitHub Token or paste git diff directly.`,
          );
        }
      }

      if (res.status >= 500 && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (err instanceof Error && err.message.includes('rate limit exhausted')) {
        throw err;
      }
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
        continue;
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(`Network request to GitHub failed: ${String(lastError)}`);
}

function decodeBase64Utf8(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(clean, 'base64').toString('utf8');
  }
  const binary = atob(clean);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8').decode(bytes);
}

/**
 * Creates a bounded, read-only ContextProvider pinned strictly to PR baseSha / headSha
 * (never reading current `main` branch by mistake!).
 */
export function createGitHubContextProvider(params: {
  owner: string;
  repo: string;
  baseSha?: string;
  headSha?: string;
  headers: Record<string, string>;
  fetchImpl?: typeof fetch;
  maxFetches?: number;
}): ContextProvider {
  const cache = new Map<string, string | null>();
  let fetchesUsed = 0;
  const maxFetches = params.maxFetches ?? 20;

  return {
    async readFile(req: ContextFileReadRequest): Promise<ContextFileSnippet | null> {
      const cleanPath = req.filePath.replace(/^\/+/, '');
      if (!cleanPath || isSensitiveFilePath(cleanPath)) return null;

      const rev = req.revision ?? 'head';
      const sha = rev === 'base' ? params.baseSha : params.headSha;
      if (!sha) return null;

      const cacheKey = `${sha}:${cleanPath}`;
      let fullText = cache.get(cacheKey);

      if (fullText === undefined) {
        if (fetchesUsed >= maxFetches) return null;
        fetchesUsed += 1;

        const encodedPath = cleanPath
          .split('/')
          .map((seg) => encodeURIComponent(seg))
          .join('/');
        const url = `https://api.github.com/repos/${params.owner}/${params.repo}/contents/${encodedPath}?ref=${encodeURIComponent(sha)}`;
        try {
          const res = await fetchWithRetryAndTimeout(url, params.headers, {
            fetchImpl: params.fetchImpl,
            timeoutMs: 12_000,
            maxRetries: 1,
          });
          if (!res.ok) {
            cache.set(cacheKey, null);
            return null;
          }
          const data = (await res.json()) as {
            type?: string;
            encoding?: string;
            size?: number;
            content?: string;
          };
          if (data.type !== 'file' || !data.content || (data.size ?? 0) > 250_000) {
            cache.set(cacheKey, null);
            return null;
          }
          fullText = data.encoding === 'base64' ? decodeBase64Utf8(data.content) : data.content;
          cache.set(cacheKey, fullText);
        } catch {
          cache.set(cacheKey, null);
          return null;
        }
      }

      if (!fullText) return null;

      const allLines = fullText.replace(/\r\n/g, '\n').split('\n');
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
        filePath: cleanPath,
        revision: rev,
        sha,
        lineStart: start,
        lineEnd: end,
        totalLines,
        content: slice,
        truncated: end < totalLines || start > 1,
      };
    },
  };
}

function synthesizeAddedFilePatch(content: string, maxLines = 400): string {
  const lines = content.replace(/\r\n/g, '\n').split('\n').slice(0, maxLines);
  return `@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join('\n')}`;
}

async function assembleCompleteDiffFromGitHubFiles(
  files: GitHubFilePatch[],
  contextProvider: ContextProvider,
): Promise<{
  diff: string;
  fetchedMeta: FetchedFileMeta[];
  preSkipped: SkippedFileRecord[];
}> {
  const chunks: string[] = [];
  const fetchedMeta: FetchedFileMeta[] = [];
  const preSkipped: SkippedFileRecord[] = [];
  let recoveryAttempts = 0;

  for (const file of files) {
    const additions = file.additions ?? 0;
    const deletions = file.deletions ?? 0;
    const ignoreReason = matchIgnoredPath(file.filename);

    if (file.patch) {
      const oldPath =
        file.status === 'added' ? '/dev/null' : `a/${file.previous_filename ?? file.filename}`;
      const newPath = file.status === 'removed' ? '/dev/null' : `b/${file.filename}`;
      chunks.push(
        `diff --git a/${file.previous_filename ?? file.filename} b/${file.filename}`,
        `--- ${oldPath}`,
        `+++ ${newPath}`,
        file.patch,
      );
      fetchedMeta.push({
        filename: file.filename,
        previousFilename: file.previous_filename,
        status: file.status,
        additions,
        deletions,
        hasPatch: true,
      });
      continue;
    }

    // Missing `patch` field from GitHub API! Record explicit reason instead of silent drop.
    if (ignoreReason) {
      preSkipped.push({
        filePath: file.filename,
        reasonCode: 'ignored_lock_or_build',
        detail: `${ignoreReason} (patch omitted by GitHub API)`,
      });
      fetchedMeta.push({
        filename: file.filename,
        previousFilename: file.previous_filename,
        status: file.status,
        additions,
        deletions,
        hasPatch: false,
        skipReason: 'ignored_lock_or_build',
        skipDetail: ignoreReason,
      });
      continue;
    }

    if (file.status === 'renamed' && additions === 0 && deletions === 0) {
      preSkipped.push({
        filePath: file.filename,
        reasonCode: 'pure_rename_no_changes',
        detail: `Pure rename from ${file.previous_filename ?? file.filename} (0 changed lines)`,
      });
      fetchedMeta.push({
        filename: file.filename,
        previousFilename: file.previous_filename,
        status: file.status,
        additions,
        deletions,
        hasPatch: false,
        skipReason: 'pure_rename_no_changes',
      });
      continue;
    }

    if (additions === 0 && deletions === 0) {
      preSkipped.push({
        filePath: file.filename,
        reasonCode: 'binary_file',
        detail: 'Binary or empty file without textual diff patch',
      });
      fetchedMeta.push({
        filename: file.filename,
        previousFilename: file.previous_filename,
        status: file.status,
        additions,
        deletions,
        hasPatch: false,
        skipReason: 'binary_file',
      });
      continue;
    }

    // Attempt bounded recovery of head revision for newly added/modified text files when GitHub omits large patch
    if (
      file.status !== 'removed' &&
      recoveryAttempts < 3 &&
      additions + deletions <= 1500 &&
      !isSensitiveFilePath(file.filename)
    ) {
      recoveryAttempts += 1;
      const recovered = await contextProvider.readFile({
        filePath: file.filename,
        revision: 'head',
        lineStart: 1,
        lineEnd: 350,
      });
      if (recovered) {
        const rawContent = recovered.content
          .split('\n')
          .map((l) => l.replace(/^\s*\d+\s\|\s/, ''))
          .join('\n');
        const syntheticPatch = synthesizeAddedFilePatch(rawContent, 350);
        chunks.push(
          `diff --git a/${file.previous_filename ?? file.filename} b/${file.filename}`,
          file.status === 'added' ? '--- /dev/null' : `--- a/${file.previous_filename ?? file.filename}`,
          `+++ b/${file.filename}`,
          syntheticPatch,
        );
        fetchedMeta.push({
          filename: file.filename,
          previousFilename: file.previous_filename,
          status: file.status,
          additions,
          deletions,
          hasPatch: true,
          skipReason: 'missing_patch_recovered',
        });
        continue;
      }
    }

    const reasonCode =
      additions + deletions > 1500 ? 'missing_patch_oversized' : 'missing_patch_unavailable';
    const detail = `GitHub API omitted patch (+${additions}/-${deletions} lines across ${file.status} file)`;
    preSkipped.push({
      filePath: file.filename,
      reasonCode,
      detail,
    });
    fetchedMeta.push({
      filename: file.filename,
      previousFilename: file.previous_filename,
      status: file.status,
      additions,
      deletions,
      hasPatch: false,
      skipReason: reasonCode,
      skipDetail: detail,
    });
  }

  return { diff: chunks.join('\n'), fetchedMeta, preSkipped };
}

export async function fetchAllPullRequestFiles(params: {
  owner: string;
  repo: string;
  pullNumber: number;
  headers: Record<string, string>;
  fetchImpl?: typeof fetch;
  maxPages?: number;
}): Promise<GitHubFilePatch[]> {
  const perPage = 100;
  const maxPages = params.maxPages ?? 30; // up to 3,000 files (GitHub PR API hard cap)
  const allFiles: GitHubFilePatch[] = [];

  for (let page = 1; page <= maxPages; page++) {
    const url = `https://api.github.com/repos/${params.owner}/${params.repo}/pulls/${params.pullNumber}/files?per_page=${perPage}&page=${page}`;
    const res = await fetchWithRetryAndTimeout(url, params.headers, {
      fetchImpl: params.fetchImpl,
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch PR files (page ${page}): HTTP ${res.status}`);
    }
    const batch = (await res.json()) as GitHubFilePatch[];
    allFiles.push(...batch);
    if (batch.length < perPage) {
      break;
    }
  }

  return allFiles;
}

export async function fetchGitHubCase(
  targetInput: string,
  options?: { githubToken?: string; fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<CaseInput> {
  const target = parseGitHubUrl(targetInput);
  if (!target) {
    throw new Error(
      'Invalid GitHub URL. Use a PR link (github.com/owner/repo/pull/123), commit link, or owner/repo#123.',
    );
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  if (options?.githubToken) {
    headers.Authorization = `Bearer ${options.githubToken}`;
  }

  if (target.type === 'pr') {
    const prRes = await fetchWithRetryAndTimeout(
      `https://api.github.com/repos/${target.owner}/${target.repo}/pulls/${target.pullNumber}`,
      headers,
      { fetchImpl: options?.fetchImpl, timeoutMs: options?.timeoutMs },
    );

    if (!prRes.ok) {
      throw new Error(`Failed to fetch PR #${target.pullNumber}: HTTP ${prRes.status}`);
    }

    const prData = (await prRes.json()) as {
      title?: string;
      changed_files?: number;
      user?: { login?: string };
      base?: { sha?: string; ref?: string };
      head?: { sha?: string; ref?: string };
    };

    const filesData = await fetchAllPullRequestFiles({
      owner: target.owner,
      repo: target.repo,
      pullNumber: target.pullNumber,
      headers,
      fetchImpl: options?.fetchImpl,
    });

    const baseSha = prData.base?.sha;
    const headSha = prData.head?.sha;
    const contextProvider = createGitHubContextProvider({
      owner: target.owner,
      repo: target.repo,
      baseSha,
      headSha,
      headers,
      fetchImpl: options?.fetchImpl,
    });

    const { diff, fetchedMeta, preSkipped } = await assembleCompleteDiffFromGitHubFiles(
      filesData,
      contextProvider,
    );

    if (!diff.trim() && preSkipped.length === 0) {
      throw new Error('This PR has no textual diff patches available to put on trial.');
    }

    return {
      source: 'github_pr',
      title: prData.title || `PR #${target.pullNumber}`,
      repoName: `${target.owner}/${target.repo}`,
      refLabel: `PR #${target.pullNumber}${prData.head?.ref ? ` (${prData.head.ref})` : ''}`,
      author: prData.user?.login ?? 'unknown-dev',
      commitMessage: prData.title || `PR #${target.pullNumber}`,
      url: target.url,
      baseSha,
      headSha,
      totalFilesInPr: prData.changed_files ?? filesData.length,
      fetchedFiles: fetchedMeta,
      preSkippedFiles: preSkipped,
      contextProvider,
      diff,
    };
  }

  // Commit fetch
  const commitRes = await fetchWithRetryAndTimeout(
    `https://api.github.com/repos/${target.owner}/${target.repo}/commits/${target.sha}`,
    headers,
    { fetchImpl: options?.fetchImpl, timeoutMs: options?.timeoutMs },
  );
  if (!commitRes.ok) {
    throw new Error(`Failed to fetch commit ${target.sha.slice(0, 7)}: HTTP ${commitRes.status}`);
  }

  const commitData = (await commitRes.json()) as {
    sha: string;
    parents?: Array<{ sha: string }>;
    commit?: { message?: string; author?: { name?: string } };
    author?: { login?: string };
    files?: GitHubFilePatch[];
  };

  const baseSha = commitData.parents?.[0]?.sha;
  const headSha = commitData.sha;
  const contextProvider = createGitHubContextProvider({
    owner: target.owner,
    repo: target.repo,
    baseSha,
    headSha,
    headers,
    fetchImpl: options?.fetchImpl,
  });

  const filesList = commitData.files ?? [];
  const { diff, fetchedMeta, preSkipped } = await assembleCompleteDiffFromGitHubFiles(
    filesList,
    contextProvider,
  );

  if (!diff.trim() && preSkipped.length === 0) {
    throw new Error('This commit has no textual diff patches available to put on trial.');
  }

  const firstLine = (commitData.commit?.message ?? '').split('\n')[0] || commitData.sha.slice(0, 7);
  return {
    source: 'github_commit',
    title: firstLine,
    repoName: `${target.owner}/${target.repo}`,
    refLabel: commitData.sha.slice(0, 7),
    author: commitData.author?.login ?? commitData.commit?.author?.name ?? 'unknown-dev',
    commitMessage: firstLine,
    url: target.url,
    baseSha,
    headSha,
    totalFilesInPr: filesList.length,
    fetchedFiles: fetchedMeta,
    preSkippedFiles: preSkipped,
    contextProvider,
    diff,
  };
}
