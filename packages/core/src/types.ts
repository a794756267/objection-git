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

export type EvidenceCategory =
  | 'security'
  | 'reliability'
  | 'maintainability'
  | 'testing'
  | 'vibe_sin'
  | 'logic'
  | 'concurrency'
  | 'resource_leak'
  | 'boundary'
  | 'i18n'
  | 'cross_file';

export type EvidenceSeverity = 'critical' | 'major' | 'minor';

export type FindingVerificationStatus =
  | 'static_hint'
  | 'llm_candidate'
  | 'confirmed'
  | 'rejected'
  | 'uncertain';

export type AttributionType = 'introduced_by_pr' | 'pre_existing' | 'uncertain';

export type ReviewMode = 'fast' | 'deep';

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
  // V2 structured review & verification fields (backwards-compatible optional)
  verificationStatus?: FindingVerificationStatus;
  confidence?: number; // 0.0 - 1.0
  attribution?: AttributionType;
  rootCause?: string;
  triggerCondition?: string;
  impact?: string;
  defenseVerdictReason?: string;
  needsMoreContext?: boolean;
  contextFetched?: string[];
  supportingContext?: string;
  sourceStage?: 'static' | 'prosecutor' | 'merged';
}

export interface HumanFindingOverride {
  findingId: string;
  action: 'accept' | 'reject' | 'mark_uncertain';
  overrideSeverity?: EvidenceSeverity;
  note?: string;
  updatedAt: string;
}

export interface InteractiveDecision {
  findingId?: string;
  prompt: string;
  sustainLabel: string;
  overruleLabel: string;
  sustainDelta: number;
  overruleDelta: number;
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
  findingId?: string;
  title: string;
  severity: EvidenceSeverity;
  fileRef: string;
  category: EvidenceCategory;
  verificationStatus?: FindingVerificationStatus;
  confidence?: number;
}

export interface VerdictSummary {
  verdict: VerdictType;
  integrityScore: number; // 0 - 100
  grade: VerdictGrade;
  caseNumber: string;
  isIncompleteReview?: boolean;
  incompleteReason?: string;
  charges: VerdictCharge[];
  rejectedFindingsCount?: number;
  uncertainFindingsCount?: number;
  prosecutorQuote: string;
  defenseQuote: string;
  judgeClosing: string;
  remediationOrder: string[];
}

export type SkipReasonCode =
  | 'ignored_lock_or_build'
  | 'binary_file'
  | 'pure_rename_no_changes'
  | 'missing_patch_recovered'
  | 'missing_patch_oversized'
  | 'missing_patch_unavailable'
  | 'parser_safety_cap'
  | 'llm_budget_exhausted'
  | 'llm_chunk_failed';

export interface SkippedFileRecord {
  filePath: string;
  reasonCode: SkipReasonCode;
  detail: string;
}

export interface ReviewCoverage {
  totalFilesInPr: number;
  fetchedFilesCount: number;
  parsedFilesCount: number;
  staticAnalyzedFilesCount: number;
  llmReviewedFilesCount: number;
  fullyReviewedFiles: string[];
  partiallyReviewedFiles: string[];
  skippedFiles: SkippedFileRecord[];
  reviewableFilesCount: number;
  fileCoverageRatio: number; // 0 - 1 across reviewable source files
  completionStatus: 'complete' | 'partial' | 'degraded_offline';
  completionNote: string;
}

export interface ApiCallMetric {
  stage: string;
  model: string;
  durationMs: number;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  cachedTokens: number;
  totalTokens: number;
  success: boolean;
  error?: string;
}

export interface ReviewTelemetry {
  reviewMode: ReviewMode;
  totalDurationMs: number;
  apiCallsCount: number;
  failedCallsCount: number;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  cachedTokens: number;
  totalTokens: number;
  contextFilesRead: string[];
  chunksProcessed: number;
  chunksTotal: number;
  currentStage?: string;
  currentFile?: string;
  calls: ApiCallMetric[];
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
  baseSha?: string;
  headSha?: string;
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
  filesProcessed?: number;
  filesTotal?: number;
  currentFile?: string;
  tokensUsed?: number;
}

export interface TrialScript {
  version: '1.0' | '2.0';
  locale: Locale;
  engineMode: 'preset' | 'offline_forensic' | 'multi_agent_llm';
  reviewMode?: ReviewMode;
  metadata: CaseMetadata;
  evidence: EvidenceItem[]; // Confirmed + Uncertain active exhibits
  allFindings?: EvidenceItem[]; // Complete audit ledger including rejected & static hints
  coverage?: ReviewCoverage;
  telemetry?: ReviewTelemetry;
  aiOriginalVerdict?: VerdictSummary;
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
  ignoreReason?: string;
  hunks: ParsedDiffHunk[];
  rawCharLength?: number;
}

export interface ParsedDiff {
  files: ParsedDiffFile[];
  allFiles?: ParsedDiffFile[];
  totalAdditions: number;
  totalDeletions: number;
  ignoredFiles: string[];
  binaryFiles?: string[];
  emptyRenameFiles?: string[];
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
  reviewMode?: ReviewMode;
  reasoningEffort?: 'low' | 'medium' | 'high';
  maxApiCalls?: number;
  maxConcurrency?: number;
  requestTimeoutMs?: number;
  proxyUrl?: string;
  githubToken?: string;
  perRoleOverride: boolean;
  defaultModel: RoleModelConfig;
  prosecutorModel?: RoleModelConfig;
  defenseModel?: RoleModelConfig;
  judgeModel?: RoleModelConfig;
  temperature?: number;
}

export interface FetchedFileMeta {
  filename: string;
  previousFilename?: string;
  status: string;
  additions: number;
  deletions: number;
  hasPatch: boolean;
  skipReason?: SkipReasonCode;
  skipDetail?: string;
}

export interface ContextFileReadRequest {
  filePath: string;
  revision?: 'head' | 'base';
  lineStart?: number;
  lineEnd?: number;
  symbolHint?: string;
}

export interface ContextFileSnippet {
  filePath: string;
  revision: 'head' | 'base';
  sha?: string;
  lineStart: number;
  lineEnd: number;
  totalLines: number;
  content: string;
  truncated: boolean;
}

export interface ContextProvider {
  readFile(req: ContextFileReadRequest): Promise<ContextFileSnippet | null>;
}

export interface CaseInput {
  title?: string;
  repoName?: string;
  refLabel?: string;
  author?: string;
  commitMessage?: string;
  url?: string;
  baseSha?: string;
  headSha?: string;
  totalFilesInPr?: number;
  fetchedFiles?: FetchedFileMeta[];
  preSkippedFiles?: SkippedFileRecord[];
  contextProvider?: ContextProvider;
  source: CaseMetadata['source'];
  diff: string;
}
