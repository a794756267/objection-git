import React, { useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  HelpCircle,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import type {
  EvidenceItem,
  EvidenceSeverity,
  HumanFindingOverride,
  Locale,
} from '@objection-git/core';
import { TRANSLATIONS } from '../i18n/translations';

interface EvidenceDrawerProps {
  open: boolean;
  evidence: EvidenceItem[];
  allFindings?: EvidenceItem[];
  humanOverrides?: Record<string, HumanFindingOverride>;
  canReReviewWithLlm?: boolean;
  reReviewingId?: string | null;
  highlightedId?: string;
  locale: Locale;
  onUpdateOverride?: (
    findingId: string,
    override: Omit<HumanFindingOverride, 'findingId' | 'updatedAt'> | null,
  ) => void;
  onReReviewFinding?: (findingId: string) => void;
  onClose: () => void;
}

export const EvidenceDrawer: React.FC<EvidenceDrawerProps> = ({
  open,
  evidence,
  allFindings,
  humanOverrides = {},
  canReReviewWithLlm = false,
  reReviewingId = null,
  highlightedId,
  locale,
  onUpdateOverride,
  onReReviewFinding,
  onClose,
}) => {
  const [tab, setTab] = useState<'active' | 'all'>('active');
  if (!open) return null;
  const t = TRANSLATIONS[locale];
  const isZh = locale === 'zh';

  const fullList = allFindings && allFindings.length > 0 ? allFindings : evidence;
  const displayedList = tab === 'active' ? evidence : fullList;
  const rejectedTotal = fullList.filter((f) => f.verificationStatus === 'rejected').length;

  const renderStatusBadge = (status?: EvidenceItem['verificationStatus']) => {
    const st = status ?? 'confirmed';
    if (st === 'confirmed') {
      return (
        <span className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-950/70 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
          <CheckCircle2 className="h-3 w-3" />
          {isZh ? '已确认 (Confirmed)' : locale === 'ja' ? '確定 (Confirmed)' : 'Confirmed'}
        </span>
      );
    }
    if (st === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1 rounded border border-slate-600 bg-slate-800 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-300">
          <XCircle className="h-3 w-3 text-rose-400" />
          {isZh ? '已驳回 (Rejected FP)' : locale === 'ja' ? '棄却 (Rejected FP)' : 'Rejected FP'}
        </span>
      );
    }
    if (st === 'uncertain') {
      return (
        <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-950/70 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-200">
          <HelpCircle className="h-3 w-3" />
          {isZh ? '证据待补充 (Uncertain)' : locale === 'ja' ? '証拠待ち (Uncertain)' : 'Uncertain'}
        </span>
      );
    }
    return (
      <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-400">
        {st}
      </span>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs" onClick={onClose}>
      <div
        className="flex h-full w-full max-w-2xl flex-col border-l-2 border-amber-500/60 bg-slate-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <div className="flex items-center gap-2 text-base font-black text-amber-300">
              <Briefcase className="h-5 w-5" />
              {t.evidenceDrawerTitle} ({evidence.length})
            </div>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {isZh
                ? '可逐条采纳、驳回、调整严重度或发起重审（幂等计算，不会重复刷分）'
                : locale === 'ja'
                  ? '1 件ずつ採用・棄却・深刻度の変更・再審査ができます（冪等な計算なので、スコアが二重に減ることはありません）'
                  : 'Idempotent Human-in-the-Loop controls: accept, dismiss FPs, adjust severity, or re-verify'}
            </p>
          </div>
          <button
            type="button"
            aria-label={locale === 'zh' ? '关闭证物袋' : locale === 'ja' ? '証拠品ロッカーを閉じる' : 'Close Evidence Locker'}
            onClick={onClose}
            className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:border-amber-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Active vs All Audit Ledger Filter */}
        {fullList.length > evidence.length || rejectedTotal > 0 ? (
          <div className="flex items-center gap-2 border-b border-slate-800/80 bg-slate-900/50 px-5 py-2.5 text-xs">
            <button
              type="button"
              onClick={() => setTab('active')}
              className={`rounded-md px-3 py-1 font-bold transition ${
                tab === 'active'
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              {isZh ? `有效证物 (${evidence.length})` : locale === 'ja' ? `有効な証拠品 (${evidence.length})` : `Active Findings (${evidence.length})`}
            </button>
            <button
              type="button"
              onClick={() => setTab('all')}
              className={`rounded-md px-3 py-1 font-bold transition ${
                tab === 'all'
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              {isZh
                ? `完整审计台账 (${fullList.length} · 含已驳回 ${rejectedTotal})`
                : locale === 'ja'
                  ? `監査台帳 全体 (${fullList.length} · 棄却済み ${rejectedTotal})`
                  : `Full Audit Ledger (${fullList.length} · ${rejectedTotal} rejected)`}
            </button>
          </div>
        ) : null}

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {displayedList.length === 0 ? (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-6 text-center text-sm text-emerald-200">
              {t.evidenceEmpty}
            </div>
          ) : (
            displayedList.map((item) => {
              const isHighlighted = item.id === highlightedId;
              const currentOverride = humanOverrides[item.id];
              const badgeCls =
                item.severity === 'critical'
                  ? 'bg-red-600 text-white'
                  : item.severity === 'major'
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-sky-500 text-slate-950';

              return (
                <div
                  key={item.id}
                  className={`rounded-xl border p-4 transition ${
                    isHighlighted
                      ? 'border-amber-400 bg-amber-950/20 shadow-[0_0_24px_rgba(251,191,36,0.2)]'
                      : item.verificationStatus === 'rejected'
                        ? 'border-slate-800 bg-slate-950/60 opacity-80'
                        : 'border-slate-800 bg-slate-900/70'
                  }`}
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs font-black text-amber-300">
                        {item.id}
                      </span>
                      <span className={`rounded px-2 py-0.5 font-mono text-[10px] font-black uppercase ${badgeCls}`}>
                        {isZh
                          ? item.severity === 'critical'
                            ? '高危'
                            : item.severity === 'major'
                              ? '较重'
                              : '轻微'
                          : locale === 'ja'
                            ? item.severity === 'critical'
                              ? '重罪'
                              : item.severity === 'major'
                                ? '重大'
                                : '軽微'
                            : item.severity}
                      </span>
                      {renderStatusBadge(item.verificationStatus)}
                      <span className="rounded bg-slate-800/80 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                        {item.category}
                      </span>
                      {currentOverride && (
                        <span className="rounded border border-purple-400/50 bg-purple-950/70 px-1.5 py-0.5 font-mono text-[10px] font-bold text-purple-200">
                          {isZh ? '人工裁量' : locale === 'ja' ? '人の裁量' : 'Human Override'}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-xs text-slate-400">
                      {item.filePath}:{item.lineStart}
                    </span>
                  </div>

                  <h4 className="flex items-center gap-1.5 text-sm font-extrabold text-white">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-red-400" />
                    {item.title}
                  </h4>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">{item.summary}</p>

                  {/* Prosecutor & Defense structured reasoning */}
                  {(item.triggerCondition || item.defenseVerdictReason || item.prosecutorArgument) && (
                    <div className="mt-2.5 space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 text-[11px]">
                      {item.triggerCondition && (
                        <div className="text-slate-300">
                          <span className="font-bold text-rose-300">
                            {isZh ? '触发条件：' : locale === 'ja' ? '発火条件：' : 'Trigger: '}
                          </span>
                          {item.triggerCondition}
                        </div>
                      )}
                      {item.prosecutorArgument && (
                        <div className="text-slate-300">
                          <span className="font-bold text-rose-400">
                            {isZh ? '检方指控：' : locale === 'ja' ? '検察の告発：' : 'Prosecutor: '}
                          </span>
                          {item.prosecutorArgument}
                        </div>
                      )}
                      {(item.defenseVerdictReason || item.defenseExcuse) && (
                        <div className="text-slate-300">
                          <span className="font-bold text-sky-400">
                            {isZh ? '辩方质证：' : locale === 'ja' ? '弁護側の質証：' : 'Defense Verification: '}
                          </span>
                          {item.defenseVerdictReason || item.defenseExcuse}
                        </div>
                      )}
                    </div>
                  )}

                  {item.snippet && (
                    <pre className="font-mono-code mt-3 overflow-x-auto rounded-lg border border-slate-800 bg-black/75 p-3 text-[11px] leading-relaxed text-slate-200">
                      {item.snippet.split('\n').map((line, i) => {
                        const cls = line.includes(' + ')
                          ? 'text-emerald-300'
                          : line.includes(' - ')
                            ? 'text-rose-300'
                            : 'text-slate-400';
                        return (
                          <div key={i} className={cls}>
                            {line}
                          </div>
                        );
                      })}
                    </pre>
                  )}

                  {item.remediation && (
                    <div className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-2.5 text-xs text-emerald-200">
                      <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      <div>
                        <span className="font-bold text-emerald-300">{t.remediationLabel}: </span>
                        {item.remediation}
                      </div>
                    </div>
                  )}

                  {/* Idempotent Human-in-the-Loop Action Bar */}
                  {onUpdateOverride && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2.5 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateOverride(item.id, {
                              action: 'accept',
                              overrideSeverity: currentOverride?.overrideSeverity,
                            })
                          }
                          className={`rounded border px-2.5 py-1 font-bold transition ${
                            currentOverride?.action === 'accept'
                              ? 'border-emerald-400 bg-emerald-600 text-white'
                              : 'border-slate-700 bg-slate-800 text-slate-200 hover:border-emerald-400'
                          }`}
                        >
                          {isZh ? '采纳指控' : locale === 'ja' ? '告発を採用' : 'Accept'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateOverride(item.id, { action: 'reject' })}
                          className={`rounded border px-2.5 py-1 font-bold transition ${
                            currentOverride?.action === 'reject'
                              ? 'border-rose-400 bg-rose-700 text-white'
                              : 'border-slate-700 bg-slate-800 text-slate-200 hover:border-rose-400'
                          }`}
                        >
                          {isZh ? '驳回误报' : locale === 'ja' ? '誤検知を棄却' : 'Reject FP'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateOverride(item.id, {
                              action: 'mark_uncertain',
                              overrideSeverity: currentOverride?.overrideSeverity,
                            })
                          }
                          className={`rounded border px-2.5 py-1 font-bold transition ${
                            currentOverride?.action === 'mark_uncertain'
                              ? 'border-amber-400 bg-amber-600 text-slate-950'
                              : 'border-slate-700 bg-slate-800 text-slate-200 hover:border-amber-400'
                          }`}
                        >
                          {isZh ? '证据不足' : locale === 'ja' ? '証拠不十分' : 'Uncertain'}
                        </button>

                        <select
                          aria-label={isZh ? '调整严重程度' : locale === 'ja' ? '深刻度を調整' : 'Adjust Severity'}
                          value={currentOverride?.overrideSeverity ?? item.severity}
                          onChange={(e) =>
                            onUpdateOverride(item.id, {
                              action:
                                currentOverride?.action === 'reject'
                                  ? 'accept'
                                  : (currentOverride?.action ?? 'accept'),
                              overrideSeverity: e.target.value as EvidenceSeverity,
                            })
                          }
                          className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[10px] text-slate-200 focus:border-amber-400 focus:outline-none"
                        >
                          <option value="critical">{isZh ? '高危 (Critical)' : locale === 'ja' ? '重罪 (Critical)' : 'Critical'}</option>
                          <option value="major">{isZh ? '较重 (Major)' : locale === 'ja' ? '重大 (Major)' : 'Major'}</option>
                          <option value="minor">{isZh ? '轻微 (Minor)' : locale === 'ja' ? '軽微 (Minor)' : 'Minor'}</option>
                        </select>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {canReReviewWithLlm && onReReviewFinding && (
                          <button
                            type="button"
                            disabled={reReviewingId === item.id}
                            onClick={() => onReReviewFinding(item.id)}
                            className="inline-flex items-center gap-1 rounded border border-sky-500/50 bg-sky-950/60 px-2.5 py-1 font-bold text-sky-200 hover:border-sky-400 disabled:opacity-50"
                          >
                            {reReviewingId === item.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3 w-3" />
                            )}
                            {isZh ? '重审此项' : locale === 'ja' ? 'この項目を再審査' : 'Re-review'}
                          </button>
                        )}
                        {currentOverride && (
                          <button
                            type="button"
                            onClick={() => onUpdateOverride(item.id, null)}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-slate-400 hover:text-white"
                            title={isZh ? '恢复 AI 原始判定' : locale === 'ja' ? 'AI の元の判定に戻す' : 'Reset to AI original ruling'}
                          >
                            <RotateCcw className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
