import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  Check,
  Copy,
  Download,
  Gavel,
  RotateCcw,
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
  adjustedScore: number;
  locale: Locale;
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
      // Break nicely at last space for Latin text if near end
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

function drawPosterToCanvas(canvas: HTMLCanvasElement, script: TrialScript, finalScore: number) {
  const W = 1080;
  const H = 1350;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isZh = script.locale === 'zh';
  const isJa = script.locale === 'ja';
  const verdictType =
    finalScore >= 80 && !script.evidence.some((e) => e.severity === 'critical')
      ? 'NOT_GUILTY'
      : finalScore >= 52 && !script.evidence.some((e) => e.severity === 'critical')
        ? 'PROBATION'
        : 'GUILTY';

  const grade =
    finalScore >= 92
      ? 'S'
      : finalScore >= 80
        ? 'A'
        : finalScore >= 66
          ? 'B'
          : finalScore >= 50
            ? 'C'
            : finalScore >= 30
              ? 'D'
              : 'F';

  // 1. Aged Courtroom Parchment Background
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, '#f7f0dd');
  bgGrad.addColorStop(0.5, '#f2e6c9');
  bgGrad.addColorStop(1, '#e7d5ad');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle parchment grain speckles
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

  // Corner squares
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
  ctx.fillText('⚖  SUPREME COURT OF SOFTWARE ENGINEERING  ⚖', W / 2, 112);

  ctx.font = isZh
    ? '900 58px "Noto Serif SC", "Noto Sans SC", serif'
    : isJa
      ? '900 56px "Noto Serif JP", "Noto Sans JP", serif'
      : '900 52px Georgia, serif';
  ctx.fillStyle = '#7f1d1d';
  ctx.fillText(isZh ? '最高代码法院 · 刑事判决书' : isJa ? '最高コード裁判所・正式判決書' : 'OFFICIAL CODE VERDICT', W / 2, 184);

  // Horizontal double divider
  ctx.fillStyle = '#291c11';
  ctx.fillRect(88, 212, W - 176, 4);
  ctx.fillStyle = '#b45309';
  ctx.fillRect(88, 220, W - 176, 2);

  // 4. Case Metadata Box
  ctx.fillStyle = 'rgba(41, 28, 17, 0.06)';
  ctx.fillRect(88, 246, W - 176, 152);
  ctx.strokeStyle = 'rgba(41, 28, 17, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(88, 246, W - 176, 152);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#573d26';
  ctx.font = '700 20px "JetBrains Mono", monospace';
  ctx.fillText(`${isZh ? '案件编号' : isJa ? '事件番号' : 'CASE NO.'}: ${script.verdict.caseNumber}`, 114, 286);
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

  // Left: Score & Grade Block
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
  ctx.font = isZh ? '900 28px "Noto Sans SC", sans-serif' : isJa ? '900 28px "Noto Sans JP", sans-serif' : '900 26px Georgia, serif';
  ctx.fillText(isZh ? '一、起诉罪名与法医证物' : isJa ? '一、起訴罪名と法医証拠品' : 'I. INDICTMENT & FORENSIC CHARGES', 88, 668);
  ctx.fillStyle = '#7f1d1d';
  ctx.fillRect(88, 680, W - 176, 2);

  const charges = script.verdict.charges.slice(0, 4);
  let cursorY = 724;
  if (charges.length === 0) {
    ctx.fillStyle = '#15803d';
    ctx.font = '700 24px "Noto Sans SC", sans-serif';
    ctx.fillText(
      isZh
        ? '✓ 全量 diff 经静态与庭审检视无重大瑕疵，准予立刻合并（LGTM）！'
        : isJa
          ? '✓ diff 全体を静的検査と法廷審理で精査した結果、重大な瑕疵なし——即時マージ (LGTM) を許可！'
          : '✓ Zero major violations found. Approved for immediate merge (LGTM)!',
      98,
      cursorY,
    );
    cursorY += 64;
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
      ctx.font =
        isZh || isJa
          ? '800 17px "Noto Sans SC", "Noto Sans JP", sans-serif'
          : '700 16px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(tagLabel, 151, cursorY - 2);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#1f160f';
      ctx.font = '800 23px "Noto Sans SC", sans-serif';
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
  ctx.font = '700 20px "Noto Sans SC", sans-serif';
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
  ctx.fillText('OBJECTION.GIT  ·  PUT YOUR SPAGHETTI CODE ON TRIAL  ·  npx objection-git', W / 2, H - 72);
}

export const VerdictPoster: React.FC<VerdictPosterProps> = ({
  script,
  adjustedScore,
  locale,
  onReplay,
  onBackToLobby,
}) => {
  const t = TRANSLATIONS[locale];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copiedKey, setCopiedKey] = useState<'md' | 'badge' | null>(null);

  const severityLabel = (sev: 'critical' | 'major' | 'minor') => {
    if (locale === 'zh') return sev === 'critical' ? '高危' : sev === 'major' ? '较重' : '轻微';
    if (locale === 'ja') return sev === 'critical' ? '重罪' : sev === 'major' ? '重大' : '軽微';
    return sev.toUpperCase();
  };

  const finalGrade =
    adjustedScore >= 92
      ? 'S'
      : adjustedScore >= 80
        ? 'A'
        : adjustedScore >= 66
          ? 'B'
          : adjustedScore >= 50
            ? 'C'
            : adjustedScore >= 30
              ? 'D'
              : 'F';
  const finalVerdict =
    adjustedScore >= 80 && !script.evidence.some((e) => e.severity === 'critical')
      ? 'NOT_GUILTY'
      : adjustedScore >= 52 && !script.evidence.some((e) => e.severity === 'critical')
        ? 'PROBATION'
        : 'GUILTY';

  const syncedTrace = script.agentTrace.map((entry) =>
    entry.stage === 'judge'
      ? {
          ...entry,
          summary: `${finalVerdict.replace('_', ' ')} (${adjustedScore}/100 · ${finalGrade})`,
        }
      : entry,
  );

  const effectiveScript: TrialScript = {
    ...script,
    agentTrace: syncedTrace,
    verdict: {
      ...script.verdict,
      integrityScore: adjustedScore,
      grade: finalGrade,
      verdict: finalVerdict,
    },
  };

  useEffect(() => {
    if (canvasRef.current) {
      drawPosterToCanvas(canvasRef.current, effectiveScript, adjustedScore);
    }
  }, [script, adjustedScore, locale]);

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
      // Fallback textarea copy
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
            <h3 className="mb-3 flex items-center gap-2 text-base font-black text-red-400">
              <ShieldAlert className="h-5 w-5" />
              {t.chargesHeading} ({effectiveScript.verdict.charges.length})
            </h3>
            {effectiveScript.verdict.charges.length === 0 ? (
              <p className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-3 text-sm text-emerald-200">
                {locale === 'zh'
                  ? '零重大罪名！这份代码值得在团队周会上通报表扬。'
                  : locale === 'ja'
                    ? '重大な罪名ゼロ！この diff はチームの週次ミーティングで表彰に値します。'
                    : 'Zero major charges filed! Frame this diff and hang it in the office.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                {effectiveScript.verdict.charges.map((c, idx) => (
                  <div
                    key={idx}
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

          {/* Agent Pipeline Summary */}
          <AgentPipelineBar trace={effectiveScript.agentTrace} locale={locale} columns={2} />
        </div>
      </div>
    </div>
  );
};
