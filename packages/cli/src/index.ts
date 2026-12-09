#!/usr/bin/env node
import {
  buildOfflineTrialScript,
  fetchGitHubCase,
  formatPrCommentMarkdown,
  runMultiAgentTrial,
  type MultiAgentConfig,
} from '@objection-git/core';
import { CLI_HELP_TEXT, parseCliArgs } from './args.js';
import { collectLocalGitCase } from './gitCollector.js';
import { startLocalCourtroomServer } from './server.js';
import { renderTerminalCourtroom } from './terminalCourt.js';

function resolveEnvLlmConfig(opts: ReturnType<typeof parseCliArgs>): MultiAgentConfig | null {
  if (!opts.llm) return null;
  const apiKey = process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || '';
  const baseUrl =
    process.env.LLM_BASE_URL || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
  const model = process.env.LLM_MODEL || process.env.OPENAI_MODEL || 'gpt-4o-mini';

  if (!apiKey && !baseUrl.includes('localhost') && !baseUrl.includes('127.0.0.1')) {
    throw new Error(
      'Missing LLM_API_KEY or OPENAI_API_KEY environment variable for --llm mode (or omit --llm for zero-key offline mode).',
    );
  }

  return {
    enabled: true,
    reviewMode: opts.mode,
    maxApiCalls: opts.maxCalls,
    maxConcurrency: 3,
    perRoleOverride: false,
    defaultModel: {
      provider: 'openai-compatible',
      baseUrl,
      apiKey,
      model,
    },
  };
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));

  if (opts.help) {
    console.log(CLI_HELP_TEXT.trim());
    return;
  }

  if (opts.version) {
    console.log('objection-git v2.0.0');
    return;
  }

  const caseInput = opts.pr
    ? await fetchGitHubCase(opts.pr, { githubToken: process.env.GITHUB_TOKEN })
    : collectLocalGitCase({
        cwd: opts.cwd,
        staged: opts.staged,
        commit: opts.commit,
        range: opts.range,
      });

  if (opts.ci || opts.markdown) {
    const llmCfg = resolveEnvLlmConfig(opts);
    const script = llmCfg
      ? await runMultiAgentTrial(caseInput, opts.lang, llmCfg)
      : buildOfflineTrialScript(caseInput, opts.lang);

    if (opts.markdown) {
      console.log(formatPrCommentMarkdown(script));
    } else {
      console.log(renderTerminalCourtroom(script));
    }

    if (opts.failOnGuilty && script.verdict.verdict === 'GUILTY') {
      process.exitCode = 1;
    }
    return;
  }

  const { url } = await startLocalCourtroomServer({
    caseInput,
    port: opts.port,
    noOpen: opts.noOpen,
  });

  console.log(`\n⚖️  Objection.git V2 pixel courtroom is live at: ${url}`);
  console.log(`   Target: ${caseInput.repoName} · ${caseInput.refLabel}`);
  console.log('   Press Ctrl+C to adjourn court.\n');
}

main().catch((err) => {
  console.error(`\n❌ Objection.git failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
