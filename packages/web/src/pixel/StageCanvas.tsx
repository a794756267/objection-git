import React, { useEffect, useRef } from 'react';
import type { CameraAngle, CutInType, EvidenceItem, Locale, PoseType, SpeakerRole } from '@objection-git/core';
import { drawCourtroomBackground, drawCourtroomDesk, STAGE_H, STAGE_W } from './backgrounds';
import { drawCharacterSprite } from './sprites';

export interface StageCanvasProps {
  speaker: SpeakerRole;
  pose: PoseType;
  camera: CameraAngle;
  isTalking: boolean;
  speedlines: boolean;
  cutIn?: CutInType;
  cutInNonce: number;
  shakeNonce: number;
  integrityScore: number;
  activeEvidence?: EvidenceItem;
  locale: Locale;
  caseNumber: string;
}

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
}

const CUT_IN_COPY: Record<CutInType, { en: string; zh: string; ja: string; bg: string; border: string; text: string }> = {
  OBJECTION: {
    en: 'OBJECTION!',
    zh: '异 议 ！',
    ja: '異 議 あ り ！',
    bg: '#dc2626',
    border: '#fef08a',
    text: '#ffffff',
  },
  HOLD_IT: {
    en: 'HOLD IT!',
    zh: '等 等 ！',
    ja: '待 っ た ！',
    bg: '#0284c7',
    border: '#bae6fd',
    text: '#ffffff',
  },
  TAKE_THAT: {
    en: 'TAKE THAT!',
    zh: '看 招 ！',
    ja: '食 ら え ！',
    bg: '#ea580c',
    border: '#fde047',
    text: '#ffffff',
  },
  GUILTY: {
    en: 'GUILTY!',
    zh: '有 罪 ！',
    ja: '有 罪 ！',
    bg: '#991b1b',
    border: '#fca5a5',
    text: '#fef08a',
  },
  NOT_GUILTY: {
    en: 'NOT GUILTY!',
    zh: '无 罪 ！',
    ja: '無 罪 ！',
    bg: '#15803d',
    border: '#bbf7d0',
    text: '#fef08a',
  },
};

function drawPixelBadgeBar(ctx: CanvasRenderingContext2D, integrityScore: number, locale: Locale) {
  const shields = 5;
  const filled = Math.ceil((Math.max(0, Math.min(100, integrityScore)) / 100) * shields);

  // Solid opaque dark panel so speedlines never bleed through the label
  ctx.fillStyle = '#090d1a';
  ctx.fillRect(6, 6, 114, 18);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 1;
  ctx.strokeRect(6.5, 6.5, 113, 17);

  ctx.fillStyle = '#fef08a';
  ctx.font = 'bold 7px monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(locale === 'zh' ? '清白值' : locale === 'ja' ? '潔白値' : 'INTEGRITY', 11, 15.5);
  ctx.textBaseline = 'alphabetic';

  for (let i = 0; i < shields; i++) {
    const sx = 54 + i * 12;
    const sy = 10;
    const active = i < filled;
    ctx.fillStyle = active ? (integrityScore <= 35 ? '#ef4444' : '#22c55e') : '#334155';
    ctx.fillRect(sx, sy, 9, 9);
    ctx.fillStyle = active ? (integrityScore <= 35 ? '#fca5a5' : '#86efac') : '#1e293b';
    ctx.fillRect(sx + 1, sy + 1, 7, 3);
    ctx.fillStyle = '#09090b';
    ctx.fillRect(sx, sy + 9, 9, 1);
  }
}

function drawCutInOverlay(
  ctx: CanvasRenderingContext2D,
  cutIn: CutInType,
  ageFrames: number,
  locale: Locale,
) {
  if (ageFrames > 58) return;
  const spec = CUT_IN_COPY[cutIn];
  const label = spec[locale];

  if (ageFrames < 4) {
    ctx.fillStyle = `rgba(255, 255, 255, ${0.85 - ageFrames * 0.2})`;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  }

  const scale = ageFrames < 5 ? 1.38 - ageFrames * 0.08 : 1;
  const alpha = ageFrames > 46 ? Math.max(0, (58 - ageFrames) / 12) : 1;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(STAGE_W / 2, STAGE_H / 2 - 6);
  ctx.scale(scale, scale);

  const isVerdictStamp = cutIn === 'GUILTY' || cutIn === 'NOT_GUILTY';

  if (isVerdictStamp) {
    ctx.rotate(-0.08);
    ctx.fillStyle = '#09090b';
    ctx.fillRect(-102, -32, 204, 64);
    ctx.fillStyle = spec.bg;
    ctx.fillRect(-98, -28, 196, 56);
    ctx.strokeStyle = spec.border;
    ctx.lineWidth = 3;
    ctx.strokeRect(-95, -25, 190, 50);

    ctx.fillStyle = '#09090b';
    ctx.font =
      locale === 'zh'
        ? '900 28px "Noto Sans SC", sans-serif'
        : locale === 'ja'
          ? '900 28px "Noto Sans JP", sans-serif'
          : '900 24px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 2, 2);

    ctx.fillStyle = spec.text;
    ctx.fillText(label, 0, 0);
  } else {
    const spikes = 16;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const angle = (i * Math.PI) / spikes;
      const rx = i % 2 === 0 ? 116 : 86;
      const ry = i % 2 === 0 ? 48 : 31;
      const px = Math.cos(angle) * rx;
      const py = Math.sin(angle) * ry;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#09090b';
    ctx.fill();

    ctx.save();
    ctx.scale(0.93, 0.91);
    ctx.fillStyle = spec.border;
    ctx.fill();
    ctx.scale(0.93, 0.91);
    ctx.fillStyle = spec.bg;
    ctx.fill();
    ctx.restore();

    ctx.font =
      locale === 'zh'
        ? '900 28px "Noto Sans SC", sans-serif'
        : locale === 'ja'
          ? '900 28px "Noto Sans JP", sans-serif'
          : '900 23px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#09090b';
    ctx.fillText(label, 2, 2);
    ctx.fillStyle = spec.text;
    ctx.fillText(label, 0, 0);
  }

  ctx.restore();
}

export const StageCanvas: React.FC<StageCanvasProps> = ({
  speaker,
  pose,
  camera,
  isTalking,
  speedlines,
  cutIn,
  cutInNonce,
  shakeNonce,
  integrityScore,
  activeEvidence,
  locale,
  caseNumber,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({
    speaker,
    pose,
    camera,
    isTalking,
    speedlines,
    cutIn,
    integrityScore,
    locale,
    cutInAge: 999,
    shakeFrames: 0,
    confetti: [] as ConfettiParticle[],
  });

  stateRef.current.speaker = speaker;
  stateRef.current.pose = pose;
  stateRef.current.camera = camera;
  stateRef.current.isTalking = isTalking;
  stateRef.current.speedlines = speedlines;
  stateRef.current.cutIn = cutIn;
  stateRef.current.integrityScore = integrityScore;
  stateRef.current.locale = locale;

  useEffect(() => {
    if (cutIn) {
      stateRef.current.cutInAge = 0;
      stateRef.current.shakeFrames = 14;
      if (cutIn === 'NOT_GUILTY') {
        const colors = ['#fde047', '#4ade80', '#60a5fa', '#f472b6', '#ffffff'];
        stateRef.current.confetti = Array.from({ length: 48 }, () => ({
          x: Math.random() * STAGE_W,
          y: -Math.random() * 60,
          vx: (Math.random() - 0.5) * 1.4,
          vy: 1 + Math.random() * 1.6,
          color: colors[Math.floor(Math.random() * colors.length)],
          size: 2 + Math.floor(Math.random() * 2),
        }));
      }
    } else {
      stateRef.current.cutInAge = 999;
    }
  }, [cutIn, cutInNonce]);

  useEffect(() => {
    if (shakeNonce > 0) {
      stateRef.current.shakeFrames = 12;
    }
  }, [shakeNonce]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let tick = 0;

    const render = () => {
      tick += 1;
      const st = stateRef.current;
      ctx.imageSmoothingEnabled = false;

      let shakeX = 0;
      let shakeY = 0;
      if (st.shakeFrames > 0) {
        const amp = Math.ceil(st.shakeFrames / 3);
        shakeX = Math.round((Math.random() - 0.5) * amp * 2.4);
        shakeY = Math.round((Math.random() - 0.5) * amp * 2.4);
        st.shakeFrames -= 1;
      }

      ctx.save();
      ctx.clearRect(0, 0, STAGE_W, STAGE_H);
      ctx.translate(shakeX, shakeY);

      const speedPalette = st.speaker === 'prosecutor' ? 'crimson' : 'blue';
      drawCourtroomBackground(ctx, st.camera, tick, st.speedlines, speedPalette);
      drawCharacterSprite(ctx, st.speaker, st.pose, st.isTalking, tick);

      const slamBounce = st.pose === 'desk_slam' && st.shakeFrames > 4 ? 2 : 0;
      drawCourtroomDesk(ctx, st.camera, tick, slamBounce);

      if (st.confetti.length > 0) {
        for (const p of st.confetti) {
          p.x += p.vx;
          p.y += p.vy;
          if (p.y > STAGE_H + 10) {
            p.y = -6;
            p.x = Math.random() * STAGE_W;
          }
          ctx.fillStyle = p.color;
          ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
        }
      }

      ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
      for (let sy = 0; sy < STAGE_H; sy += 2) {
        ctx.fillRect(0, sy, STAGE_W, 1);
      }

      ctx.restore();

      drawPixelBadgeBar(ctx, st.integrityScore, st.locale);

      if (st.cutIn && st.cutInAge <= 58) {
        drawCutInOverlay(ctx, st.cutIn, st.cutInAge, st.locale);
        st.cutInAge += 1;
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, []);

  const severityColor =
    activeEvidence?.severity === 'critical'
      ? 'border-red-400 bg-red-950/92 text-red-200'
      : activeEvidence?.severity === 'major'
        ? 'border-amber-400 bg-amber-950/92 text-amber-200'
        : 'border-sky-400 bg-sky-950/92 text-sky-200';

  // Smart positioning: never cover the speaking character's face!
  // Prosecutor stands on the right -> pin exhibit on the left; Defense stands on the left -> pin exhibit on the right.
  const exhibitPositionClass =
    camera === 'prosecutor' ? 'left-3 top-14' : 'right-3 top-10';

  return (
    <div className="relative w-full aspect-video overflow-hidden rounded-t-xl border-2 border-amber-500/70 bg-[#090b14] shadow-[0_0_40px_rgba(245,158,11,0.18)]">
      <canvas
        ref={canvasRef}
        width={STAGE_W}
        height={STAGE_H}
        className="h-full w-full block"
        style={{ imageRendering: 'pixelated' }}
      />

      {/* Top-right Case Number tag */}
      <div className="pointer-events-none absolute right-3 top-2 rounded border border-amber-400/50 bg-slate-950/90 px-2.5 py-0.5 font-mono text-[11px] font-bold tracking-wider text-amber-300">
        {caseNumber}
      </div>

      {/* Picture-in-Picture Real Code Evidence Card (intelligently positioned away from character face) */}
      {activeEvidence && (
        <div
          className={`absolute ${exhibitPositionClass} w-[44%] max-w-[330px] rounded-lg border-2 p-2 shadow-2xl backdrop-blur-sm transition-all duration-200 ${severityColor}`}
        >
          <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-bold">
            <span className="shrink-0 rounded bg-black/60 px-1.5 py-0.5 font-mono text-amber-300">
              {activeEvidence.id}
            </span>
            <span className="truncate font-mono opacity-90">
              {activeEvidence.filePath}:{activeEvidence.lineStart}
            </span>
          </div>
          <div className="mb-1 truncate text-[11px] font-extrabold text-white">
            {activeEvidence.title}
          </div>
          <div className="max-h-[72px] overflow-hidden rounded bg-slate-950/95 p-1.5 font-mono text-[10px] leading-snug">
            {activeEvidence.snippet
              .split('\n')
              .slice(0, 4)
              .map((line, idx) => {
                const cls = line.includes(' + ')
                  ? 'text-emerald-300'
                  : line.includes(' - ')
                    ? 'text-rose-300'
                    : 'text-slate-400';
                return (
                  <div key={idx} className={`truncate whitespace-pre ${cls}`}>
                    {line}
                  </div>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
};
