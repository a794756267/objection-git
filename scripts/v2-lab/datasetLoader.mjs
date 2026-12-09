import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import {
  createGitHubContextProvider,
  matchIgnoredPath,
} from '../../packages/core/dist/index.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const DATASET_JSON = path.join(ROOT, 'docs/review-engine-v2/02-benchmark-dataset.json');
const CACHE_DATASET_DIR = path.join(ROOT, '.v2-cache/dataset');
const CACHE_CONTENTS_DIR = path.join(ROOT, '.v2-cache/contents');

export function getGitHubToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  try {
    return execSync('gh auth token', { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

export function loadBenchmarkDataset() {
  return JSON.parse(fs.readFileSync(DATASET_JSON, 'utf8'));
}

function findSnapshotForSample(sample) {
  const prefix = sample.repo.replace('/', '__') + '__';
  const headShort = sample.headSha.slice(0, 10);
  const files = fs.readdirSync(CACHE_DATASET_DIR);
  const match = files.find((f) => f.startsWith(prefix) && f.endsWith(`${headShort}.json`));
  if (!match) {
    throw new Error(`Cached snapshot not found for ${sample.id} (${sample.repo}@${headShort})`);
  }
  return JSON.parse(fs.readFileSync(path.join(CACHE_DATASET_DIR, match), 'utf8'));
}

function createDiskCachedGitHubFetch(token) {
  fs.mkdirSync(CACHE_CONTENTS_DIR, { recursive: true });
  return async (url, init) => {
    const cacheKey = Buffer.from(String(url)).toString('base64url').slice(0, 140) + '.json';
    const cacheFile = path.join(CACHE_CONTENTS_DIR, cacheKey);
    if (fs.existsSync(cacheFile)) {
      const saved = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      return new Response(saved.body, {
        status: saved.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const headers = { ...(init?.headers || {}) };
    if (token && !headers.Authorization) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(url, { ...init, headers });
    const body = await res.text();
    if (res.status === 200 || res.status === 404) {
      fs.writeFileSync(cacheFile, JSON.stringify({ status: res.status, body }), 'utf8');
    }
    return new Response(body, {
      status: res.status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}

export function loadSampleCaseInput(sample, options = {}) {
  const snap = findSnapshotForSample(sample);
  const [owner, repo] = sample.repo.split('/');
  const token = getGitHubToken();
  const headers = { Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const cachedFetch = createDiskCachedGitHubFetch(token);
  const contextProvider =
    options.disableContextProvider
      ? undefined
      : createGitHubContextProvider({
          owner,
          repo,
          baseSha: snap.baseSha || sample.baseSha,
          headSha: snap.headSha || sample.headSha,
          headers,
          fetchImpl: cachedFetch,
          maxFetches: 16,
        });

  const diffChunks = [];
  const fetchedFiles = [];
  const preSkippedFiles = [];

  for (const file of snap.files) {
    const additions = file.additions ?? 0;
    const deletions = file.deletions ?? 0;
    const ignoreReason = matchIgnoredPath(file.filename);

    if (file.patch) {
      const oldPath =
        file.status === 'added' ? '/dev/null' : `a/${file.previous_filename ?? file.filename}`;
      const newPath = file.status === 'removed' ? '/dev/null' : `b/${file.filename}`;
      diffChunks.push(
        `diff --git a/${file.previous_filename ?? file.filename} b/${file.filename}`,
        `--- ${oldPath}`,
        `+++ ${newPath}`,
        file.patch,
      );
      fetchedFiles.push({
        filename: file.filename,
        previousFilename: file.previous_filename,
        status: file.status,
        additions,
        deletions,
        hasPatch: true,
      });
    } else if (ignoreReason) {
      preSkippedFiles.push({
        filePath: file.filename,
        reasonCode: 'ignored_lock_or_build',
        detail: `${ignoreReason} (patch omitted)`,
      });
      fetchedFiles.push({
        filename: file.filename,
        status: file.status,
        additions,
        deletions,
        hasPatch: false,
        skipReason: 'ignored_lock_or_build',
      });
    } else if (file.status === 'renamed' && additions === 0 && deletions === 0) {
      preSkippedFiles.push({
        filePath: file.filename,
        reasonCode: 'pure_rename_no_changes',
        detail: `Pure rename from ${file.previous_filename ?? file.filename}`,
      });
      fetchedFiles.push({
        filename: file.filename,
        status: file.status,
        additions,
        deletions,
        hasPatch: false,
        skipReason: 'pure_rename_no_changes',
      });
    } else if (additions === 0 && deletions === 0) {
      preSkippedFiles.push({
        filePath: file.filename,
        reasonCode: 'binary_file',
        detail: 'Binary or empty file without textual patch',
      });
      fetchedFiles.push({
        filename: file.filename,
        status: file.status,
        additions,
        deletions,
        hasPatch: false,
        skipReason: 'binary_file',
      });
    } else {
      preSkippedFiles.push({
        filePath: file.filename,
        reasonCode: additions + deletions > 1500 ? 'missing_patch_oversized' : 'missing_patch_unavailable',
        detail: `GitHub omitted patch (+${additions}/-${deletions})`,
      });
      fetchedFiles.push({
        filename: file.filename,
        status: file.status,
        additions,
        deletions,
        hasPatch: false,
        skipReason: 'missing_patch_unavailable',
      });
    }
  }

  return {
    source: sample.prNumber ? 'github_pr' : 'github_commit',
    title: sample.title,
    repoName: sample.repo,
    refLabel: sample.prNumber ? `PR #${sample.prNumber}` : snap.headSha.slice(0, 8),
    author: 'contributor',
    commitMessage: sample.commitMessage || sample.title,
    url: sample.url,
    baseSha: snap.baseSha || sample.baseSha,
    headSha: snap.headSha || sample.headSha,
    totalFilesInPr: snap.totalFiles,
    fetchedFiles,
    preSkippedFiles,
    contextProvider,
    diff: diffChunks.join('\n'),
  };
}
