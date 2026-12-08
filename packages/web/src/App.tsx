import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Cpu,
  Film,
  Gavel,
  Globe,
  Home,
  Loader2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  buildOfflineTrialScript,
  fetchGitHubCase,
  loadPresetTrial,
  runMultiAgentTrial,
  type AgentTraceEntry,
  type CaseInput,
  type Locale,
  type MultiAgentConfig,
  type TrialScript,
} from '@objection-git/core';
import { chiptuneAudio } from './audio/chiptuneEngine';
import { StageCanvas } from './pixel/StageCanvas';
import { CaseLauncher } from './components/CaseLauncher';
import { TrialHUD } from './components/TrialHUD';
import { EvidenceDrawer } from './components/EvidenceDrawer';
import { AgentPipelineBar } from './components/AgentPipelineBar';
import { VerdictPoster } from './components/VerdictPoster';
import { ModelSettingsModal } from './components/ModelSettingsModal';
import { TRANSLATIONS } from './i18n/translations';

type AppView = 'lobby' | 'loading' | 'trial' | 'verdict';

const STORAGE_KEY_AGENT = 'objection_git_agent_config_v1';
const STORAGE_KEY_LOCALE = 'objection_git_locale_v1';

const DEFAULT_AGENT_CONFIG: MultiAgentConfig = {
  enabled: false,
  perRoleOverride: false,
  defaultModel: {
    provider: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
  },
  temperature: 0.75,
};

function loadInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'en';
  const saved = window.localStorage.getItem(STORAGE_KEY_LOCALE);
  if (saved === 'en' || saved === 'zh' || saved === 'ja') return saved;
  const nav = navigator.language.toLowerCase();
  if (nav.startsWith('zh')) return 'zh';
  if (nav.startsWith('ja')) return 'ja';
  return 'en';
}

function loadInitialAgentConfig(): MultiAgentConfig {
  if (typeof window === 'undefined') return DEFAULT_AGENT_CONFIG;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_AGENT);
    if (!raw) return DEFAULT_AGENT_CONFIG;
    return { ...DEFAULT_AGENT_CONFIG, ...(JSON.parse(raw) as Partial<MultiAgentConfig>) };
  } catch {
    return DEFAULT_AGENT_CONFIG;
  }
}

export function App() {
  const [locale, setLocale] = useState<Locale>(loadInitialLocale);
  const [view, setView] = useState<AppView>('lobby');
  const [agentConfig, setAgentConfig] = useState<MultiAgentConfig>(loadInitialAgentConfig);
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cinemaMode, setCinemaMode] = useState(false);

  const [localCliCase, setLocalCliCase] = useState<CaseInput | null>(null);
  const [cliProxyUrl, setCliProxyUrl] = useState<string | undefined>(undefined);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [liveTrace, setLiveTrace] = useState<AgentTraceEntry[]>([]);

  // Active Trial State
  const [script, setScript] = useState<TrialScript | null>(null);
  const [beatIndex, setBeatIndex] = useState(0);
  const [typedLen, setTypedLen] = useState(0);
  const [autoPlay, setAutoPlay] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState<1 | 1.5 | 2>(1);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [cutInNonce, setCutInNonce] = useState(0);
  const [shakeNonce, setShakeNonce] = useState(0);
  const [integrityScore, setIntegrityScore] = useState(100);
  const [judgeDeltaTotal, setJudgeDeltaTotal] = useState(0);
  const [decisionsByBeat, setDecisionsByBeat] = useState<
    Record<string, { choice: 'sustain' | 'overrule'; reply: string }>
  >({});

  // Track which beat already applied damage so prev/next doesn't double-subtract
  const damagedBeatsRef = useRef<Set<string>>(new Set());

  const t = TRANSLATIONS[locale];
  const currentBeat = script ? script.beats[beatIndex] : null;
  const isTyping = Boolean(currentBeat && typedLen < currentBeat.text.length);
  const displayedText = currentBeat ? currentBeat.text.slice(0, typedLen) : '';

  const activeEvidence = useMemo(() => {
    if (!script || !currentBeat?.evidenceId) return undefined;
    return script.evidence.find((e) => e.id === currentBeat.evidenceId);
  }, [script, currentBeat]);

  // Detect local CLI server (`/api/local-case`) on startup
  useEffect(() => {
    let cancelled = false;
    fetch('/api/local-case')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { caseInput?: CaseInput; proxyUrl?: string } | null) => {
        if (!cancelled && data?.caseInput) {
          setLocalCliCase(data.caseInput);
          if (data.proxyUrl) setCliProxyUrl(data.proxyUrl);
        }
      })
      .catch(() => {
        // Static web hosting (GitHub Pages / Vercel) — ignore silently
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist locale (cycles en → zh → ja → en, matching the button label)
  const toggleLocale = () => {
    const next: Locale = locale === 'en' ? 'zh' : locale === 'zh' ? 'ja' : 'en';
    setLocale(next);
    window.localStorage.setItem(STORAGE_KEY_LOCALE, next);
    // If watching a preset case in trial/verdict, hot-reload its localized script cleanly
    if (script && script.engineMode === 'preset') {
      const reloaded = loadPresetTrial(script.metadata.id, next);
      setScript(reloaded);
      setTypedLen(reloaded.beats[Math.min(beatIndex, reloaded.beats.length - 1)]?.text.length ?? 0);
    }
  };

  const handleSaveAgentConfig = (next: MultiAgentConfig) => {
    setAgentConfig(next);
    window.localStorage.setItem(STORAGE_KEY_AGENT, JSON.stringify(next));
  };

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      chiptuneAudio.setMuted(next);
      return next;
    });
  }, []);

  // Enter trial helper
  const beginTrialWithScript = useCallback((nextScript: TrialScript) => {
    chiptuneAudio.unlock();
    damagedBeatsRef.current = new Set();
    setScript(nextScript);
    setBeatIndex(0);
    setTypedLen(0);
    setIntegrityScore(100);
    setJudgeDeltaTotal(0);
    setDecisionsByBeat({});
    setAutoPlay(false);
    setEvidenceOpen(false);
    setErrorMessage(null);
    setView('trial');
  }, []);

  const runCaseInput = useCallback(
    async (input: CaseInput) => {
      chiptuneAudio.unlock();
      setErrorMessage(null);
      const effectiveCfg: MultiAgentConfig = {
        ...agentConfig,
        proxyUrl: cliProxyUrl ?? agentConfig.proxyUrl,
      };

      if (effectiveCfg.enabled && effectiveCfg.defaultModel.model.trim()) {
        setView('loading');
        setLiveTrace([]);
        try {
          const result = await runMultiAgentTrial(input, locale, effectiveCfg, {
            onProgress: (trace) => setLiveTrace(trace),
          });
          beginTrialWithScript(result);
        } catch (err) {
          setErrorMessage(err instanceof Error ? err.message : String(err));
          setView('lobby');
        }
      } else {
        const offlineScript = buildOfflineTrialScript(input, locale);
        beginTrialWithScript(offlineScript);
      }
    },
    [agentConfig, cliProxyUrl, locale, beginTrialWithScript],
  );

  const handleStartPreset = (presetId: string) => {
    const presetScript = loadPresetTrial(presetId, locale);
    beginTrialWithScript(presetScript);
  };

  const handleStartGithub = async (url: string, token?: string) => {
    setErrorMessage(null);
    setView('loading');
    setLiveTrace([
      {
        stage: 'clerk',
        roleLabel:
          locale === 'zh' ? 'GitHub 取证专员' : locale === 'ja' ? 'GitHub 取証係' : 'GitHub Evidence Clerk',
        modelLabel: 'GitHub REST API',
        status: 'running',
        summary:
          locale === 'zh'
            ? `正在拉取 ${url} 的真实代码 Diff...`
            : locale === 'ja'
              ? `${url} から実際のコード diff を取得中...`
              : `Fetching diff from ${url}...`,
      },
    ]);
    try {
      const caseInput = await fetchGitHubCase(url, { githubToken: token });
      await runCaseInput(caseInput);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
      setView('lobby');
    }
  };

  const handleStartPasted = (title: string, diff: string) => {
    void runCaseInput({
      source: 'pasted_diff',
      title,
      commitMessage: title,
      repoName: 'pasted/snippet',
      refLabel: 'working-tree',
      author: 'vibe-coder',
      diff,
    });
  };

  const handleStartLocalCli = () => {
    if (localCliCase) {
      void runCaseInput(localCliCase);
    }
  };

  // Trigger beat audio, BGM, cut-in, screen shake, and integrity bar damage when beat changes
  useEffect(() => {
    if (view !== 'trial' || !currentBeat) return;

    setTypedLen(0);
    if (currentBeat.bgm) {
      chiptuneAudio.playTrack(currentBeat.bgm);
    }
    if (currentBeat.sfx) {
      chiptuneAudio.playSfx(currentBeat.sfx);
    }
    if (currentBeat.cutIn) {
      setCutInNonce((n) => n + 1);
    }
    if (
      currentBeat.pose === 'desk_slam' ||
      currentBeat.pose === 'shocked' ||
      currentBeat.pose === 'gavel' ||
      currentBeat.damageToIntegrity
    ) {
      setShakeNonce((n) => n + 1);
    }
    if (currentBeat.damageToIntegrity && !damagedBeatsRef.current.has(currentBeat.id)) {
      damagedBeatsRef.current.add(currentBeat.id);
      setIntegrityScore((prev) => Math.max(0, prev - (currentBeat.damageToIntegrity ?? 0)));
      if (!currentBeat.sfx) {
        chiptuneAudio.playSfx('damage');
      }
    }
  }, [view, currentBeat]);

  // Reset scroll to top on view transitions so stage always starts cleanly framed
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [view]);

  // Stop BGM when leaving trial
  useEffect(() => {
    if (view === 'lobby') {
      chiptuneAudio.stopBgm();
    }
  }, [view]);

  // Typewriter loop
  useEffect(() => {
    if (view !== 'trial' || !currentBeat) return;
    if (typedLen >= currentBeat.text.length) return;

    const charDelay = Math.round(28 / speedMultiplier);
    const timer = window.setTimeout(() => {
      setTypedLen((prev) => {
        const next = Math.min(currentBeat.text.length, prev + 1);
        const ch = currentBeat.text[prev];
        if (ch && ch !== ' ') {
          chiptuneAudio.playBlip(currentBeat.speaker);
        }
        return next;
      });
    }, charDelay);

    return () => clearTimeout(timer);
  }, [view, currentBeat, typedLen, speedMultiplier]);

  const handleAdvance = useCallback(() => {
    if (!script || !currentBeat) return;
    chiptuneAudio.unlock();

    if (typedLen < currentBeat.text.length) {
      setTypedLen(currentBeat.text.length);
      return;
    }

    const decisionPending = Boolean(currentBeat.interactiveDecision && !decisionsByBeat[currentBeat.id]);
    if (decisionPending) return;

    if (beatIndex < script.beats.length - 1) {
      setBeatIndex((i) => i + 1);
    } else {
      chiptuneAudio.playTrack('verdict');
      setView('verdict');
    }
  }, [script, currentBeat, typedLen, beatIndex, decisionsByBeat]);

  // Auto-play progression
  useEffect(() => {
    if (view !== 'trial' || !autoPlay || !currentBeat || isTyping) return;
    if (currentBeat.interactiveDecision && !decisionsByBeat[currentBeat.id]) return;

    const pauseMs = Math.round(1650 / speedMultiplier);
    const timer = window.setTimeout(() => {
      handleAdvance();
    }, pauseMs);
    return () => clearTimeout(timer);
  }, [view, autoPlay, currentBeat, isTyping, speedMultiplier, decisionsByBeat, handleAdvance]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || modelModalOpen) return;

      if (e.key.toLowerCase() === 'm') {
        toggleMute();
        return;
      }
      if (e.key.toLowerCase() === 'c' && view === 'trial') {
        setCinemaMode((v) => !v);
        return;
      }
      if (view !== 'trial') return;

      if (e.key === ' ' || e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        handleAdvance();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setBeatIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, modelModalOpen, handleAdvance, toggleMute]);

  const handleJudgeDecision = (choice: 'sustain' | 'overrule') => {
    if (!currentBeat?.interactiveDecision) return;
    const dec = currentBeat.interactiveDecision;
    const delta = choice === 'sustain' ? dec.sustainDelta : dec.overruleDelta;
    const reply = choice === 'sustain' ? dec.sustainReply : dec.overruleReply;

    chiptuneAudio.playSfx('gavel');
    setShakeNonce((n) => n + 1);
    setIntegrityScore((prev) => Math.max(0, Math.min(100, prev + delta)));
    setJudgeDeltaTotal((prev) => prev + delta);
    setDecisionsByBeat((prev) => ({
      ...prev,
      [currentBeat.id]: { choice, reply },
    }));
  };

  const finalVerdictScore = script
    ? Math.max(0, Math.min(100, script.verdict.integrityScore + judgeDeltaTotal))
    : 100;

  return (
    <div className="min-h-screen text-slate-100">
      {/* Top Bar */}
      {!cinemaMode && (
        <header className="sticky top-0 z-40 border-b border-amber-500/30 bg-[#080a14]/90 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
            <button
              type="button"
              onClick={() => {
                setView('lobby');
                setCinemaMode(false);
              }}
              className="flex items-center gap-2.5 text-left group"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border-2 border-yellow-300 bg-red-600 shadow-md">
                <Gavel className="h-4 w-4 text-yellow-200" />
              </div>
              <div>
                <div className="font-pixel text-xs text-amber-300 group-hover:text-amber-200 sm:text-sm">
                  Objection<span className="text-red-500">.git</span>
                </div>
                <div className="hidden text-[10px] font-mono text-slate-400 sm:block">
                  SUPREME CODE COURT
                </div>
              </div>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {view !== 'lobby' && (
                <button
                  type="button"
                  onClick={() => setView('lobby')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:border-amber-400"
                >
                  <Home className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t.navHome}</span>
                </button>
              )}

              {view === 'trial' && (
                <button
                  type="button"
                  onClick={() => setCinemaMode(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:border-amber-400"
                >
                  <Film className="h-3.5 w-3.5 text-amber-300" />
                  <span className="hidden sm:inline">{t.navCinemaOff}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setModelModalOpen(true)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                  agentConfig.enabled
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-400'
                }`}
              >
                <Cpu className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t.navModels}</span>
              </button>

              <button
                type="button"
                onClick={toggleMute}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:border-amber-400"
              >
                {muted ? <VolumeX className="h-3.5 w-3.5 text-rose-400" /> : <Volume2 className="h-3.5 w-3.5 text-emerald-400" />}
                <span className="hidden md:inline">{muted ? t.navAudioOff : t.navAudioOn}</span>
              </button>

              <button
                type="button"
                onClick={toggleLocale}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-slate-900 px-2.5 py-1.5 font-mono text-xs font-bold text-amber-300 hover:bg-slate-800"
              >
                <Globe className="h-3.5 w-3.5" />
                {locale === 'en' ? '中文' : locale === 'zh' ? '日本語' : 'EN'}
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Cinema Mode Floating Exit Button */}
      {cinemaMode && (
        <button
          type="button"
          onClick={() => setCinemaMode(false)}
          className="fixed right-4 top-4 z-50 rounded-lg border border-amber-400/60 bg-slate-950/85 px-3 py-1.5 text-xs font-bold text-amber-300 opacity-50 transition hover:opacity-100"
        >
          {t.navCinemaOn} (C)
        </button>
      )}

      <main className={`px-4 ${cinemaMode ? 'flex min-h-screen items-center justify-center py-4' : 'pt-4'}`}>
        {view === 'lobby' && (
          <CaseLauncher
            locale={locale}
            agentConfig={agentConfig}
            localCliCase={localCliCase}
            errorMessage={errorMessage}
            onStartPreset={handleStartPreset}
            onStartGithub={handleStartGithub}
            onStartPasted={handleStartPasted}
            onStartLocalCli={handleStartLocalCli}
            onOpenModelSettings={() => setModelModalOpen(true)}
          />
        )}

        {view === 'loading' && (
          <div className="mx-auto max-w-4xl space-y-6 py-14">
            <div className="court-panel flex flex-col items-center rounded-2xl border-2 border-amber-500/60 p-8 text-center">
              <Loader2 className="h-12 w-12 animate-spin text-amber-400" />
              <h2 className="mt-4 text-xl font-black text-white">{t.deliberatingTitle}</h2>
              <p className="mt-1.5 text-sm text-slate-300">{t.deliberatingDesc}</p>
            </div>
            <AgentPipelineBar trace={liveTrace} locale={locale} />
          </div>
        )}

        {view === 'trial' && script && currentBeat && (
          <div className={`mx-auto w-full space-y-3 ${cinemaMode ? 'max-w-4xl' : 'max-w-[760px] pb-8'}`}>
            {/* Case Header Strip */}
            {!cinemaMode && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/85 px-4 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-red-600/20 px-2 py-0.5 font-mono font-bold text-red-300 border border-red-500/40">
                    {script.engineMode === 'multi_agent_llm'
                      ? t.modeMultiAgent
                      : script.engineMode === 'preset'
                        ? t.modePreset
                        : t.modeOffline}
                  </span>
                  <span className="font-bold text-white">{script.metadata.title}</span>
                  <span className="font-mono text-slate-400">
                    ({script.metadata.repoName} · +{script.metadata.additions}/-{script.metadata.deletions})
                  </span>
                </div>
                <span className="font-mono text-amber-300">
                  {locale === 'zh' ? `清白值 ${integrityScore}%` : locale === 'ja' ? `潔白値 ${integrityScore}%` : `Integrity ${integrityScore}%`}
                </span>
              </div>
            )}

            {/* Pixel Courtroom Stage + Dialogue Box */}
            <div>
              <StageCanvas
                speaker={currentBeat.speaker}
                pose={currentBeat.pose}
                camera={currentBeat.camera}
                isTalking={isTyping}
                speedlines={Boolean(currentBeat.speedlines)}
                cutIn={currentBeat.cutIn}
                cutInNonce={cutInNonce}
                shakeNonce={shakeNonce}
                integrityScore={integrityScore}
                activeEvidence={activeEvidence}
                locale={locale}
                caseNumber={script.verdict.caseNumber}
              />

              <TrialHUD
                beat={currentBeat}
                beatIndex={beatIndex}
                totalBeats={script.beats.length}
                displayedText={displayedText}
                isTyping={isTyping}
                autoPlay={autoPlay}
                speedMultiplier={speedMultiplier}
                evidenceCount={script.evidence.length}
                decisionResult={decisionsByBeat[currentBeat.id] ?? null}
                cinemaMode={cinemaMode}
                locale={locale}
                onAdvance={handleAdvance}
                onPrev={() => setBeatIndex((i) => Math.max(0, i - 1))}
                onToggleAuto={() => setAutoPlay((v) => !v)}
                onCycleSpeed={() =>
                  setSpeedMultiplier((s) => (s === 1 ? 1.5 : s === 1.5 ? 2 : 1))
                }
                onOpenEvidence={() => setEvidenceOpen(true)}
                onSkipToVerdict={() => {
                  chiptuneAudio.playTrack('verdict');
                  setView('verdict');
                }}
                onJudgeDecision={handleJudgeDecision}
              />
            </div>

            {!cinemaMode && <AgentPipelineBar trace={script.agentTrace} locale={locale} compact />}

            <EvidenceDrawer
              open={evidenceOpen}
              evidence={script.evidence}
              highlightedId={currentBeat.evidenceId}
              locale={locale}
              onClose={() => setEvidenceOpen(false)}
            />
          </div>
        )}

        {view === 'verdict' && script && (
          <VerdictPoster
            script={script}
            adjustedScore={finalVerdictScore}
            locale={locale}
            onReplay={() => beginTrialWithScript(script)}
            onBackToLobby={() => setView('lobby')}
          />
        )}
      </main>

      <ModelSettingsModal
        open={modelModalOpen}
        config={agentConfig}
        locale={locale}
        onSave={handleSaveAgentConfig}
        onClose={() => setModelModalOpen(false)}
      />
    </div>
  );
}

export default App;
