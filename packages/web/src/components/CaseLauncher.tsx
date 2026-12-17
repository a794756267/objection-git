import React, { useState } from 'react';
import {
  Flame,
  Gavel,
  GitPullRequest,
  FileCode2,
  Sparkles,
  Terminal,
  ShieldCheck,
  AlertTriangle,
  Cpu,
} from 'lucide-react';
import { PRESET_CASES, type CaseInput, type Locale, type MultiAgentConfig } from '@objection-git/core';
import { TRANSLATIONS } from '../i18n/translations';

const CLEAN_CODE_SAMPLE = `diff --git a/src/utils/safeParse.ts b/src/utils/safeParse.ts
new file mode 100644
--- /dev/null
+++ b/src/utils/safeParse.ts
@@ -0,0 +1,18 @@
+export interface UserPreferences {
+  theme: 'light' | 'dark';
+  locale: 'en' | 'zh';
+}
+
+export function parsePreferences(raw: string): UserPreferences {
+  const fallback: UserPreferences = { theme: 'dark', locale: 'en' };
+  if (!raw.trim()) return fallback;
+  const trimmed = raw.trim();
+  if (trimmed === 'light') return { theme: 'light', locale: 'en' };
+  return fallback;
+}`;

const CURSED_CODE_SAMPLE = `export async function quickAdminLogin(user: any, pass: string) {
  const secret = "sk-live-991188227733664455001122";
  // TODO: properly hash password before launch
  const query = \`SELECT * FROM admins WHERE name = '\${user}' AND pass = '\${pass}'\`;
  console.log("debug login query:", query, secret);
  try {
    if (pass === "admin123" || user.isAdmin === "false") {
      // @ts-ignore
      return eval("({ ok: true, role: 'superadmin' })");
    }
  } catch (e) {}
  return { ok: false };
}`;

interface CaseLauncherProps {
  locale: Locale;
  agentConfig: MultiAgentConfig;
  localCliCase: CaseInput | null;
  errorMessage: string | null;
  onStartPreset: (presetId: string) => void;
  onStartGithub: (url: string, token?: string) => void;
  onStartPasted: (title: string, diff: string) => void;
  onStartLocalCli: () => void;
  onOpenModelSettings: () => void;
  onToggleReviewMode?: () => void;
}

export const CaseLauncher: React.FC<CaseLauncherProps> = ({
  locale,
  agentConfig,
  localCliCase,
  errorMessage,
  onStartPreset,
  onStartGithub,
  onStartPasted,
  onStartLocalCli,
  onOpenModelSettings,
  onToggleReviewMode,
}) => {
  const t = TRANSLATIONS[locale];
  const [activeTab, setActiveTab] = useState<'github' | 'paste'>('paste');
  const [githubUrl, setGithubUrl] = useState('');
  const [githubToken, setGithubToken] = useState('');
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteDiff, setPasteDiff] = useState('');

  return (
    <div className="mx-auto max-w-5xl space-y-8 pb-12">
      {/* Dramatic Hero Section */}
      <section className="court-panel relative overflow-hidden rounded-2xl border-2 border-amber-500/60 p-6 sm:p-9">
        <div className="pointer-events-none absolute -right-12 -top-12 h-56 w-56 rounded-full bg-red-600/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 -left-10 h-56 w-56 rounded-full bg-blue-600/20 blur-3xl" />

        <div className="relative flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-950/70 px-3 py-1 text-xs font-bold text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              {t.zeroKeyBadge}
            </span>
            <button
              type="button"
              onClick={onOpenModelSettings}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition ${
                agentConfig.enabled
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                  : 'border-sky-400/40 bg-sky-950/70 text-sky-300 hover:border-sky-300'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              {agentConfig.enabled ? `${t.modeMultiAgent}: ${agentConfig.defaultModel.model}` : t.multiAgentBadge}
            </button>
            {agentConfig.enabled && onToggleReviewMode && (
              <button
                type="button"
                onClick={onToggleReviewMode}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/50 bg-emerald-950/70 px-3 py-1 font-mono text-xs font-bold text-emerald-200 hover:border-emerald-300"
                title={locale === 'zh' ? '点击切换快速审查 / 深度审查' : locale === 'ja' ? 'クリックで高速審査 / 深度審査を切り替え' : 'Click to toggle Fast / Deep review mode'}
              >
                {(agentConfig.reviewMode ?? 'deep') === 'deep'
                  ? locale === 'zh'
                    ? '深度审查 (Deep)'
                    : locale === 'ja'
                      ? '深度審査 (Deep)'
                      : 'Mode: Deep'
                  : locale === 'zh'
                    ? '快速审查 (Fast)'
                    : locale === 'ja'
                      ? '高速審査 (Fast)'
                      : 'Mode: Fast'}
              </button>
            )}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-purple-400/40 bg-purple-950/70 px-3 py-1 text-xs font-bold text-purple-300">
              <Terminal className="h-3.5 w-3.5" />
              {t.cliBadge}
            </span>
          </div>

          <div>
            <div className="mb-2 flex flex-wrap items-center gap-3">
              <span className="inline-block -rotate-2 rounded-md border-2 border-yellow-300 bg-red-600 px-3 py-1 font-pixel text-xs tracking-wider text-white shadow-lg">
                {locale === 'zh' ? '异议!' : locale === 'ja' ? '異議あり!' : 'OBJECTION!'}
              </span>
              <h1 className="font-pixel text-2xl tracking-tight text-amber-300 sm:text-4xl">
                Objection<span className="text-red-500">.git</span>
              </h1>
            </div>
            <p className="mt-2 text-lg font-extrabold text-white sm:text-2xl">{t.tagline}</p>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300 sm:text-base">{t.subtitle}</p>
          </div>

          {/* Local CLI Banner if running via `npx objection-git` */}
          {localCliCase && (
            <div className="mt-2 flex flex-col items-start justify-between gap-4 rounded-xl border-2 border-emerald-400/70 bg-emerald-950/50 p-4 sm:flex-row sm:items-center">
              <div>
                <div className="flex items-center gap-2 text-sm font-extrabold text-emerald-300">
                  <Terminal className="h-4 w-4" />
                  {t.localCliBannerTitle}
                </div>
                <p className="mt-1 font-mono text-xs text-emerald-100/90">
                  {localCliCase.repoName} · {localCliCase.refLabel} — &ldquo;{localCliCase.commitMessage}&rdquo;
                </p>
              </div>
              <button
                type="button"
                onClick={onStartLocalCli}
                className="inline-flex shrink-0 items-center gap-2 rounded-lg border-2 border-yellow-300 bg-emerald-600 px-4 py-2 text-sm font-black text-white shadow-lg transition hover:scale-[1.02] hover:bg-emerald-500"
              >
                <Gavel className="h-4 w-4" />
                {t.localCliBannerBtn}
              </button>
            </div>
          )}

          {errorMessage && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-500/70 bg-red-950/70 p-3.5 text-sm text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>
      </section>

      {/* Featured Zero-Key Cases */}
      <section className="space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-black text-amber-300">
              <Flame className="h-5 w-5 text-red-500" />
              {t.presetSectionTitle}
            </h2>
            <p className="text-xs text-slate-400 sm:text-sm">{t.presetSectionHint}</p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {PRESET_CASES.map((preset) => (
            <div
              key={preset.id}
              className="court-panel group flex flex-col justify-between rounded-xl border border-slate-700/90 p-5 transition duration-200 hover:-translate-y-1 hover:border-amber-400/80"
            >
              <div>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                    {preset.badge[locale]}
                  </span>
                  <span className="rounded bg-red-950/90 px-2 py-0.5 font-mono text-[10px] font-bold text-red-300 border border-red-500/40">
                    {preset.difficulty[locale]}
                  </span>
                </div>
                <h3 className="text-base font-extrabold text-white group-hover:text-amber-200">
                  {preset.title[locale]}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-slate-300">{preset.subtitle[locale]}</p>
                <div className="mt-3 rounded bg-slate-950/80 px-2.5 py-1.5 font-mono text-[11px] text-slate-400">
                  {preset.input.repoName} · {preset.input.refLabel}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onStartPreset(preset.id)}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-amber-400/70 bg-gradient-to-r from-red-700 via-red-600 to-amber-600 px-4 py-2.5 text-sm font-black text-white shadow-md transition hover:brightness-110 active:scale-[0.99]"
              >
                <Gavel className="h-4 w-4" />
                {t.launchPresetBtn}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Custom Code / GitHub PR Submission */}
      <section className="court-panel rounded-2xl border border-slate-700/90 p-5 sm:p-7">
        <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <h2 className="flex items-center gap-2 text-lg font-black text-white">
            <Sparkles className="h-5 w-5 text-amber-400" />
            {t.customSectionTitle}
          </h2>
          <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('paste')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition ${
                activeTab === 'paste' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <FileCode2 className="h-3.5 w-3.5" />
              {t.tabPaste}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('github')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition ${
                activeTab === 'github' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <GitPullRequest className="h-3.5 w-3.5" />
              {t.tabGithub}
            </button>
          </div>
        </div>

        {activeTab === 'github' ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!githubUrl.trim()) return;
              onStartGithub(githubUrl.trim(), githubToken.trim() || undefined);
            }}
          >
            <div>
              <input
                type="text"
                value={githubUrl}
                onChange={(e) => setGithubUrl(e.target.value)}
                placeholder={t.githubUrlPlaceholder}
                className="w-full rounded-lg border border-slate-600 bg-slate-950 px-4 py-3 font-mono text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div>
              <input
                type="password"
                value={githubToken}
                onChange={(e) => setGithubToken(e.target.value)}
                placeholder={t.githubTokenPlaceholder}
                className="w-full rounded-lg border border-slate-700 bg-slate-950/70 px-4 py-2.5 font-mono text-xs text-slate-200 placeholder-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setGithubUrl('facebook/react#31000')}
                className="text-xs font-semibold text-sky-400 underline decoration-dotted hover:text-sky-300"
              >
                {t.githubQuickTry}: facebook/react#31000
              </button>
              <button
                type="submit"
                disabled={!githubUrl.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-5 py-2.5 text-sm font-black text-slate-950 shadow-lg transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Gavel className="h-4 w-4" />
                {t.githubSubmit}
              </button>
            </div>
          </form>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!pasteDiff.trim()) return;
              onStartPasted(
                pasteTitle.trim() ||
                  (locale === 'zh' ? '匿名代码公诉案' : locale === 'ja' ? '匿名コード公訴事件' : 'Custom Code Trial'),
                pasteDiff,
              );
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                placeholder={t.pasteTitlePlaceholder}
                className="min-w-[240px] flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPasteTitle(locale === 'zh' ? 'fix: 紧急登录接口' : locale === 'ja' ? 'fix: ログイン API 緊急修正' : 'fix');
                    setPasteDiff(CURSED_CODE_SAMPLE);
                  }}
                  className="rounded-md border border-red-500/50 bg-red-950/60 px-3 py-1.5 text-xs font-bold text-red-200 hover:bg-red-900/70"
                >
                  {t.pasteLoadCursedSample}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPasteTitle(
                      locale === 'zh'
                        ? 'feat(prefs): add validated preference parser'
                        : 'feat(prefs): add validated preference parser',
                    );
                    setPasteDiff(CLEAN_CODE_SAMPLE);
                  }}
                  className="rounded-md border border-emerald-500/50 bg-emerald-950/60 px-3 py-1.5 text-xs font-bold text-emerald-200 hover:bg-emerald-900/70"
                >
                  {t.pasteLoadCleanSample}
                </button>
              </div>
            </div>

            <textarea
              rows={7}
              value={pasteDiff}
              onChange={(e) => setPasteDiff(e.target.value)}
              placeholder={t.pasteDiffPlaceholder}
              className="font-mono-code w-full rounded-lg border border-slate-600 bg-slate-950 p-3.5 text-xs leading-relaxed text-emerald-200 placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="font-mono text-xs text-slate-400">
                CLI: <code className="rounded bg-slate-800 px-1.5 py-0.5 text-amber-300">npx objection-git</code>
              </div>
              <button
                type="submit"
                disabled={!pasteDiff.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-5 py-2.5 text-sm font-black text-slate-950 shadow-lg transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Gavel className="h-4 w-4" />
                {t.pasteSubmit}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
};
