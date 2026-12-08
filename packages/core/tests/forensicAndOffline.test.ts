import { describe, expect, it } from 'vitest';
import {
  buildOfflineTrialScript,
  buildShieldsBadgeUrl,
  formatPrCommentMarkdown,
  loadPresetTrial,
  parseUnifiedDiff,
  PRESET_CASES,
  runForensicAnalysis,
} from '@objection-git/core';

describe('forensicRules & offlineEngine', () => {
  it('flags critical security & reliability violations with exact file locations', () => {
    const cursedDiff = `diff --git a/src/pay.ts b/src/pay.ts
--- a/src/pay.ts
+++ b/src/pay.ts
@@ -1,2 +1,11 @@
+const apiKey = "sk-live-123456789012345678901234";
+const sql = \`SELECT * FROM orders WHERE id = '\${orderId}'\`;
+try {
+  eval(userExpr);
+} catch (err) {}`;

    const parsed = parseUnifiedDiff(cursedDiff);
    const evidence = runForensicAnalysis(parsed, { commitMessage: 'fix' }, 'en');
    const ruleIds = evidence.map((e) => e.ruleId);

    expect(ruleIds).toContain('hardcoded-secret');
    expect(ruleIds).toContain('sql-injection');
    expect(ruleIds).toContain('eval-exec');
    expect(ruleIds).toContain('empty-catch');
    expect(ruleIds).toContain('vibe-commit-msg');
    expect(evidence[0].id).toBe('EX-01');
  });

  it('triggers NOT GUILTY plot twist when code is genuinely clean', () => {
    const cleanDiff = `diff --git a/src/math.ts b/src/math.ts
new file mode 100644
--- /dev/null
+++ b/src/math.ts
@@ -0,0 +1,5 @@
+export function clamp(value: number, min: number, max: number): number {
+  if (value < min) return min;
+  if (value > max) return max;
+  return value;
+}`;

    const script = buildOfflineTrialScript(
      {
        source: 'pasted_diff',
        title: 'feat(math): add clamp helper',
        commitMessage: 'feat(math): add clamp helper',
        diff: cleanDiff,
      },
      'zh',
    );

    expect(script.evidence).toHaveLength(0);
    expect(script.verdict.verdict).toBe('NOT_GUILTY');
    expect(script.verdict.integrityScore).toBe(100);
    expect(script.verdict.grade).toBe('S');
    expect(script.beats.some((b) => b.cutIn === 'NOT_GUILTY')).toBe(true);
  });

  it('does not falsely flag security keywords mentioned inside Markdown documentation files', () => {
    const docsDiff = `diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -1,2 +1,4 @@
+# Security Guide
+Never write \`eval(input)\` or \`catch (e) {}\` in production!`;

    const parsed = parseUnifiedDiff(docsDiff);
    const evidence = runForensicAnalysis(parsed, { commitMessage: 'docs: add security notes' }, 'en');
    expect(evidence).toHaveLength(0);
  });

  it('loads all built-in preset cases in English, Chinese and Japanese and formats PR Markdown + Badges', () => {
    for (const preset of PRESET_CASES) {
      for (const locale of ['en', 'zh', 'ja'] as const) {
        const script = loadPresetTrial(preset.id, locale);
        expect(script.evidence.length).toBeGreaterThanOrEqual(2);
        expect(script.beats.length).toBeGreaterThanOrEqual(6);
        expect(script.verdict.verdict).toBe('GUILTY');

        const md = formatPrCommentMarkdown(script);
        expect(md).toContain(script.verdict.caseNumber);
        const badge = buildShieldsBadgeUrl(script);
        expect(badge).toContain('img.shields.io/badge/Objection.git-');
      }
    }
  });

  it('produces a fully Japanese courtroom script (Ace Attorney-style copy) for ja locale', () => {
    const cursedDiff = `diff --git a/src/pay.ts b/src/pay.ts
--- a/src/pay.ts
+++ b/src/pay.ts
@@ -1,2 +1,6 @@
+const apiKey = "sk-live-123456789012345678901234";
+try {
+  eval(userExpr);
+} catch (err) {}`;

    const script = buildOfflineTrialScript(
      {
        source: 'pasted_diff',
        title: 'テスト事件',
        commitMessage: 'fix',
        diff: cursedDiff,
      },
      'ja',
    );

    expect(script.locale).toBe('ja');
    // Every localized rule copy field must be rendered in Japanese
    for (const item of script.evidence) {
      expect(item.title).not.toBe('');
      expect(item.remediation).not.toBe('');
    }
    expect(script.evidence.map((e) => e.title)).toContain('機密情報ハードコード罪（一等）');
    expect(script.beats.some((b) => b.text.includes('異議あり'))).toBe(true);
    expect(script.verdict.judgeClosing).toContain('閉廷');
  });
});
