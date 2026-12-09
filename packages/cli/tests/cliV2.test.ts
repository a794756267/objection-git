import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCliArgs } from '../src/args.js';
import { createLocalGitContextProvider } from '../src/gitCollector.js';
import { renderTerminalCourtroom } from '../src/terminalCourt.js';
import { buildOfflineTrialScript } from '@objection-git/core';

describe('CLI V2 options, local safe context & terminal rendering', () => {
  it('parses --llm, --mode, and --max-calls flags cleanly', () => {
    const opts = parseCliArgs(['--pr', 'owner/repo#4', '--ci', '--llm', '--mode', 'fast', '--max-calls', '6']);
    expect(opts.pr).toBe('owner/repo#4');
    expect(opts.ci).toBe(true);
    expect(opts.llm).toBe(true);
    expect(opts.mode).toBe('fast');
    expect(opts.maxCalls).toBe(6);
  });

  it('blocks sensitive files and path traversal in createLocalGitContextProvider', async () => {
    const repoRoot = path.resolve(import.meta.dirname, '../../..');
    const provider = createLocalGitContextProvider({
      topLevel: repoRoot,
      preferWorkingTree: true,
    });

    expect(await provider.readFile({ filePath: '.env.local' })).toBeNull();
    expect(await provider.readFile({ filePath: '../outside.txt' })).toBeNull();
    const safeRead = await provider.readFile({
      filePath: 'package.json',
      lineStart: 1,
      lineEnd: 10,
    });
    expect(safeRead).not.toBeNull();
    expect(safeRead?.content).toContain('objection-git');
  });

  it('renders coverage status consistently in terminal output', () => {
    const script = buildOfflineTrialScript(
      {
        source: 'pasted_diff',
        title: 'clean helper',
        diff: `diff --git a/src/ok.ts b/src/ok.ts\n--- a/src/ok.ts\n+++ b/src/ok.ts\n@@ -1,1 +1,2 @@\n export const a = 1;\n+export const b = 2;`,
      },
      'en',
    );
    const out = renderTerminalCourtroom(script);
    expect(out).toContain('Coverage');
    expect(out).toContain('COMPLETE');
    expect(out).toContain('NOT GUILTY');
  });
});
