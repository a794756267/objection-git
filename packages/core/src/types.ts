export type Locale = 'en' | 'zh' | 'ja';

export type SpeakerRole = 'judge' | 'prosecutor' | 'defense' | 'witness' | 'narrator';

export type CameraAngle = 'defense' | 'prosecutor' | 'judge' | 'witness' | 'wide';

export type PoseType =
  | 'idle'
  | 'talking'
  | 'pointing'
  | 'desk_slam'
  | 'sweating'
  | 'shocked'
  | 'smug'
  | 'gavel';

export type CutInType = 'OBJECTION' | 'HOLD_IT' | 'TAKE_THAT' | 'GUILTY' | 'NOT_GUILTY';

export type BgmTrack = 'lobby' | 'examination' | 'pursuit' | 'verdict' | 'none';

export type SfxType = 'desk_slam' | 'gavel' | 'shock' | 'objection' | 'evidence' | 'verdict' | 'damage';

export type EvidenceCategory = 'security' | 'reliability' | 'maintainability' | 'testing' | 'vibe_sin';

export type EvidenceSeverity = 'critical' | 'major' | 'minor';

export interface EvidenceItem {
  id: string;
  ruleId: string;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  snippet: string;
  category: EvidenceCategory;
  severity: EvidenceSeverity;
  title: string;
  summary: string;
  prosecutorArgument: string;
  defenseExcuse: string;
  remediation: string;
}

export interface InteractiveDecision {
  prompt: string;
  sustainLabel: string;
  overruleLabel: string;
  sustainDelta: number; // e.g. -10 (harsher on code)
  overruleDelta: number; // e.g. +10 (lenient on code)
  sustainReply: string;
  overruleReply: string;
}

export interface TrialBeat {
  id: string;
  speaker: SpeakerRole;
  speakerName: string;
  pose: PoseType;
  camera: CameraAngle;
  text: string;
  cutIn?: CutInType;
  evidenceId?: string;
  damageToIntegrity?: number;
  sfx?: SfxType;
  bgm?: BgmTrack;
  speedlines?: boolean;
  interactiveDecision?: InteractiveDecision;
}

export type VerdictType = 'GUILTY' | 'NOT_GUILTY' | 'PROBATION';
export type VerdictGrade = 'S' | 'A' | 'B' | 'C' | 'D' | 'F';

export interface VerdictCharge {
  title: string;
  severity: EvidenceSeverity;
  fileRef: string;
  category: EvidenceCategory;
}

export interface VerdictSummary {
  verdict: VerdictType;
  integrityScore: number; // 0 - 100
  grade: VerdictGrade;
  caseNumber: string;
  charges: VerdictCharge[];
  prosecutorQuote: string;
  defenseQuote: string;
  judgeClosing: string;
  remediationOrder: string[];
}

export interface CaseMetadata {
  id: string;
  title: string;
  source: 'preset' | 'github_pr' | 'github_commit' | 'pasted_diff' | 'local_git';
  repoName: string;
  refLabel: string;
  author: string;
  commitMessage: string;
  url?: string;
  filesChanged: number;
  additions: number;
  deletions: number;
  timestamp: string;
}

export interface AgentTraceEntry {
  stage: 'clerk' | 'prosecutor' | 'defense' | 'judge';
  roleLabel: string;
  modelLabel: string;
  status: 'pending' | 'running' | 'done' | 'fallback' | 'error';
  summary: string;
  durationMs?: number;
}

export interface TrialScript {
  version: '1.0';
  locale: Locale;
  engineMode: 'preset' | 'offline_forensic' | 'multi_agent_llm';
  metadata: CaseMetadata;
  evidence: EvidenceItem[];
  beats: TrialBeat[];
  verdict: VerdictSummary;
  agentTrace: AgentTraceEntry[];
  rawDiff: string;
}

export interface DiffLine {
  type: 'add' | 'del' | 'context';
  content: string;
  oldLineNumber: number | null;
  newLineNumber: number | null;
}

export interface ParsedDiffHunk {
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface ParsedDiffFile {
  oldPath: string;
  newPath: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  additions: number;
  deletions: number;
  isBinary: boolean;
  isIgnored: boolean;
  hunks: ParsedDiffHunk[];
}

export interface ParsedDiff {
  files: ParsedDiffFile[];
  totalAdditions: number;
  totalDeletions: number;
  ignoredFiles: string[];
  truncated: boolean;
}

export type LLMProviderType = 'openai-compatible' | 'anthropic' | 'gemini' | 'ollama';

export interface RoleModelConfig {
  provider: LLMProviderType;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface MultiAgentConfig {
  enabled: boolean;
  proxyUrl?: string; // Optional local CLI proxy to avoid CORS on custom endpoints
  perRoleOverride: boolean;
  defaultModel: RoleModelConfig;
  prosecutorModel?: RoleModelConfig;
  defenseModel?: RoleModelConfig;
  judgeModel?: RoleModelConfig;
  temperature?: number;
}

export interface CaseInput {
  title?: string;
  repoName?: string;
  refLabel?: string;
  author?: string;
  commitMessage?: string;
  url?: string;
  source: CaseMetadata['source'];
  diff: string;
}
