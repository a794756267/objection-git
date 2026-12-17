import type { Locale, ReviewMode } from '@objection-git/core';

export interface CliOptions {
  help: boolean;
  version: boolean;
  staged: boolean;
  commit?: string;
  range?: string;
  pr?: string;
  ci: boolean;
  markdown: boolean;
  failOnGuilty: boolean;
  llm: boolean;
  mode: ReviewMode;
  maxCalls?: number;
  noOpen: boolean;
  port: number;
  lang: Locale;
  cwd: string;
}

export function detectDefaultLocale(): Locale {
  const envLang = (process.env.LC_ALL || process.env.LANG || '').toLowerCase();
  if (envLang.startsWith('zh')) return 'zh';
  if (envLang.startsWith('ja')) return 'ja';
  return 'en';
}

export function parseCliArgs(argv: string[], defaultCwd = process.cwd()): CliOptions {
  const opts: CliOptions = {
    help: false,
    version: false,
    staged: false,
    ci: false,
    markdown: false,
    failOnGuilty: false,
    llm: false,
    mode: 'deep',
    noOpen: false,
    port: 4173,
    lang: detectDefaultLocale(),
    cwd: defaultCwd,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '-v' || arg === '--version') {
      opts.version = true;
    } else if (arg === '--staged' || arg === '--cached') {
      opts.staged = true;
    } else if (arg === '--ci' || arg === '--terminal') {
      opts.ci = true;
    } else if (arg === '--markdown' || arg === '--md') {
      opts.markdown = true;
      opts.ci = true;
    } else if (arg === '--fail-on-guilty') {
      opts.failOnGuilty = true;
    } else if (arg === '--llm') {
      opts.llm = true;
    } else if (arg === '--mode' && argv[i + 1]) {
      const m = argv[++i].toLowerCase();
      opts.mode = m === 'fast' ? 'fast' : 'deep';
    } else if (arg === '--max-calls' && argv[i + 1]) {
      const n = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(n) && n > 0) opts.maxCalls = n;
    } else if (arg === '--no-open') {
      opts.noOpen = true;
    } else if (arg === '--commit' && argv[i + 1]) {
      opts.commit = argv[++i];
    } else if (arg === '--range' && argv[i + 1]) {
      opts.range = argv[++i];
    } else if (arg === '--pr' && argv[i + 1]) {
      opts.pr = argv[++i];
    } else if (arg === '--lang' && argv[i + 1]) {
      const val = argv[++i].toLowerCase();
      opts.lang = val.startsWith('zh') ? 'zh' : val.startsWith('ja') ? 'ja' : 'en';
    } else if (arg === '--port' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(parsed) && parsed > 0 && parsed < 65536) {
        opts.port = parsed;
      }
    } else if (arg === '--cwd' && argv[i + 1]) {
      opts.cwd = argv[++i];
    }
  }

  return opts;
}

export const CLI_HELP_TEXT = `
⚖️  Objection.git V2 — Intelligent Multi-Agent Code Courtroom

Usage:
  npx objection-git [options]

Options:
  --staged              Put staged changes (git diff --cached) on trial
  --commit <ref>        Put a specific commit on trial (e.g. HEAD~1)
  --range <a..b>        Put a commit range on trial (e.g. main..HEAD)
  --pr <url|ref>        Put a public GitHub PR/commit on trial (e.g. owner/repo#42)
  --ci, --terminal      Run courtroom verdict directly in terminal (no browser)
  --llm                 Enable V2 Multi-Agent LLM review in CLI (uses LLM_API_KEY / OPENAI_API_KEY)
  --mode <fast|deep>    Review mode when --llm is enabled (default: deep)
  --max-calls <n>       Max LLM API calls budget for this review
  --markdown, --md      Output verdict as GitHub PR-ready Markdown
  --fail-on-guilty      Exit with status code 1 if verdict is GUILTY
  --lang <en|zh|ja>     Courtroom language (en, zh, or ja)
  --port <number>       Port for local pixel courtroom server (default: 4173)
  --no-open             Start local server without launching browser
  --cwd <path>          Target Git repository directory
  -h, --help            Show this help message
  -v, --version         Show version
`;
