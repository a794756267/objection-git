import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  FileSpreadsheet,
  Loader2,
} from 'lucide-react';
import type {
  AgentTraceEntry,
  Locale,
  ReviewCoverage,
  ReviewTelemetry,
} from '@objection-git/core';

interface AgentPipelineBarProps {
  trace: AgentTraceEntry[];
  locale: Locale;
  telemetry?: ReviewTelemetry;
  coverage?: ReviewCoverage;
  compact?: boolean;
  columns?: 2 | 4;
}

function localizeModelLabel(label: string, locale: Locale): string {
  if (locale === 'ja') {
    if (label.startsWith('Static AST/Regex Forensics')) return 'ローカル静的法医エンジン v2';
    if (label === 'Offline Courtroom Director') return 'オフライン法廷演出エンジン';
    if (label.startsWith('Canonical Verdict Engine') || label === 'Deterministic Verdict Engine') {
      return '統一確定裁決エンジン v2';
    }
    return label;
  }
  if (locale !== 'zh') return label;
  if (label.startsWith('Static AST/Regex Forensics')) return '本地静态法医引擎 v2';
  if (label === 'Offline Courtroom Director') return '离线庭审导演引擎';
  if (label.startsWith('Canonical Verdict Engine') || label === 'Deterministic Verdict Engine') {
    return '统一确定性裁决引擎 v2';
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
  telemetry,
  coverage,
  compact = false,
  columns = 4,
}) => {
  const [showSkipped, setShowSkipped] = useState(false);
  if (!trace || trace.length === 0) return null;

  const isZh = locale === 'zh';
  const gridClass = columns === 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-2 lg:grid-cols-4';
  const failedCalls = telemetry?.calls.filter((c) => !c.success) ?? [];

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/90 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-400">
        <span className="inline-flex items-center gap-1.5 text-amber-300">
          <Cpu className="h-3.5 w-3.5" />
          {isZh
            ? 'Objection.git V2 多智能体审查可观测台'
            : locale === 'ja'
              ? 'Objection.git V2 マルチエージェント審査モニター'
              : 'Objection.git V2 Agent Observability'}
        </span>
        <span className="font-mono text-[10px] text-slate-500">
          {isZh
            ? '法医取证 → 检方起诉 → 辩方质询 → 法官裁决'
            : locale === 'ja'
              ? '証拠収集 → 起訴 → 反対尋問 → 判決'
              : 'Clerk → Prosecutor → Defense → Judge'}
        </span>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
          {coverage && (
            <span
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-bold ${
                coverage.completionStatus === 'complete'
                  ? 'border border-emerald-500/40 bg-emerald-950/60 text-emerald-300'
                  : coverage.completionStatus === 'partial'
                    ? 'border border-amber-500/50 bg-amber-950/60 text-amber-200'
                    : 'border border-rose-500/50 bg-rose-950/60 text-rose-200'
              }`}
            >
              <FileSpreadsheet className="h-3 w-3" />
              {coverage.completionStatus === 'complete'
                ? isZh
                  ? `覆盖率 100% (${coverage.parsedFilesCount}/${coverage.reviewableFilesCount})`
                  : locale === 'ja'
                    ? `カバレッジ 100% (${coverage.parsedFilesCount}/${coverage.reviewableFilesCount})`
                    : `100% Covered (${coverage.parsedFilesCount}/${coverage.reviewableFilesCount})`
                : coverage.completionStatus === 'partial'
                  ? isZh
                    ? `部分审查 ${Math.round(coverage.fileCoverageRatio * 100)}% (${coverage.llmReviewedFilesCount}/${coverage.reviewableFilesCount})`
                    : locale === 'ja'
                      ? `部分審査 ${Math.round(coverage.fileCoverageRatio * 100)}% (${coverage.llmReviewedFilesCount}/${coverage.reviewableFilesCount})`
                      : `Partial ${Math.round(coverage.fileCoverageRatio * 100)}% (${coverage.llmReviewedFilesCount}/${coverage.reviewableFilesCount})`
                  : isZh
                    ? '离线降级模式'
                    : locale === 'ja'
                      ? 'オフライン縮退モード'
                      : 'Degraded Offline'}
            </span>
          )}

          {telemetry && (
            <span className="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-950/40 px-2 py-0.5 text-sky-200">
              <Activity className="h-3 w-3" />
              {telemetry.reviewMode.toUpperCase()} · {telemetry.apiCallsCount}{' '}
              {isZh ? '次调用' : locale === 'ja' ? '回呼び出し' : 'calls'} · {telemetry.totalTokens.toLocaleString()} tok ·{' '}
              {(telemetry.totalDurationMs / 1000).toFixed(1)}s
            </span>
          )}
        </div>
      </div>

      {/* Live file processing indicator during active run */}
      {telemetry?.currentFile && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 px-2.5 py-1.5 font-mono text-[11px] text-amber-200">
          <span className="truncate">
            {isZh ? '正在审查文件：' : locale === 'ja' ? '審査中のファイル：' : 'Reviewing file: '}
            <strong className="text-white">{telemetry.currentFile}</strong>
          </span>
          <span className="shrink-0 text-[10px] text-amber-300">
            Chunk {telemetry.chunksProcessed}/{telemetry.chunksTotal}
          </span>
        </div>
      )}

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
                {typeof step.durationMs === 'number' && step.status === 'done'
                  ? ` · ${step.durationMs >= 1000 ? `${(step.durationMs / 1000).toFixed(1)}s` : `${step.durationMs}ms`}`
                  : ''}
                {typeof step.filesProcessed === 'number' && typeof step.filesTotal === 'number' && step.filesTotal > 0
                  ? ` · ${step.filesProcessed}/${step.filesTotal} files`
                  : ''}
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

      {/* Coverage note & expandable skipped/failed details */}
      {!compact && (coverage || failedCalls.length > 0) && (
        <div className="space-y-1.5 border-t border-slate-800/80 pt-2 text-[11px]">
          {coverage && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-slate-300">
              <span>{coverage.completionNote}</span>
              {coverage.skippedFiles.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSkipped((v) => !v)}
                  className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-amber-300 hover:underline"
                >
                  {isZh
                    ? `查看 ${coverage.skippedFiles.length} 个跳过文件原因`
                    : locale === 'ja'
                      ? `スキップした ${coverage.skippedFiles.length} ファイルの理由を見る`
                      : `View ${coverage.skippedFiles.length} skipped file reason(s)`}
                  {showSkipped ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                </button>
              )}
            </div>
          )}

          {showSkipped && coverage && coverage.skippedFiles.length > 0 && (
            <ul className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-slate-800 bg-black/50 p-2 font-mono text-[10px] text-slate-300">
              {coverage.skippedFiles.map((s) => (
                <li key={s.filePath}>
                  <span className="text-amber-300">[{s.reasonCode}]</span> {s.filePath} —{' '}
                  <span className="text-slate-400">{s.detail}</span>
                </li>
              ))}
            </ul>
          )}

          {failedCalls.length > 0 && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-2.5 py-1.5 font-mono text-[10px] text-rose-200">
              {isZh ? '模型调用异常记录：' : locale === 'ja' ? 'モデル呼び出しの異常記録：' : 'Model call errors: '}
              {failedCalls.map((c, idx) => `${c.stage} (${c.error ?? 'failed'})`).join(' | ')}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
