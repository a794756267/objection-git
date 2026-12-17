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
  applyHumanOverridesToScript,
  buildOfflineTrialScript,
  fetchGitHubCase,
  loadPresetTrial,
  reReviewSingleFinding,
  runMultiAgentTrial,
  type AgentTraceEntry,
  type CaseInput,
  type ContextFileSnippet,
  type ContextProvider,
  type HumanFindingOverride,
  type Locale,
  type MultiAgentConfig,
  type ReviewTelemetry,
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
  reviewMode: 'deep',
  maxApiCalls: 12,
  maxConcurrency: 3,
  perRoleOverride: false,
  defaultModel: {
    provider: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
  },
  temperature: 0.2,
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

function createCliHttpContextProvider(): ContextProvider {
  return {
    async readFile(req): Promise<ContextFileSnippet | null> {
      try {
        const res = await fetch('/api/local-context', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(req),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { snippet?: ContextFileSnippet | null };
        return data.snippet ?? null;
      } catch {
        return null;
      }
    },
  };
}

export function App() {
  const [locale, setLocale] = useState<Locale>(loadInitialLocale);

  // Keep <html lang> in step with the UI locale so :lang(ja) picks the JP font
  // stack and screen readers announce the right language.
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  const [view, setView] = useState<AppView>('lobby');
  const [agentConfig, setAgentConfig] = useState<MultiAgentConfig>(loadInitialAgentConfig);
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cinemaMode, setCinemaMode] = useState(false);

  const [localCliCase, setLocalCliCase] = useState<CaseInput | null>(null);
  const [cliProxyUrl, setCliProxyUrl] = useState<string | undefined>(undefined);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [liveTrace, setLiveTrace] = useState<AgentTraceEntry[]>([]);
  const [liveTelemetry, setLiveTelemetry] = useState<ReviewTelemetry | undefined>(undefined);

  // Active Trial & Idempotent Human-in-the-Loop State
  const [baseScript, setBaseScript] = useState<TrialScript | null>(null);
  const [humanOverrides, setHumanOverrides] = useState<Record<string, HumanFindingOverride>>({});
  const [reReviewingId, setReReviewingId] = useState<string | null>(null);
  const activeContextProviderRef = useRef<ContextProvider | undefined>(undefined);

  const [beatIndex, setBeatIndex] = useState(0);
  const [typedLen, setTypedLen] = useState(0);
  const [autoPlay, setAutoPlay] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState<1 | 1.5 | 2>(1);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [cutInNonce, setCutInNonce] = useState(0);
  const [shakeNonce, setShakeNonce] = useState(0);
  const [stageIntegrityScore, setStageIntegrityScore] = useState(100);
  const [decisionsByBeat, setDecisionsByBeat] = useState<
    Record<string, { choice: 'sustain' | 'overrule'; reply: string }>
  >({});

  const damagedBeatsRef = useRef<Set<string>>(new Set());

  // Canonical effective script reflecting any idempotent human overrides
  const script = useMemo(() => {
    if (!baseScript) return null;
    if (Object.keys(humanOverrides).length === 0) return baseScript;
    return applyHumanOverridesToScript(baseScript, humanOverrides);
  }, [baseScript, humanOverrides]);

  const t = TRANSLATIONS[locale];
  const currentBeat = script ? script.beats[beatIndex] : null;
  const isTyping = Boolean(currentBeat && typedLen < currentBeat.text.length);
  const displayedText = currentBeat ? currentBeat.text.slice(0, typedLen) : '';

  const activeEvidence = useMemo(() => {
    if (!script || !currentBeat?.evidenceId) return undefined;
    return (
      script.evidence.find((e) => e.id === currentBeat.evidenceId) ??
      script.allFindings?.find((e) => e.id === currentBeat.evidenceId)
    );
  }, [script, currentBeat]);

  // Detect local CLI server (`/api/local-case`) on startup
  useEffect(() => {
    let cancelled = false;
    fetch('/api/local-case')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            caseInput?: CaseInput;
            proxyUrl?: string;
            hasContextEndpoint?: boolean;
          } | null,
        ) => {
          if (!cancelled && data?.caseInput) {
            const hydrated: CaseInput = {
              ...data.caseInput,
              contextProvider: data.hasContextEndpoint ? createCliHttpContextProvider() : undefined,
            };
            setLocalCliCase(hydrated);
            if (data.proxyUrl) setCliProxyUrl(data.proxyUrl);
          }
        },
      )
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
    if (baseScript && baseScript.engineMode === 'preset') {
      const reloaded = loadPresetTrial(baseScript.metadata.id, next);
      setBaseScript(reloaded);
      setHumanOverrides({});
      setTypedLen(reloaded.beats[Math.min(beatIndex, reloaded.beats.length - 1)]?.text.length ?? 0);
    }
  };

  const handleSaveAgentConfig = (next: MultiAgentConfig) => {
    setAgentConfig(next);
    window.localStorage.setItem(STORAGE_KEY_AGENT, JSON.stringify(next));
  };

  const handleToggleReviewMode = () => {
    const nextMode = (agentConfig.reviewMode ?? 'deep') === 'deep' ? 'fast' : 'deep';
    handleSaveAgentConfig({
      ...agentConfig,
      reviewMode: nextMode,
      maxApiCalls: nextMode === 'fast' ? 4 : 12,
    });
  };

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      chiptuneAudio.setMuted(next);
      return next;
    });
  }, []);

  const beginTrialWithScript = useCallback((nextScript: TrialScript) => {
    chiptuneAudio.unlock();
    damagedBeatsRef.current = new Set();
    setBaseScript(nextScript);
    setHumanOverrides({});
    setBeatIndex(0);
    setTypedLen(0);
    setStageIntegrityScore(100);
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
      activeContextProviderRef.current = input.contextProvider;

      const effectiveCfg: MultiAgentConfig = {
        ...agentConfig,
        proxyUrl: cliProxyUrl ?? agentConfig.proxyUrl,
      };

      if (effectiveCfg.enabled && effectiveCfg.defaultModel.model.trim()) {
        setView('loading');
        setLiveTrace([]);
        setLiveTelemetry(undefined);
        try {
          const result = await runMultiAgentTrial(input, locale, effectiveCfg, {
            onProgress: (trace, tel) => {
              setLiveTrace(trace);
              if (tel) setLiveTelemetry(tel);
            },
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
    activeContextProviderRef.current = undefined;
    const presetScript = loadPresetTrial(presetId, locale);
    beginTrialWithScript(presetScript);
  };

  const handleStartGithub = async (url: string, token?: string) => {
    setErrorMessage(null);
    setView('loading');
    setLiveTelemetry(undefined);
    setLiveTrace([
      {
        stage: 'clerk',
        roleLabel:
          locale === 'zh' ? 'GitHub 全量取证书记员' : locale === 'ja' ? 'GitHub 全量取証書記官' : 'GitHub Evidence Clerk',
        modelLabel: 'GitHub Paginated REST API',
        status: 'running',
        summary:
          locale === 'zh'
            ? `正在分页拉取 ${url} 的完整代码 Diff...`
            : locale === 'ja'
              ? `${url} のコード diff 全体をページ単位で取得中...`
              : `Fetching paginated diff from ${url}...`,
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

  // Idempotent per-finding Human-in-the-Loop override handler
  const handleUpdateHumanOverride = useCallback(
    (
      findingId: string,
      override: Omit<HumanFindingOverride, 'findingId' | 'updatedAt'> | null,
    ) => {
      setHumanOverrides((prev) => {
        if (!override) {
          const copy = { ...prev };
          delete copy[findingId];
          return copy;
        }
        return {
          ...prev,
          [findingId]: {
            findingId,
            ...override,
            updatedAt: new Date().toISOString(),
          },
        };
      });
    },
    [],
  );

  const handleReReviewFinding = useCallback(
    async (findingId: string) => {
      if (!baseScript || !agentConfig.enabled) return;
      setReReviewingId(findingId);
      try {
        const effectiveCfg: MultiAgentConfig = {
          ...agentConfig,
          proxyUrl: cliProxyUrl ?? agentConfig.proxyUrl,
        };
        const updated = await reReviewSingleFinding({
          script: baseScript,
          findingId,
          config: effectiveCfg,
          contextProvider: activeContextProviderRef.current,
        });
        setBaseScript(updated);
        // Clear stale manual override on re-reviewed finding so fresh AI ruling is visible
        handleUpdateHumanOverride(findingId, null);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : String(err));
      } finally {
        setReReviewingId(null);
      }
    },
    [baseScript, agentConfig, cliProxyUrl, handleUpdateHumanOverride],
  );

  // Trigger beat audio, BGM, cut-in, screen shake, and dramatic stage bar animation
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
      setStageIntegrityScore((prev) => Math.max(0, prev - (currentBeat.damageToIntegrity ?? 0)));
      if (!currentBeat.sfx) {
        chiptuneAudio.playSfx('damage');
      }
    }
  }, [view, currentBeat]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [view]);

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

  useEffect(() => {
    if (view !== 'trial' || !autoPlay || !currentBeat || isTyping) return;
    if (currentBeat.interactiveDecision && !decisionsByBeat[currentBeat.id]) return;

    const pauseMs = Math.round(1650 / speedMultiplier);
    const timer = window.setTimeout(() => {
      handleAdvance();
    }, pauseMs);
    return () => clearTimeout(timer);
  }, [view, autoPlay, currentBeat, isTyping, speedMultiplier, decisionsByBeat, handleAdvance]);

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
    const reply = choice === 'sustain' ? dec.sustainReply : dec.overruleReply;
    const targetFindingId = dec.findingId ?? currentBeat.evidenceId;

    chiptuneAudio.playSfx('gavel');
    setShakeNonce((n) => n + 1);

    if (targetFindingId) {
      handleUpdateHumanOverride(targetFindingId, {
        action: choice === 'sustain' ? 'accept' : 'reject',
      });
    }

    setDecisionsByBeat((prev) => ({
      ...prev,
      [currentBeat.id]: { choice, reply },
    }));
  };

  // Sync displayed stage integrity bar cleanly when overrides change or on final judge beat
  const displayedStageScore =
    script && (Object.keys(humanOverrides).length > 0 || beatIndex === script.beats.length - 1)
      ? script.verdict.integrityScore
      : stageIntegrityScore;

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
                  SUPREME CODE COURT · V2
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
            onToggleReviewMode={handleToggleReviewMode}
          />
        )}

        {view === 'loading' && (
          <div className="mx-auto max-w-4xl space-y-6 py-14">
            <div className="court-panel flex flex-col items-center rounded-2xl border-2 border-amber-500/60 p-8 text-center">
              <Loader2 className="h-12 w-12 animate-spin text-amber-400" />
              <h2 className="mt-4 text-xl font-black text-white">{t.deliberatingTitle}</h2>
              <p className="mt-1.5 text-sm text-slate-300">{t.deliberatingDesc}</p>
            </div>
            <AgentPipelineBar trace={liveTrace} telemetry={liveTelemetry} locale={locale} />
          </div>
        )}

        {view === 'trial' && script && currentBeat && (
          <div className={`mx-auto w-full space-y-3 ${cinemaMode ? 'max-w-4xl' : 'max-w-[760px] pb-8'}`}>
            {!cinemaMode && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/85 px-4 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-red-600/20 px-2 py-0.5 font-mono font-bold text-red-300 border border-red-500/40">
                    {script.engineMode === 'multi_agent_llm'
                      ? `${t.modeMultiAgent} (${(script.reviewMode ?? 'deep').toUpperCase()})`
                      : script.engineMode === 'preset'
                        ? t.modePreset
                        : t.modeOffline}
                  </span>
                  <span className="font-bold text-white">{script.metadata.title}</span>
                  <span className="font-mono text-slate-400">
                    ({script.metadata.repoName} · {script.metadata.filesChanged} files · +{script.metadata.additions}/-{script.metadata.deletions})
                  </span>
                </div>
                <span className="font-mono text-amber-300">
                  {locale === 'zh'
                    ? `清白值 ${displayedStageScore}%`
                    : locale === 'ja'
                      ? `潔白値 ${displayedStageScore}%`
                      : `Integrity ${displayedStageScore}%`}
                </span>
              </div>
            )}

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
                integrityScore={displayedStageScore}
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

            {!cinemaMode && (
              <AgentPipelineBar
                trace={script.agentTrace}
                telemetry={script.telemetry}
                coverage={script.coverage}
                locale={locale}
                compact
              />
            )}
          </div>
        )}

        {view === 'verdict' && script && (
          <VerdictPoster
            script={script}
            hasHumanOverrides={Object.keys(humanOverrides).length > 0}
            locale={locale}
            onOpenEvidence={() => setEvidenceOpen(true)}
            onResetHumanOverrides={() => setHumanOverrides({})}
            onReplay={() => beginTrialWithScript(baseScript ?? script)}
            onBackToLobby={() => setView('lobby')}
          />
        )}

        {script && (
          <EvidenceDrawer
            open={evidenceOpen}
            evidence={script.evidence}
            allFindings={script.allFindings}
            humanOverrides={humanOverrides}
            canReReviewWithLlm={Boolean(agentConfig.enabled && script.engineMode === 'multi_agent_llm')}
            reReviewingId={reReviewingId}
            highlightedId={currentBeat?.evidenceId}
            locale={locale}
            onUpdateOverride={handleUpdateHumanOverride}
            onReReviewFinding={(fid) => void handleReReviewFinding(fid)}
            onClose={() => setEvidenceOpen(false)}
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
