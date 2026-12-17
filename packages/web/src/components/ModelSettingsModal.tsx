import React, { useEffect, useState } from 'react';
import { Cpu, Gauge, Layers, Lock, Swords, X } from 'lucide-react';
import type {
  LLMProviderType,
  Locale,
  MultiAgentConfig,
  ReviewMode,
  RoleModelConfig,
} from '@objection-git/core';
import { TRANSLATIONS } from '../i18n/translations';

interface ModelSettingsModalProps {
  open: boolean;
  config: MultiAgentConfig;
  locale: Locale;
  onSave: (next: MultiAgentConfig) => void;
  onClose: () => void;
}

const PROVIDER_PRESETS: Array<{
  label: string;
  provider: LLMProviderType;
  baseUrl: string;
  model: string;
}> = [
  { label: 'OpenAI', provider: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { label: 'DeepSeek', provider: 'openai-compatible', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: 'Anthropic', provider: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-5' },
  {
    label: 'Google Gemini',
    provider: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.5-flash',
  },
  { label: 'OpenRouter', provider: 'openai-compatible', baseUrl: 'https://openrouter.ai/api/v1', model: 'anthropic/claude-sonnet-4' },
  { label: 'Local Ollama', provider: 'ollama', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5-coder:7b' },
];

const RoleFields: React.FC<{
  title: string;
  value: RoleModelConfig;
  locale: Locale;
  onChange: (next: RoleModelConfig) => void;
}> = ({ title, value, locale, onChange }) => {
  const t = TRANSLATIONS[locale];
  return (
    <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-black text-amber-300">{title}</span>
        <div className="flex flex-wrap gap-1.5">
          {PROVIDER_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() =>
                onChange({
                  ...value,
                  provider: p.provider,
                  baseUrl: p.baseUrl,
                  model: p.model,
                })
              }
              className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-slate-300 hover:border-amber-400 hover:text-amber-200"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="text-[11px] font-bold text-slate-400">{t.providerLabel}</span>
          <select
            value={value.provider}
            onChange={(e) => onChange({ ...value, provider: e.target.value as LLMProviderType })}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
          >
            <option value="openai-compatible">OpenAI-Compatible (OpenAI / DeepSeek / OpenRouter)</option>
            <option value="anthropic">Anthropic Messages API</option>
            <option value="gemini">Google Gemini REST API</option>
            <option value="ollama">Local Ollama (/v1)</option>
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] font-bold text-slate-400">{t.modelLabel}</span>
          <input
            type="text"
            value={value.model}
            onChange={(e) => onChange({ ...value, model: e.target.value })}
            placeholder="e.g. deepseek-chat / claude-sonnet-4-5"
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white focus:border-amber-400 focus:outline-none"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] font-bold text-slate-400">{t.baseUrlLabel}</span>
          <input
            type="text"
            value={value.baseUrl}
            onChange={(e) => onChange({ ...value, baseUrl: e.target.value })}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white focus:border-amber-400 focus:outline-none"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] font-bold text-slate-400">{t.apiKeyLabel}</span>
          <input
            type="password"
            value={value.apiKey}
            onChange={(e) => onChange({ ...value, apiKey: e.target.value })}
            placeholder="sk-..."
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white focus:border-amber-400 focus:outline-none"
          />
        </label>
      </div>
    </div>
  );
};

export const ModelSettingsModal: React.FC<ModelSettingsModalProps> = ({
  open,
  config,
  locale,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState<MultiAgentConfig>(config);
  useEffect(() => {
    setDraft(config);
  }, [config, open]);

  if (!open) return null;
  const t = TRANSLATIONS[locale];
  const isZh = locale === 'zh';
  const currentMode: ReviewMode = draft.reviewMode ?? 'deep';

  const ensureRole = (roleCfg?: RoleModelConfig): RoleModelConfig => roleCfg ?? { ...draft.defaultModel };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs" onClick={onClose}>
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border-2 border-amber-500/70 bg-slate-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2 text-base font-black text-amber-300">
            <Cpu className="h-5 w-5" />
            {t.agentSettingsTitle}
          </div>
          <button
            type="button"
            aria-label={locale === 'zh' ? '关闭配置窗口' : locale === 'ja' ? '設定ウィンドウを閉じる' : 'Close settings modal'}
            onClick={onClose}
            className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:border-amber-400"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          <p className="text-xs leading-relaxed text-slate-300">{t.agentSettingsDesc}</p>

          {/* Toggle Live LLM Mode */}
          <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-slate-700 bg-slate-900/70 p-4">
            <div>
              <div className="text-sm font-extrabold text-white">{t.enableLlmLabel}</div>
              <div className="text-xs text-slate-400">{t.enableLlmHint}</div>
            </div>
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
              className="h-5 w-5 accent-amber-400"
            />
          </label>

          {draft.enabled && (
            <>
              {/* V2 Fast vs Deep Review Mode & API Budget */}
              <div className="rounded-xl border border-sky-500/40 bg-sky-950/20 p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-black text-sky-300">
                  <Layers className="h-4 w-4" />
                  {isZh ? 'V2 审查深度与预算控制' : locale === 'ja' ? 'V2 審査の深さと予算の制御' : 'V2 Review Depth & Budget Guard'}
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        reviewMode: 'fast',
                        maxApiCalls: draft.maxApiCalls && draft.maxApiCalls <= 6 ? draft.maxApiCalls : 4,
                      })
                    }
                    className={`rounded-lg border p-3 text-left transition ${
                      currentMode === 'fast'
                        ? 'border-amber-400 bg-amber-500/15 text-white'
                        : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-300">
                      <Gauge className="h-3.5 w-3.5" />
                      {isZh ? '快速审查 (Fast Mode)' : locale === 'ja' ? '高速審査 (Fast Mode)' : 'Fast Review'}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {isZh
                        ? '面向小型 PR 与低延迟体验：高风险分块优先，最少 API 调用与等待时间。'
                        : locale === 'ja'
                          ? '小さな PR 向けの低遅延・低コスト：リスクの高いチャンクを優先し、API 呼び出しと待ち時間を最小化します。'
                          : 'Low latency & cost for small PRs: prioritizes top-risk chunks with minimal calls.'}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        reviewMode: 'deep',
                        maxApiCalls: draft.maxApiCalls && draft.maxApiCalls >= 8 ? draft.maxApiCalls : 12,
                      })
                    }
                    className={`rounded-lg border p-3 text-left transition ${
                      currentMode === 'deep'
                        ? 'border-emerald-400 bg-emerald-500/15 text-white'
                        : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-300">
                      <Layers className="h-3.5 w-3.5" />
                      {isZh ? '深度审查 (Deep Mode · 推荐)' : locale === 'ja' ? '深度審査 (Deep Mode · 推奨)' : 'Deep Review (Recommended)'}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {isZh
                        ? '面向真实工程 PR：全量分块覆盖、按需读取源码上下文、辩方证据核验与法官裁决。'
                        : locale === 'ja'
                          ? '実際の開発 PR 向け：全チャンクの diff をカバーし、必要に応じてリポジトリの文脈を読み、弁護側の証拠検証と裁判官の裁決まで行います。'
                          : 'Full multi-chunk diff coverage, on-demand repo context lookup, and Defense verification.'}
                    </p>
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 pt-1">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold text-slate-400">
                      {isZh ? '单次审查最大 API 调用上限' : locale === 'ja' ? '1 回の審査あたりの最大 API 呼び出し数' : 'Max API Calls per Review'}
                    </span>
                    <input
                      type="number"
                      min={2}
                      max={40}
                      value={draft.maxApiCalls ?? (currentMode === 'fast' ? 4 : 12)}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          maxApiCalls: Math.max(2, Math.min(40, Number(e.target.value) || 12)),
                        })
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white focus:border-amber-400 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold text-slate-400">
                      {isZh ? '最大并发请求数 (1–3)' : locale === 'ja' ? '最大同時リクエスト数 (1〜3)' : 'Max Concurrent Requests (1–3)'}
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={3}
                      value={draft.maxConcurrency ?? 3}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          maxConcurrency: Math.max(1, Math.min(3, Number(e.target.value) || 3)),
                        })
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white focus:border-amber-400 focus:outline-none"
                    />
                  </label>
                </div>
              </div>

              <RoleFields
                title={
                  isZh
                    ? '默认法庭模型（所有角色共享）'
                    : locale === 'ja'
                      ? 'デフォルトの法廷モデル (全役割で共有)'
                      : 'Default Courtroom Model'
                }
                value={draft.defaultModel}
                locale={locale}
                onChange={(defaultModel) => setDraft({ ...draft, defaultModel })}
              />

              {/* Multi-Model Clash Mode */}
              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-amber-500/40 bg-amber-950/20 p-4">
                <div className="flex items-start gap-2.5">
                  <Swords className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  <div>
                    <div className="text-sm font-extrabold text-amber-200">{t.perRoleClashLabel}</div>
                    <div className="text-xs text-slate-400">{t.perRoleClashHint}</div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={draft.perRoleOverride}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      perRoleOverride: e.target.checked,
                      prosecutorModel: draft.prosecutorModel ?? { ...draft.defaultModel },
                      defenseModel: draft.defenseModel ?? { ...draft.defaultModel },
                      judgeModel: draft.judgeModel ?? { ...draft.defaultModel },
                    })
                  }
                  className="h-5 w-5 accent-amber-400"
                />
              </label>

              {draft.perRoleOverride && (
                <div className="space-y-3">
                  <RoleFields
                    title={t.prosecutorRole}
                    value={ensureRole(draft.prosecutorModel)}
                    locale={locale}
                    onChange={(prosecutorModel) => setDraft({ ...draft, prosecutorModel })}
                  />
                  <RoleFields
                    title={t.defenseRole}
                    value={ensureRole(draft.defenseModel)}
                    locale={locale}
                    onChange={(defenseModel) => setDraft({ ...draft, defenseModel })}
                  />
                  <RoleFields
                    title={t.judgeRole}
                    value={ensureRole(draft.judgeModel)}
                    locale={locale}
                    onChange={(judgeModel) => setDraft({ ...draft, judgeModel })}
                  />
                </div>
              )}
            </>
          )}

          <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/50 px-3.5 py-2.5 text-[11px] text-slate-400">
            <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span>{t.privacyNote}</span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-800 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-bold text-slate-300 hover:border-slate-500"
          >
            {t.cancelBtn}
          </button>
          <button
            type="button"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
            className="rounded-lg bg-amber-400 px-5 py-2 text-xs font-black text-slate-950 hover:bg-amber-300"
          >
            {t.saveSettingsBtn}
          </button>
        </div>
      </div>
    </div>
  );
};
