import React from 'react';
import { Briefcase, ShieldAlert, Wrench, X } from 'lucide-react';
import type { EvidenceItem, Locale } from '@objection-git/core';
import { TRANSLATIONS } from '../i18n/translations';

interface EvidenceDrawerProps {
  open: boolean;
  evidence: EvidenceItem[];
  highlightedId?: string;
  locale: Locale;
  onClose: () => void;
}

export const EvidenceDrawer: React.FC<EvidenceDrawerProps> = ({
  open,
  evidence,
  highlightedId,
  locale,
  onClose,
}) => {
  if (!open) return null;
  const t = TRANSLATIONS[locale];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs" onClick={onClose}>
      <div
        className="flex h-full w-full max-w-xl flex-col border-l-2 border-amber-500/60 bg-slate-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2 text-base font-black text-amber-300">
            <Briefcase className="h-5 w-5" />
            {t.evidenceDrawerTitle} ({evidence.length})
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

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {evidence.length === 0 ? (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-6 text-center text-sm text-emerald-200">
              {t.evidenceEmpty}
            </div>
          ) : (
            evidence.map((item) => {
              const isHighlighted = item.id === highlightedId;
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
                      : 'border-slate-800 bg-slate-900/70'
                  }`}
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs font-black text-amber-300">
                        {item.id}
                      </span>
                      <span className={`rounded px-2 py-0.5 font-mono text-[10px] font-black uppercase ${badgeCls}`}>
                        {locale === 'zh'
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
                      <span className="rounded bg-slate-800/80 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                        {item.category}
                      </span>
                    </div>
                    <span className="font-mono text-xs text-slate-400">
                      {item.filePath}:{item.lineStart}
                    </span>
                  </div>

                  <h4 className="flex items-center gap-1.5 text-sm font-extrabold text-white">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-red-400" />
                    {item.title}
                  </h4>
                  <p className="mt-1 text-xs text-slate-300">{item.summary}</p>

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

                  <div className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-2.5 text-xs text-emerald-200">
                    <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <div>
                      <span className="font-bold text-emerald-300">{t.remediationLabel}: </span>
                      {item.remediation}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
