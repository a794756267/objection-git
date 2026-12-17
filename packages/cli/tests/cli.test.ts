import { describe, expect, it } from 'vitest';
import { buildOfflineTrialScript } from '@objection-git/core';
import { parseCliArgs } from '../src/args.js';
import { renderTerminalCourtroom } from '../src/terminalCourt.js';
import { startLocalCourtroomServer } from '../src/server.js';

describe('CLI args & terminal courtroom', () => {
  it('parses CLI flags accurately', () => {
    const opts = parseCliArgs([
      '--staged',
      '--ci',
      '--fail-on-guilty',
      '--lang',
      'zh',
      '--port',
      '4555',
      '--no-open',
    ]);

    expect(opts.staged).toBe(true);
    expect(opts.ci).toBe(true);
    expect(opts.failOnGuilty).toBe(true);
    expect(opts.lang).toBe('zh');
    expect(opts.port).toBe(4555);
    expect(opts.noOpen).toBe(true);

    const jaOpts = parseCliArgs(['--lang', 'ja_JP']);
    expect(jaOpts.lang).toBe('ja');
  });

  it('renders readable ANSI terminal verdict output in all locales', () => {
    const script = buildOfflineTrialScript(
      {
        source: 'local_git',
        title: 'hotfix',
        repoName: 'demo-repo',
        refLabel: 'main',
        author: 'alice',
        commitMessage: 'fix',
        diff: 'try { run(); } catch (e) {}',
      },
      'zh',
    );

    const output = renderTerminalCourtroom(script);
    expect(output).toContain('OBJECTION.GIT');
    expect(output).toContain('demo-repo');
    expect(output).toContain('有 罪');

    const jaScript = buildOfflineTrialScript(
      {
        source: 'local_git',
        title: 'hotfix',
        repoName: 'demo-repo',
        refLabel: 'main',
        author: 'alice',
        commitMessage: 'fix',
        diff: 'try { run(); } catch (e) {}',
      },
      'ja',
    );

    const jaOutput = renderTerminalCourtroom(jaScript);
    expect(jaOutput).toContain('OBJECTION.GIT');
    expect(jaOutput).toContain('有罪 (GUILTY)');
  });

  it('serves local case metadata and blocks unsafe SSRF proxy targets', async () => {
    const srv = await startLocalCourtroomServer({
      caseInput: {
        source: 'local_git',
        title: 'test local case',
        repoName: 'objection-git',
        refLabel: 'main',
        author: 'tester',
        commitMessage: 'feat: clean change',
        diff: 'export const ok = true;',
      },
      port: 43123,
      noOpen: true,
    });

    try {
      const localRes = await fetch(`${srv.url}/api/local-case`);
      expect(localRes.status).toBe(200);
      const payload = (await localRes.json()) as { caseInput: { repoName: string }; proxyUrl: string };
      expect(payload.caseInput.repoName).toBe('objection-git');
      expect(payload.proxyUrl).toBe('/api/llm-proxy');

      // Ensure SSRF guard blocks non-HTTPS internal IP addresses
      const blockedRes = await fetch(`${srv.url}/api/llm-proxy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          config: { provider: 'openai-compatible', baseUrl: 'http://169.254.169.254/latest', apiKey: '', model: 'x' },
          messages: [{ role: 'user', content: 'hi' }],
        }),
      });
      expect(blockedRes.status).toBe(400);
    } finally {
      await srv.close();
    }
  });
});
