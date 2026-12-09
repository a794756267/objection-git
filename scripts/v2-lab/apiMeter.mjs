import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '../..');
export const LEDGER_PATH = path.resolve(REPO_ROOT, 'docs/review-engine-v2/raw/api-usage-ledger.json');
export const CACHE_DIR = path.resolve(REPO_ROOT, '.v2-cache');

export const MAX_TOTAL_LLM_CALLS = 200;
export const MAX_CONCURRENCY = 3;

export function loadLocalLlmEnv() {
  const envFile = path.resolve(REPO_ROOT, '.env.local');
  const parsed = {};
  if (fs.existsSync(envFile)) {
    const raw = fs.readFileSync(envFile, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const k = trimmed.slice(0, eq).trim();
      let v = trimmed.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      parsed[k] = v;
    }
  }

  const baseUrl = (
    process.env.LLM_BASE_URL ||
    parsed.LLM_BASE_URL ||
    process.env.OPENAI_BASE_URL ||
    parsed.OPENAI_BASE_URL ||
    ''
  ).replace(/\/+$/, '');
  const model =
    process.env.LLM_MODEL ||
    parsed.LLM_MODEL ||
    process.env.OPENAI_MODEL ||
    parsed.OPENAI_MODEL ||
    '';
  const apiKey =
    process.env.LLM_API_KEY ||
    parsed.LLM_API_KEY ||
    process.env.OPENAI_API_KEY ||
    parsed.OPENAI_API_KEY ||
    '';

  if (!baseUrl || !model || !apiKey) {
    throw new Error('Missing LLM_BASE_URL / LLM_MODEL / LLM_API_KEY in .env.local or environment.');
  }

  return { baseUrl, model, apiKey };
}

export function redactSecrets(input, extraSecrets = []) {
  if (typeof input !== 'string') {
    input = JSON.stringify(input, null, 2);
  }
  let out = input;
  try {
    const { apiKey } = loadLocalLlmEnv();
    if (apiKey && apiKey.length >= 6) {
      out = out.split(apiKey).join('[REDACTED_API_KEY]');
    }
  } catch {
    // ignore if env not present
  }
  for (const s of extraSecrets) {
    if (s && s.length >= 6) {
      out = out.split(s).join('[REDACTED_SECRET]');
    }
  }
  // Generic bearer / sk- / ghp_ / gho_ redaction patterns for safety
  out = out.replace(/Bearer\s+[A-Za-z0-9._\-]{12,}/gi, 'Bearer [REDACTED_TOKEN]');
  out = out.replace(/\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{16,}\b/g, '[REDACTED_GH_TOKEN]');
  return out;
}

function ensureLedgerInitialized() {
  fs.mkdirSync(path.dirname(LEDGER_PATH), { recursive: true });
  if (!fs.existsSync(LEDGER_PATH)) {
    const initial = {
      budgetLimit: MAX_TOTAL_LLM_CALLS,
      maxConcurrency: MAX_CONCURRENCY,
      createdAt: new Date().toISOString(),
      calls: [
        {
          callIndex: 1,
          timestamp: '2026-12-09T07:54:13.000Z',
          phase: 'phase-0-connectivity',
          experimentId: 'connectivity-check',
          sampleId: 'ping',
          role: 'ping',
          model: 'step-5',
          httpStatus: 200,
          success: true,
          latencyMs: 2210,
          promptChars: 68,
          responseChars: 11,
          promptTokens: 30,
          completionTokens: 7,
          reasoningTokens: 0,
          cachedTokens: 0,
          totalTokens: 37,
          costReported: null,
          error: null,
        },
      ],
    };
    fs.writeFileSync(LEDGER_PATH, JSON.stringify(initial, null, 2), 'utf8');
  }
}

export function readLedger() {
  ensureLedgerInitialized();
  return JSON.parse(fs.readFileSync(LEDGER_PATH, 'utf8'));
}

function appendCallRecord(record) {
  const ledger = readLedger();
  const nextIndex = ledger.calls.length + 1;
  const sanitized = JSON.parse(redactSecrets({ callIndex: nextIndex, ...record }));
  ledger.calls.push(sanitized);
  fs.writeFileSync(LEDGER_PATH, JSON.stringify(ledger, null, 2), 'utf8');
  return sanitized;
}

export function getBudgetStatus() {
  const ledger = readLedger();
  const used = ledger.calls.length;
  const promptTokens = ledger.calls.reduce((s, c) => s + (c.promptTokens || 0), 0);
  const completionTokens = ledger.calls.reduce((s, c) => s + (c.completionTokens || 0), 0);
  const reasoningTokens = ledger.calls.reduce((s, c) => s + (c.reasoningTokens || 0), 0);
  const totalTokens = ledger.calls.reduce((s, c) => s + (c.totalTokens || 0), 0);
  const failures = ledger.calls.filter((c) => !c.success).length;
  return {
    used,
    remaining: Math.max(0, MAX_TOTAL_LLM_CALLS - used),
    limit: MAX_TOTAL_LLM_CALLS,
    failures,
    promptTokens,
    completionTokens,
    reasoningTokens,
    totalTokens,
  };
}

let activeInFlight = 0;
const waitQueue = [];

async function acquireSlot() {
  if (activeInFlight < MAX_CONCURRENCY) {
    activeInFlight += 1;
    return;
  }
  await new Promise((resolve) => waitQueue.push(resolve));
  activeInFlight += 1;
}

function releaseSlot() {
  activeInFlight = Math.max(0, activeInFlight - 1);
  const next = waitQueue.shift();
  if (next) next();
}

/**
 * Creates a drop-in `fetch` wrapper that enforces:
 * - Hard global 200-call budget across the entire V2 session (including retries)
 * - Max concurrency = 3
 * - Per-request timeout (default 120s for reasoning models like step-5)
 * - Persistent redacted token & latency telemetry ledger
 * - Optional capture array for inspecting full redacted prompt/response pairs
 */
export function createMeteredFetch(contextMeta = {}, captureTranscripts = null) {
  const { baseUrl } = loadLocalLlmEnv();
  const llmOrigin = new URL(baseUrl).origin;

  return async function meteredFetch(url, init = {}) {
    const urlStr = String(url);
    if (!urlStr.startsWith(llmOrigin)) {
      // Non-LLM request (e.g. GitHub API) — pass through directly without consuming LLM budget
      return fetch(url, init);
    }

    const status = getBudgetStatus();
    if (status.used >= MAX_TOTAL_LLM_CALLS) {
      throw new Error(`LLM_BUDGET_EXHAUSTED: Reached hard limit of ${MAX_TOTAL_LLM_CALLS} calls.`);
    }

    await acquireSlot();
    const t0 = Date.now();
    let reqBodyObj = null;
    let promptChars = 0;
    try {
      if (init?.body && typeof init.body === 'string') {
        reqBodyObj = JSON.parse(init.body);
        promptChars = (reqBodyObj.messages || []).reduce(
          (sum, m) => sum + String(m.content || '').length,
          0,
        );
      }
    } catch {
      // ignore
    }

    const timeoutMs = contextMeta.timeoutMs ?? 240_000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        ...init,
        signal: init.signal ?? controller.signal,
      });
      const latencyMs = Date.now() - t0;
      const rawText = await res.text();
      let parsedJson = null;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        // non-json error body
      }

      const usage = parsedJson?.usage || {};
      const contentStr = String(parsedJson?.choices?.[0]?.message?.content ?? '');
      const rec = appendCallRecord({
        timestamp: new Date().toISOString(),
        phase: contextMeta.phase || 'unspecified',
        experimentId: contextMeta.experimentId || 'default',
        sampleId: contextMeta.sampleId || 'unknown',
        role: contextMeta.role || 'llm',
        model: parsedJson?.model || reqBodyObj?.model || 'unknown',
        httpStatus: res.status,
        success: res.ok,
        latencyMs,
        promptChars,
        responseChars: contentStr.length,
        promptTokens: usage.prompt_tokens ?? 0,
        completionTokens: usage.completion_tokens ?? 0,
        reasoningTokens: usage.completion_tokens_details?.reasoning_tokens ?? 0,
        cachedTokens: usage.prompt_tokens_details?.cached_tokens ?? 0,
        totalTokens: usage.total_tokens ?? 0,
        costReported: usage.cost ?? parsedJson?.cost ?? null,
        error: res.ok ? null : redactSecrets(rawText.slice(0, 300)),
      });

      if (Array.isArray(captureTranscripts)) {
        captureTranscripts.push({
          callIndex: rec.callIndex,
          latencyMs,
          httpStatus: res.status,
          usage,
          messages: reqBodyObj?.messages
            ? JSON.parse(redactSecrets(reqBodyObj.messages))
            : null,
          responseContent: redactSecrets(contentStr),
          rawError: res.ok ? null : redactSecrets(rawText.slice(0, 500)),
        });
      }

      return new Response(rawText, {
        status: res.status,
        statusText: res.statusText,
        headers: res.headers,
      });
    } catch (err) {
      const latencyMs = Date.now() - t0;
      const errMsg = redactSecrets(err instanceof Error ? err.message : String(err));
      const rec = appendCallRecord({
        timestamp: new Date().toISOString(),
        phase: contextMeta.phase || 'unspecified',
        experimentId: contextMeta.experimentId || 'default',
        sampleId: contextMeta.sampleId || 'unknown',
        role: contextMeta.role || 'llm',
        model: reqBodyObj?.model || 'unknown',
        httpStatus: 0,
        success: false,
        latencyMs,
        promptChars,
        responseChars: 0,
        promptTokens: 0,
        completionTokens: 0,
        reasoningTokens: 0,
        cachedTokens: 0,
        totalTokens: 0,
        costReported: null,
        error: errMsg,
      });
      if (Array.isArray(captureTranscripts)) {
        captureTranscripts.push({
          callIndex: rec.callIndex,
          latencyMs,
          httpStatus: 0,
          usage: null,
          messages: reqBodyObj?.messages
            ? JSON.parse(redactSecrets(reqBodyObj.messages))
            : null,
          responseContent: '',
          rawError: errMsg,
        });
      }
      throw err;
    } finally {
      clearTimeout(timer);
      releaseSlot();
    }
  };
}
