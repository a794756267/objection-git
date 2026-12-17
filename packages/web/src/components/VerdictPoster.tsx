import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Briefcase,
  Check,
  Copy,
  Download,
  Gavel,
  RotateCcw,
  Scale,
  ShieldAlert,
  Sparkles,
  Wrench,
} from 'lucide-react';
import {
  formatBadgeMarkdown,
  formatPrCommentMarkdown,
  type Locale,
  type TrialScript,
} from '@objection-git/core';
import { TRANSLATIONS } from '../i18n/translations';
import { AgentPipelineBar } from './AgentPipelineBar';

interface VerdictPosterProps {
  script: TrialScript;
  hasHumanOverrides?: boolean;
  locale: Locale;
  onOpenEvidence?: () => void;
  onResetHumanOverrides?: () => void;
  onReplay: () => void;
  onBackToLobby: () => void;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = [];
  let current = '';
  const chars = Array.from(text);

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const test = current + ch;
    if (ctx.measureText(test).width > maxWidth && current.length > 0) {
      const lastSpace = current.lastIndexOf(' ');
      if (lastSpace > current.length * 0.6 && /[A-Za-z0-9]/.test(ch)) {
        lines.push(current.slice(0, lastSpace));
        current = current.slice(lastSpace + 1) + ch;
      } else {
        lines.push(current);
        current = ch;
      }
      if (lines.length >= maxLines) {
        const last = lines[maxLines - 1];
        lines[maxLines - 1] = last.length > 3 ? `${last.slice(0, -1)}…` : last;
        return lines;
      }
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

/**
 * Renders the shareable Verdict Poster strictly from canonical `script.verdict`
 * (NEVER re-deriving verdict independently from raw `script.evidence`!).
 */
function drawPosterToCanvas(canvas: HTMLCanvasElement, script: TrialScript) {
  const W = 1080;
  const H = 1350;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isZh = script.locale === 'zh';
  const isJa = script.locale === 'ja';
  // Japanese poster text must render with a JP font stack; Noto Sans SC first would
  // give Simplified Chinese glyph variants for shared kanji.
  const sansFont = isJa ? '"Noto Sans JP", sans-serif' : '"Noto Sans SC", sans-serif';
  const verdictType = script.verdict.verdict;
  const finalScore = script.verdict.integrityScore;
  const grade = script.verdict.grade;

  // 1. Aged Courtroom Parchment Background
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, '#f7f0dd');
  bgGrad.addColorStop(0.5, '#f2e6c9');
  bgGrad.addColorStop(1, '#e7d5ad');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = 'rgba(120, 82, 34, 0.045)';
  for (let i = 0; i < 650; i++) {
    const gx = (i * 197) % W;
    const gy = (i * 353) % H;
    ctx.fillRect(gx, gy, 3 + (i % 4), 2);
  }

  // 2. Classic Double Ornamental Judicial Border
  ctx.strokeStyle = '#291c11';
  ctx.lineWidth = 10;
  ctx.strokeRect(34, 34, W - 68, H - 68);
  ctx.strokeStyle = '#b45309';
  ctx.lineWidth = 3;
  ctx.strokeRect(50, 50, W - 100, H - 100);

  for (const [cx, cy] of [
    [44, 44],
    [W - 60, 44],
    [44, H - 60],
    [W - 60, H - 60],
  ]) {
    ctx.fillStyle = '#991b1b';
    ctx.fillRect(cx, cy, 16, 16);
  }

  // 3. Header Crest & Court Title
  ctx.fillStyle = '#1f160f';
  ctx.textAlign = 'center';
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.fillText('⚖  SUPREME COURT OF SOFTWARE ENGINEERING · V2  ⚖', W / 2, 112);

  ctx.font = isZh
    ? '900 58px "Noto Serif SC", "Noto Sans SC", serif'
    : isJa
      ? '900 56px "Noto Serif JP", "Noto Sans JP", serif'
      : '900 52px Georgia, serif';
  ctx.fillStyle = '#7f1d1d';
  ctx.fillText(isZh ? '最高代码法院 · 刑事判决书' : isJa ? '最高コード裁判所・正式判決書' : 'OFFICIAL CODE VERDICT', W / 2, 184);

  ctx.fillStyle = '#291c11';
  ctx.fillRect(88, 212, W - 176, 4);
  ctx.fillStyle = '#b45309';
  ctx.fillRect(88, 220, W - 176, 2);

  // 4. Case Metadata Box (includes Coverage ratio!)
  ctx.fillStyle = 'rgba(41, 28, 17, 0.06)';
  ctx.fillRect(88, 246, W - 176, 156);
  ctx.strokeStyle = 'rgba(41, 28, 17, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(88, 246, W - 176, 156);

  const covText = script.coverage
    ? script.coverage.completionStatus === 'complete'
      ? isZh
        ? ` | 覆盖率 100%`
        : ` | Coverage 100%`
      : isZh
        ? ` | ⚠ 部分审查 (${Math.round(script.coverage.fileCoverageRatio * 100)}%)`
        : ` | ⚠ Partial (${Math.round(script.coverage.fileCoverageRatio * 100)}%)`
    : '';

  ctx.textAlign = 'left';
  ctx.fillStyle = '#573d26';
  ctx.font = '700 20px "JetBrains Mono", monospace';
  ctx.fillText(
    `${isZh ? '案件编号' : isJa ? '事件番号' : 'CASE NO.'}: ${script.verdict.caseNumber}${covText}`,
    114,
    286,
  );
  ctx.fillText(
    `${isZh ? '涉案仓库' : isJa ? '被告リポジトリ' : 'DEFENDANT'}: ${script.metadata.repoName} · ${script.metadata.refLabel}`,
    114,
    324,
  );
  ctx.fillText(
    `${isZh ? '提交作者' : isJa ? 'コミット作者' : 'AUTHOR'}: @${script.metadata.author}   |   +${script.metadata.additions} / -${script.metadata.deletions} (${script.metadata.filesChanged} files)`,
    114,
    362,
  );

  // 5. Giant Verdict Stamp & Score Medallion
  const stampColor =
    verdictType === 'NOT_GUILTY' ? '#15803d' : verdictType === 'PROBATION' ? '#b45309' : '#b91c1c';
  const stampText = isZh
    ? verdictType === 'NOT_GUILTY'
      ? '无 罪 释 放'
      : verdictType === 'PROBATION'
        ? '缓 刑 合 并'
        : '罪 名 成 立'
    : isJa
      ? verdictType === 'NOT_GUILTY'
        ? '無 罪 放 免'
        : verdictType === 'PROBATION'
          ? '執 行 猶 予'
          : '有 罪 確 定'
      : verdictType.replace('_', ' ');

  ctx.fillStyle = '#1f160f';
  ctx.fillRect(88, 428, 300, 180);
  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 4;
  ctx.strokeRect(94, 434, 288, 168);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fbbf24';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillText(isZh ? '清白指数 / INTEGRITY' : isJa ? '潔白スコア / INTEGRITY' : 'INTEGRITY SCORE', 238, 468);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 76px "JetBrains Mono", monospace';
  ctx.fillText(`${finalScore}`, 190, 558);

  ctx.fillStyle = stampColor;
  ctx.fillRect(284, 492, 74, 82);
  ctx.fillStyle = '#fef08a';
  ctx.font = '900 54px "JetBrains Mono", monospace';
  ctx.fillText(grade, 321, 552);

  // Right: Giant Tilted Judicial Stamp
  ctx.save();
  ctx.translate(690, 518);
  ctx.rotate(-0.07);
  ctx.strokeStyle = stampColor;
  ctx.lineWidth = 10;
  ctx.strokeRect(-260, -76, 520, 152);
  ctx.lineWidth = 3;
  ctx.strokeRect(-248, -64, 496, 128);

  ctx.fillStyle = stampColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = isZh
    ? '900 72px "Noto Serif SC", "Noto Sans SC", serif'
    : isJa
      ? '900 66px "Noto Serif JP", "Noto Sans JP", serif'
      : '900 66px "JetBrains Mono", monospace';
  ctx.fillText(stampText, 0, 2);
  ctx.restore();
  ctx.textBaseline = 'alphabetic';

  // 6. Charges Section
  ctx.textAlign = 'left';
  ctx.fillStyle = '#7f1d1d';
  ctx.font = isZh || isJa ? `900 28px ${sansFont}` : '900 26px Georgia, serif';
  ctx.fillText(
    isZh ? '一、成立罪名与核验证物' : isJa ? '一、確定罪名と検証済み証拠品' : 'I. CONFIRMED INDICTMENT & EXHIBITS',
    88,
    668,
  );
  ctx.fillStyle = '#7f1d1d';
  ctx.fillRect(88, 680, W - 176, 2);

  const charges = script.verdict.charges.slice(0, 4);
  let cursorY = 724;
  if (charges.length === 0) {
    ctx.fillStyle = script.verdict.isIncompleteReview ? '#b45309' : '#15803d';
    ctx.font = `700 23px ${sansFont}`;
    const cleanText = script.verdict.isIncompleteReview
      ? isZh
        ? `⚠ 已审文件未发现成立缺陷，但因审查未达 100% 完整覆盖，依法不签发完整无罪认证。`
        : isJa
          ? `⚠ 審査済みに確定欠陥はありませんが、カバレッジが 100% 未満のため完全無罪の認定は保留します。`
          : `⚠ Zero confirmed defects in reviewed files, but full acquittal withheld due to partial coverage.`
      : isZh
        ? '✓ 全量 diff 经静态与多智能体核验无成立重大缺陷，准予合并（LGTM）！'
        : isJa
          ? '✓ diff 全体を静的検査とマルチエージェント審査で検証——確定した重大欠陥なし、マージ許可 (LGTM)！'
          : '✓ Zero confirmed defects found across complete review. Approved to merge (LGTM)!';
    const wrappedClean = wrapText(ctx, cleanText, W - 196, 2);
    wrappedClean.forEach((line, idx) => {
      ctx.fillText(line, 98, cursorY + idx * 32);
    });
    cursorY += 68;
  } else {
    for (const c of charges) {
      const tagColor = c.severity === 'critical' ? '#b91c1c' : c.severity === 'major' ? '#b45309' : '#0369a1';
      const tagLabel = isZh
        ? c.severity === 'critical'
          ? '高 危'
          : c.severity === 'major'
            ? '较 重'
            : '轻 微'
        : isJa
          ? c.severity === 'critical'
            ? '重 罪'
            : c.severity === 'major'
              ? '重 大'
              : '軽 微'
          : c.severity.toUpperCase();
      ctx.fillStyle = tagColor;
      ctx.fillRect(92, cursorY - 22, 118, 30);
      ctx.fillStyle = '#ffffff';
      ctx.font = isZh || isJa ? `800 17px ${sansFont}` : '700 16px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(tagLabel, 151, cursorY - 2);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#1f160f';
      ctx.font = `800 23px ${sansFont}`;
      const chargeLines = wrapText(ctx, c.title, 730, 1);
      ctx.fillText(chargeLines[0] ?? c.title, 226, cursorY);

      ctx.fillStyle = '#6b4f35';
      ctx.font = '600 17px "JetBrains Mono", monospace';
      ctx.fillText(`@ ${c.fileRef}`, 226, cursorY + 26);

      cursorY += 68;
    }
  }

  // 7. Courtroom Quotes Box
  const quoteBoxY = Math.max(cursorY + 12, 995);
  ctx.fillStyle = '#241811';
  ctx.fillRect(88, quoteBoxY, W - 176, 208);
  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 3;
  ctx.strokeRect(88, quoteBoxY, W - 176, 208);

  ctx.fillStyle = '#fbbf24';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillText(
    isZh ? '庭审名言录 · COURTROOM QUOTES' : isJa ? '法廷発言記録 · COURTROOM QUOTES' : 'COURTROOM TRANSCRIPT HIGHLIGHTS',
    114,
    quoteBoxY + 36,
  );

  ctx.fillStyle = '#fda4af';
  ctx.font = `700 20px ${sansFont}`;
  const pLines = wrapText(
    ctx,
    `${isZh ? '检察官：' : isJa ? '検事：' : 'Prosecutor: '}“${script.verdict.prosecutorQuote}”`,
    W - 230,
    2,
  );
  pLines.forEach((l, idx) => ctx.fillText(l, 114, quoteBoxY + 72 + idx * 30));

  ctx.fillStyle = '#93c5fd';
  const dLines = wrapText(
    ctx,
    `${isZh ? '辩护律师：' : isJa ? '弁護士：' : 'Defense: '}“${script.verdict.defenseQuote}”`,
    W - 230,
    2,
  );
  dLines.forEach((l, idx) => ctx.fillText(l, 114, quoteBoxY + 142 + idx * 30));

  // 8. Footer Watermark
  ctx.textAlign = 'center';
  ctx.fillStyle = '#5c4028';
  ctx.font = '700 20px "JetBrains Mono", monospace';
  ctx.fillText('OBJECTION.GIT V2  ·  EVIDENCE-DRIVEN CODE COURT  ·  npx objection-git', W / 2, H - 72);
}

export const VerdictPoster: React.FC<VerdictPosterProps> = ({
  script,
  hasHumanOverrides = false,
  locale,
  onOpenEvidence,
  onResetHumanOverrides,
  onReplay,
  onBackToLobby,
}) => {
  const t = TRANSLATIONS[locale];
  const isZh = locale === 'zh';
  const isJa = locale === 'ja';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copiedKey, setCopiedKey] = useState<'md' | 'badge' | null>(null);

  const severityLabel = (sev: 'critical' | 'major' | 'minor') => {
    if (locale === 'zh') return sev === 'critical' ? '高危' : sev === 'major' ? '较重' : '轻微';
    if (locale === 'ja') return sev === 'critical' ? '重罪' : sev === 'major' ? '重大' : '軽微';
    return sev.toUpperCase();
  };

  const syncedTrace = script.agentTrace.map((entry) =>
    entry.stage === 'judge'
      ? {
          ...entry,
          summary: `${script.verdict.verdict.replace('_', ' ')} (${script.verdict.integrityScore}/100 · ${script.verdict.grade})`,
        }
      : entry,
  );

  const effectiveScript: TrialScript = {
    ...script,
    agentTrace: syncedTrace,
  };

  useEffect(() => {
    if (canvasRef.current) {
      drawPosterToCanvas(canvasRef.current, effectiveScript);
    }
  }, [script, locale]);

  const handleDownloadPng = () => {
    if (!canvasRef.current) return;
    const url = canvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `objection-git-${effectiveScript.verdict.caseNumber}.png`;
    a.click();
  };

  const handleCopy = async (kind: 'md' | 'badge') => {
    const text = kind === 'md' ? formatPrCommentMarkdown(effectiveScript) : formatBadgeMarkdown(effectiveScript);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(kind);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopiedKey(kind);
      window.setTimeout(() => setCopiedKey(null), 2000);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-12">
      {/* Header Action Bar */}
      <div className="court-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-amber-500/60 p-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono font-bold text-amber-300">
            <Award className="h-4 w-4" />
            {effectiveScript.verdict.caseNumber} · {effectiveScript.metadata.repoName}
          </div>
          <h2 className="mt-1 text-xl font-black text-white sm:text-2xl">{t.verdictHallTitle}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenEvidence && (
            <button
              type="button"
              onClick={onOpenEvidence}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/70 bg-sky-950/70 px-3.5 py-2 text-xs font-bold text-sky-200 hover:border-sky-300"
            >
              <Briefcase className="h-3.5 w-3.5" />
              {isZh
                ? `核查证物与人工裁量 (${effectiveScript.evidence.length})`
                : isJa
                  ? `証拠品の確認と人の裁量 (${effectiveScript.evidence.length})`
                  : `Audit Findings & Override (${effectiveScript.evidence.length})`}
            </button>
          )}
          <button
            type="button"
            onClick={onReplay}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-900 px-3.5 py-2 text-xs font-bold text-slate-200 hover:border-amber-400"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t.replayTrial}
          </button>
          <button
            type="button"
            onClick={onBackToLobby}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-400 px-4 py-2 text-xs font-black text-slate-950 hover:bg-amber-300"
          >
            <Gavel className="h-3.5 w-3.5" />
            {t.backToLobby}
          </button>
        </div>
      </div>

      {/* Incomplete Review Warning Banner */}
      {(effectiveScript.verdict.isIncompleteReview ||
        (effectiveScript.coverage && effectiveScript.coverage.completionStatus !== 'complete')) && (
        <div className="flex items-start gap-3 rounded-xl border-2 border-amber-500/70 bg-amber-950/50 p-4 text-xs text-amber-100">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          <div>
            <div className="font-extrabold text-amber-300">
              {isZh
                ? '部分审查提示（未签发完整无罪认证）'
                : isJa
                  ? '部分審査のお知らせ（完全無罪の認定は保留）'
                  : 'Partial Review Notice (Full Acquittal Withheld)'}
            </div>
            <p className="mt-0.5 text-amber-100/90">
              {effectiveScript.coverage?.completionNote ?? effectiveScript.verdict.incompleteReason}
            </p>
          </div>
        </div>
      )}

      {/* AI Original Verdict vs Human-Adjusted Final Verdict Distinction */}
      {hasHumanOverrides && effectiveScript.aiOriginalVerdict && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-purple-400/50 bg-purple-950/35 px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 font-extrabold text-purple-200">
              <Scale className="h-4 w-4 text-purple-300" />
              {isZh ? '人机协同裁决对比：' : isJa ? 'AI 判定と人の裁量の比較：' : 'AI vs. Human-Adjusted Verdict:'}
            </span>
            <span className="font-mono text-slate-300">
              {isZh ? 'AI 原始审查结果' : isJa ? 'AI の元の判定' : 'AI Original'}:{' '}
              <strong>
                {effectiveScript.aiOriginalVerdict.verdict} ({effectiveScript.aiOriginalVerdict.integrityScore}/100 ·{' '}
                {effectiveScript.aiOriginalVerdict.grade})
              </strong>
            </span>
            <span className="font-mono text-amber-300">
              → {isZh ? '人工复核最终裁决' : isJa ? '人の裁量を反映した最終判決' : 'Final Ruling'}:{' '}
              <strong>
                {effectiveScript.verdict.verdict} ({effectiveScript.verdict.integrityScore}/100 ·{' '}
                {effectiveScript.verdict.grade})
              </strong>
            </span>
          </div>
          {onResetHumanOverrides && (
            <button
              type="button"
              onClick={onResetHumanOverrides}
              className="rounded border border-purple-400/50 bg-purple-900/50 px-2.5 py-1 font-bold text-purple-100 hover:bg-purple-800/60"
            >
              {isZh ? '重置全部人工裁量' : isJa ? '人の裁量をすべてリセット' : 'Reset Overrides'}
            </button>
          )}
        </div>
      )}

      {/* Main Split: Left Shareable Poster Canvas | Right Actions & Remediation */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-6 space-y-3">
          <div className="overflow-hidden rounded-2xl border-2 border-amber-500/60 bg-slate-950 p-2 shadow-2xl">
            <canvas ref={canvasRef} className="h-auto w-full rounded-xl block" />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              onClick={handleDownloadPng}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-amber-300 bg-gradient-to-r from-red-700 to-amber-600 px-4 py-3 text-xs font-black text-white shadow-lg transition hover:brightness-110"
            >
              <Download className="h-4 w-4" />
              {t.downloadPosterBtn}
            </button>

            <button
              type="button"
              onClick={() => void handleCopy('md')}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-600 bg-slate-900 px-4 py-3 text-xs font-bold text-slate-100 hover:border-amber-400"
            >
              {copiedKey === 'md' ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              {copiedKey === 'md' ? t.copiedToast : t.copyMarkdownBtn}
            </button>

            <button
              type="button"
              onClick={() => void handleCopy('badge')}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-600 bg-slate-900 px-4 py-3 text-xs font-bold text-slate-100 hover:border-amber-400"
            >
              {copiedKey === 'badge' ? <Check className="h-4 w-4 text-emerald-400" /> : <Sparkles className="h-4 w-4" />}
              {copiedKey === 'badge' ? t.copiedToast : t.copyBadgeBtn}
            </button>
          </div>
        </div>

        <div className="lg:col-span-6 space-y-5">
          {/* Charges List */}
          <div className="court-panel rounded-2xl border border-slate-800 p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-black text-red-400">
                <ShieldAlert className="h-5 w-5" />
                {t.chargesHeading} ({effectiveScript.verdict.charges.length})
              </h3>
              {(effectiveScript.verdict.rejectedFindingsCount ?? 0) > 0 && (
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                  {isZh
                    ? `已过滤/驳回误报 ${effectiveScript.verdict.rejectedFindingsCount} 项`
                    : isJa
                      ? `誤検知 ${effectiveScript.verdict.rejectedFindingsCount} 件を棄却`
                      : `${effectiveScript.verdict.rejectedFindingsCount} FP(s) dismissed`}
                </span>
              )}
            </div>

            {effectiveScript.verdict.charges.length === 0 ? (
              <p className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-3 text-sm text-emerald-200">
                {effectiveScript.verdict.isIncompleteReview
                  ? isZh
                    ? '已审查文件未发现成立重大缺陷；如需签发完整无罪认证，请开启深度模式完成 100% 文件覆盖。'
                    : isJa
                      ? '審査済みファイルに確定した重大欠陥はありません。完全無罪の認定には、ディープモードで 100% のファイルカバレッジを満たしてください。'
                      : 'Zero confirmed defects in reviewed files; run Deep mode for 100% coverage acquittal.'
                  : isZh
                    ? '零成立重大罪名！这份代码经受住了完整证据核验。'
                    : isJa
                      ? '確定した重大罪名はゼロ！このコードは完全な証拠検証に耐え抜きました。'
                      : 'Zero confirmed defects filed! Clean diff verified.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                {effectiveScript.verdict.charges.map((c, idx) => (
                  <div
                    key={c.findingId ?? idx}
                    className="flex items-start justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/70 p-3"
                  >
                    <div>
                      <div className="text-sm font-bold text-white">{c.title}</div>
                      <div className="mt-0.5 font-mono text-xs text-slate-400">{c.fileRef}</div>
                    </div>
                    <span
                      className={`shrink-0 rounded px-2 py-0.5 font-mono text-[10px] font-black uppercase ${
                        c.severity === 'critical'
                          ? 'bg-red-600 text-white'
                          : c.severity === 'major'
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-sky-500 text-slate-950'
                      }`}
                    >
                      {severityLabel(c.severity)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Remediation Checklist */}
          <div className="court-panel rounded-2xl border border-slate-800 p-5">
            <h3 className="mb-3 flex items-center gap-2 text-base font-black text-emerald-400">
              <Wrench className="h-5 w-5" />
              {t.remediationHeading}
            </h3>
            <ol className="space-y-2.5 text-sm text-slate-200">
              {effectiveScript.verdict.remediationOrder.map((step, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2.5 rounded-lg border border-emerald-500/20 bg-emerald-950/20 p-3"
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 font-mono text-xs font-black text-emerald-300">
                    {i + 1}
                  </span>
                  <span className="leading-relaxed">{step}</span>
                </li>
              ))}
            </ol>
          </div>

          {/* Agent Pipeline & Observability Summary */}
          <AgentPipelineBar
            trace={effectiveScript.agentTrace}
            telemetry={effectiveScript.telemetry}
            coverage={effectiveScript.coverage}
            locale={locale}
            columns={2}
          />
        </div>
      </div>
    </div>
  );
};
