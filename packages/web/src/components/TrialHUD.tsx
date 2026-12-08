import React from 'react';
import {
  Briefcase,
  ChevronLeft,
  ChevronRight,
  FastForward,
  Gavel,
  Pause,
  Play,
  SkipForward,
  Scale,
} from 'lucide-react';
import type { Locale, SpeakerRole, TrialBeat } from '@objection-git/core';
import { TRANSLATIONS } from '../i18n/translations';

interface TrialHUDProps {
  beat: TrialBeat;
  beatIndex: number;
  totalBeats: number;
  displayedText: string;
  isTyping: boolean;
  autoPlay: boolean;
  speedMultiplier: number;
  evidenceCount: number;
  decisionResult: { choice: 'sustain' | 'overrule'; reply: string } | null;
  cinemaMode: boolean;
  locale: Locale;
  onAdvance: () => void;
  onPrev: () => void;
  onToggleAuto: () => void;
  onCycleSpeed: () => void;
  onOpenEvidence: () => void;
  onSkipToVerdict: () => void;
  onJudgeDecision: (choice: 'sustain' | 'overrule') => void;
}

const SPEAKER_TAG_STYLE: Record<SpeakerRole, string> = {
  defense: 'border-blue-300 bg-blue-700 text-white',
  prosecutor: 'border-rose-300 bg-rose-800 text-white',
  judge: 'border-amber-300 bg-amber-700 text-amber-50',
  witness: 'border-emerald-300 bg-emerald-800 text-emerald-50',
  narrator: 'border-slate-300 bg-slate-700 text-white',
};

export const TrialHUD: React.FC<TrialHUDProps> = ({
  beat,
  beatIndex,
  totalBeats,
  displayedText,
  isTyping,
  autoPlay,
  speedMultiplier,
  evidenceCount,
  decisionResult,
  cinemaMode,
  locale,
  onAdvance,
  onPrev,
  onToggleAuto,
  onCycleSpeed,
  onOpenEvidence,
  onSkipToVerdict,
  onJudgeDecision,
}) => {
  const t = TRANSLATIONS[locale];
  const isLastBeat = beatIndex >= totalBeats - 1;
  const needsDecision = Boolean(beat.interactiveDecision && !isTyping && !decisionResult);

  return (
    <div className="space-y-2.5">
      {/* Classic Ace Attorney Blue Dialogue Box (region avoids nested interactive buttons) */}
      <div
        role="region"
        aria-label={locale === 'zh' ? '法庭对话区' : locale === 'ja' ? '法廷ダイアログ領域' : 'Courtroom Dialogue'}
        onClick={() => {
          if (!needsDecision) onAdvance();
        }}
        className="ace-dialogue-box relative min-h-[118px] cursor-pointer select-none rounded-b-xl px-5 pb-3.5 pt-5 transition hover:brightness-105"
      >
        {/* Speaker Nameplate */}
        <div
          className={`absolute -top-3.5 left-4 inline-flex items-center gap-1.5 rounded border-2 px-3 py-0.5 text-xs font-black tracking-wide shadow-md ${SPEAKER_TAG_STYLE[beat.speaker]}`}
        >
          <span>{beat.speakerName}</span>
        </div>

        {/* Beat Counter */}
        <div className="absolute right-4 top-2 font-mono text-[11px] font-bold text-amber-300/80">
          {beatIndex + 1} / {totalBeats}
        </div>

        {/* Typewriter Dialogue Text */}
        <p className="mt-0.5 min-h-[54px] text-sm font-medium leading-relaxed tracking-wide text-slate-50 sm:text-[15px]">
          {displayedText}
          {!isTyping && !needsDecision && (
            <span className="animate-ace-cursor ml-2 inline-block text-amber-300">▼</span>
          )}
        </p>

        {/* Interactive Judge Gavel Decision */}
        {beat.interactiveDecision && !isTyping && (
          <div
            className="mt-2.5 rounded-lg border border-amber-400/70 bg-slate-950/92 px-3 py-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            {!decisionResult ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2 text-xs font-extrabold text-amber-300">
                  <Scale className="h-4 w-4 shrink-0" />
                  <span>{beat.interactiveDecision.prompt}</span>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onJudgeDecision('sustain')}
                    className="inline-flex items-center gap-1.5 rounded-md border border-red-400 bg-red-700/90 px-3 py-1.5 text-xs font-black text-white transition hover:bg-red-600"
                  >
                    <Gavel className="h-3.5 w-3.5" />
                    {beat.interactiveDecision.sustainLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => onJudgeDecision('overrule')}
                    className="inline-flex items-center gap-1.5 rounded-md border border-emerald-400 bg-emerald-700/90 px-3 py-1.5 text-xs font-black text-white transition hover:bg-emerald-600"
                  >
                    <Scale className="h-3.5 w-3.5" />
                    {beat.interactiveDecision.overruleLabel}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-bold text-amber-200">{decisionResult.reply}</span>
                <button
                  type="button"
                  onClick={onAdvance}
                  className="shrink-0 rounded bg-amber-400 px-3 py-1 text-xs font-black text-slate-950 hover:bg-amber-300"
                >
                  {isLastBeat ? t.viewVerdictBtn : t.nextBtn} →
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Control Deck (hidden in Cinema Mode for ultra-clean GIF/video capture) */}
      {!cinemaMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onPrev}
              disabled={beatIndex === 0}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:border-slate-500 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              {t.prevBtn}
            </button>

            <button
              type="button"
              onClick={onAdvance}
              disabled={needsDecision}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/80 bg-amber-400 px-3.5 py-1.5 text-xs font-black text-slate-950 hover:bg-amber-300 disabled:opacity-40"
            >
              {isLastBeat && !isTyping ? t.viewVerdictBtn : t.nextBtn}
              <ChevronRight className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onToggleAuto}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                autoPlay
                  ? 'border-emerald-400 bg-emerald-950/80 text-emerald-300'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
              }`}
            >
              {autoPlay ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {autoPlay ? t.autoPlayOn : t.autoPlayOff}
            </button>

            <button
              type="button"
              onClick={onCycleSpeed}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs font-bold text-slate-300 hover:border-slate-500"
            >
              <FastForward className="h-3.5 w-3.5" />
              {speedMultiplier}x
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenEvidence}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/60 bg-sky-950/70 px-3 py-1.5 text-xs font-bold text-sky-200 hover:bg-sky-900/70"
            >
              <Briefcase className="h-3.5 w-3.5" />
              {t.evidenceBtn}
              <span className="rounded-full bg-sky-400 px-1.5 py-0.2 text-[10px] font-black text-slate-950">
                {evidenceCount}
              </span>
            </button>

            <button
              type="button"
              onClick={onSkipToVerdict}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-slate-900 px-3 py-1.5 text-xs font-bold text-amber-300 hover:border-amber-400"
            >
              <SkipForward className="h-3.5 w-3.5" />
              {t.skipToVerdict}
            </button>
          </div>
        </div>
      )}

      {!cinemaMode && <p className="text-center text-[11px] text-slate-500">{t.hotkeyHint}</p>}
    </div>
  );
};
