import React from 'react';
import { CheckCircle2, AlertTriangle, Loader2, Clock, Cpu } from 'lucide-react';
import type { AgentTraceEntry, Locale } from '@objection-git/core';

interface AgentPipelineBarProps {
  trace: AgentTraceEntry[];
  locale: Locale;
  compact?: boolean;
  columns?: 2 | 4;
}

function localizeModelLabel(label: string, locale: Locale): string {
  if (locale === 'zh') {
    if (label === 'Static AST/Regex Forensics v1' || label === 'Static Forensics v1') return '本地静态法医引擎 v1';
    if (label === 'Offline Courtroom Director') return '离线庭审导演引擎';
    if (label === 'Deterministic Verdict Engine') return '量化量刑裁决引擎';
    return label;
  }
  if (locale === 'ja') {
    if (label === 'Static AST/Regex Forensics v1' || label === 'Static Forensics v1') return 'ローカル静的法医エンジン v1';
    if (label === 'Offline Courtroom Director') return 'オフライン法廷演出エンジン';
    if (label === 'Deterministic Verdict Engine') return '量刑確定エンジン';
    return label;
  }
  return label;
}

function formatSummary(summary: string, locale: Locale): string {
  if (locale === 'zh') {
    return summary
      .replace(/NOT_GUILTY/g, '无罪')
      .replace(/^GUILTY\b/, '有罪')
      .replace(/^PROBATION\b/, '缓刑');
  }
  if (locale === 'ja') {
    return summary
      .replace(/NOT_GUILTY/g, '無罪')
      .replace(/^GUILTY\b/, '有罪')
      .replace(/^PROBATION\b/, '執行猶予');
  }
  return summary.replace(/NOT_GUILTY/g, 'NOT GUILTY');
}

export const AgentPipelineBar: React.FC<AgentPipelineBarProps> = ({
  trace,
  locale,
  compact = false,
  columns = 4,
}) => {
  if (!trace || trace.length === 0) return null;

  const gridClass =
    columns === 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : 'grid-cols-2 lg:grid-cols-4';

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/90 p-3">
      <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-bold text-slate-400">
        <span className="inline-flex items-center gap-1.5 text-amber-300">
          <Cpu className="h-3.5 w-3.5" />
          {locale === 'zh' ? 'Multi-Agent 庭审协作流水线' : locale === 'ja' ? 'Multi-Agent 法廷パイプライン' : 'Multi-Agent Courtroom Pipeline'}
        </span>
        <span className="font-mono text-[10px] text-slate-500">
          {locale === 'zh' ? '法医取证 → 检方起诉 → 辩方质询 → 法官裁决' : locale === 'ja' ? '法医取证 → 起訴 → 反対尋問 → 判決' : 'Clerk → Prosecutor → Defense → Judge'}
        </span>
      </div>

      <div className={`grid gap-2 ${gridClass}`}>
        {trace.map((step) => {
          const statusStyle =
            step.status === 'done'
              ? 'border-emerald-500/40 bg-emerald-950/30'
              : step.status === 'running'
                ? 'border-amber-400 bg-amber-950/40 shadow-[0_0_16px_rgba(251,191,36,0.2)]'
                : step.status === 'fallback' || step.status === 'error'
                  ? 'border-rose-500/50 bg-rose-950/30'
                  : 'border-slate-800 bg-slate-900/50';

          return (
            <div key={step.stage} className={`rounded-lg border p-2.5 transition ${statusStyle}`}>
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-xs font-extrabold leading-tight text-white">{step.roleLabel}</span>
                {step.status === 'done' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
                {step.status === 'running' && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-300" />}
                {(step.status === 'fallback' || step.status === 'error') && (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                )}
                {step.status === 'pending' && <Clock className="h-3.5 w-3.5 shrink-0 text-slate-500" />}
              </div>

              <div className="mt-1 font-mono text-[10px] text-sky-300/90">
                {localizeModelLabel(step.modelLabel, locale)}
                {typeof step.durationMs === 'number' && step.status === 'done' ? ` · ${step.durationMs}ms` : ''}
              </div>

              {!compact && (
                <p className="mt-1.5 text-[11px] leading-snug text-slate-300">
                  {formatSummary(step.summary, locale)}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
