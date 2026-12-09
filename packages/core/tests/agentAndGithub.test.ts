import { describe, expect, it } from 'vitest';
import {
  extractJsonObject,
  parseGitHubUrl,
  runMultiAgentTrial,
  type MultiAgentConfig,
} from '@objection-git/core';

describe('githubFetcher URL parsing', () => {
  it('parses full PR, commit URLs, and shorthand formats', () => {
    expect(parseGitHubUrl('https://github.com/vercel/next.js/pull/12345')).toMatchObject({
      type: 'pr',
      owner: 'vercel',
      repo: 'next.js',
      pullNumber: 12345,
    });

    expect(parseGitHubUrl('facebook/react#99')).toMatchObject({
      type: 'pr',
      owner: 'facebook',
      repo: 'react',
      pullNumber: 99,
    });

    expect(parseGitHubUrl('https://github.com/torvalds/linux/commit/abcdef123456')).toMatchObject({
      type: 'commit',
      owner: 'torvalds',
      repo: 'linux',
      sha: 'abcdef123456',
    });

    expect(parseGitHubUrl('not-a-valid-github-link')).toBeNull();
  });
});

describe('agentEngine', () => {
  it('extracts JSON wrapped in markdown code fences', () => {
    const raw = 'Sure! Here is the JSON:\n```json\n{"verdict":"GUILTY","score":20}\n```';
    expect(extractJsonObject<{ verdict: string; score: number }>(raw)).toEqual({
      verdict: 'GUILTY',
      score: 20,
    });
  });

  it('orchestrates 4-stage Multi-Agent LLM clash with distinct per-role models', async () => {
    const calledModels: string[] = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
      calledModels.push(body.model ?? 'unknown');

      let content = '';
      if (calledModels.length === 1) {
        content = JSON.stringify({
          openingStatement: 'The prosecution will prove this diff is hazardous.',
          accusations: [
            {
              evidenceId: 'EX-01',
              title: 'Silent Catch Sabotage',
              filePath: 'src/pay.ts',
              lineStart: 3,
              severity: 'critical',
              speech: 'You swallowed the error silently!',
              shout: 'OBJECTION',
            },
          ],
          signatureQuote: 'An empty catch block is a crime scene.',
        });
      } else if (calledModels.length === 2) {
        content = JSON.stringify({
          witnessExcuse: 'It passed locally!',
          rebuttals: [
            {
              targetTitle: 'Silent Catch Sabotage',
              speech: 'Zero crashes if zero errors escape!',
              isValidDefense: false,
              shout: 'TAKE_THAT',
            },
          ],
          signatureQuote: 'Resilience through denial!',
        });
      } else {
        content = JSON.stringify({
          verdict: 'GUILTY',
          integrityScore: 28,
          grade: 'F',
          closingSpeech: 'Guilty on all counts! Fix the catch block immediately.',
          remediationOrder: ['Log and rethrow the payment error in src/pay.ts:3'],
        });
      }

      return new Response(
        JSON.stringify({ choices: [{ message: { content } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const config: MultiAgentConfig = {
      enabled: true,
      perRoleOverride: true,
      defaultModel: { provider: 'openai-compatible', baseUrl: 'https://api.example.com/v1', apiKey: 'test', model: 'default-m' },
      prosecutorModel: { provider: 'openai-compatible', baseUrl: 'https://api.example.com/v1', apiKey: 'test', model: 'claude-prosecutor' },
      defenseModel: { provider: 'openai-compatible', baseUrl: 'https://api.example.com/v1', apiKey: 'test', model: 'deepseek-defense' },
      judgeModel: { provider: 'openai-compatible', baseUrl: 'https://api.example.com/v1', apiKey: 'test', model: 'gemini-judge' },
    };

    const script = await runMultiAgentTrial(
      {
        source: 'pasted_diff',
        title: 'hotfix',
        diff: 'try { charge(); } catch (e) {}',
      },
      'en',
      config,
      { fetchImpl: mockFetch },
    );

    expect(calledModels).toEqual(['claude-prosecutor', 'deepseek-defense', 'gemini-judge']);
    expect(script.engineMode).toBe('multi_agent_llm');
    expect(script.verdict.verdict).toBe('GUILTY');
    // V2 deterministic canonical score: 1 confirmed critical charge => 100 - 26 = 74 (GUILTY due to confirmed critical)
    expect(script.verdict.integrityScore).toBe(74);
    expect(script.agentTrace.every((s) => s.status === 'done')).toBe(true);
  });

  it('gracefully falls back to offline forensic engine when LLM request fails', async () => {
    const failingFetch: typeof fetch = async () => new Response('Upstream error', { status: 500 });
    const config: MultiAgentConfig = {
      enabled: true,
      perRoleOverride: false,
      defaultModel: { provider: 'openai-compatible', baseUrl: 'https://api.example.com/v1', apiKey: 'bad', model: 'gpt-4o-mini' },
    };

    const script = await runMultiAgentTrial(
      {
        source: 'pasted_diff',
        title: 'fix',
        diff: 'try { a(); } catch (e) {}',
      },
      'en',
      config,
      { fetchImpl: failingFetch },
    );

    expect(script.engineMode).toBe('offline_forensic');
    expect(script.agentTrace.some((t) => t.status === 'fallback')).toBe(true);
    expect(script.beats.length).toBeGreaterThan(3);
  });
});
