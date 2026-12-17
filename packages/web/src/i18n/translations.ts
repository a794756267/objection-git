import type { Locale } from '@objection-git/core';

export interface UIStrings {
  tagline: string;
  subtitle: string;
  zeroKeyBadge: string;
  multiAgentBadge: string;
  cliBadge: string;
  navHome: string;
  navModels: string;
  navAudioOn: string;
  navAudioOff: string;
  navCinemaOn: string;
  navCinemaOff: string;
  presetSectionTitle: string;
  presetSectionHint: string;
  launchPresetBtn: string;
  customSectionTitle: string;
  tabGithub: string;
  tabPaste: string;
  githubUrlPlaceholder: string;
  githubTokenPlaceholder: string;
  githubQuickTry: string;
  githubSubmit: string;
  pasteTitlePlaceholder: string;
  pasteDiffPlaceholder: string;
  pasteLoadCleanSample: string;
  pasteLoadCursedSample: string;
  pasteSubmit: string;
  localCliBannerTitle: string;
  localCliBannerBtn: string;
  deliberatingTitle: string;
  deliberatingDesc: string;
  evidenceBtn: string;
  prevBtn: string;
  nextBtn: string;
  autoPlayOn: string;
  autoPlayOff: string;
  skipToVerdict: string;
  viewVerdictBtn: string;
  backToLobby: string;
  replayTrial: string;
  hotkeyHint: string;
  evidenceDrawerTitle: string;
  evidenceEmpty: string;
  remediationLabel: string;
  verdictHallTitle: string;
  downloadPosterBtn: string;
  copyMarkdownBtn: string;
  copyBadgeBtn: string;
  copiedToast: string;
  chargesHeading: string;
  remediationHeading: string;
  agentSettingsTitle: string;
  agentSettingsDesc: string;
  enableLlmLabel: string;
  enableLlmHint: string;
  perRoleClashLabel: string;
  perRoleClashHint: string;
  providerLabel: string;
  baseUrlLabel: string;
  apiKeyLabel: string;
  modelLabel: string;
  quickPresetLabel: string;
  saveSettingsBtn: string;
  cancelBtn: string;
  prosecutorRole: string;
  defenseRole: string;
  judgeRole: string;
  privacyNote: string;
  modeOffline: string;
  modeMultiAgent: string;
  modePreset: string;
}

export const TRANSLATIONS: Record<Locale, UIStrings> = {
  en: {
    tagline: 'Put Your Spaghetti Code on Trial.',
    subtitle:
      'An Ace Attorney-style Multi-Agent pixel courtroom that cross-examines Git commits, Pull Requests, and vibe-coded diffs—complete with 8-bit chiptune drama and shareable Verdict Posters.',
    zeroKeyBadge: 'Zero API Key Needed',
    multiAgentBadge: '4-Agent Adversarial LLM',
    cliBadge: 'Web + npx CLI',
    navHome: 'Lobby',
    navModels: 'AI Agents',
    navAudioOn: '8-Bit SFX On',
    navAudioOff: 'Muted',
    navCinemaOn: 'Exit Cinema',
    navCinemaOff: 'Cinema Mode',
    presetSectionTitle: 'Featured Courtroom Cases (Instant Play)',
    presetSectionHint: 'No API key required — jump straight into pixel courtroom cross-examination.',
    launchPresetBtn: 'Start Trial',
    customSectionTitle: 'Put Real Code on Trial',
    tabGithub: 'GitHub PR / Commit URL',
    tabPaste: 'Paste git diff / Code',
    githubUrlPlaceholder: 'https://github.com/owner/repo/pull/123 or owner/repo#123',
    githubTokenPlaceholder: 'Optional GitHub Token (only needed for private repos or rate limits)',
    githubQuickTry: 'Try a sample PR format',
    githubSubmit: 'Summon PR to Court',
    pasteTitlePlaceholder: 'Case title or commit message (e.g., fix: final_v2)',
    pasteDiffPlaceholder: 'Paste a unified git diff OR any raw code snippet here...',
    pasteLoadCleanSample: 'Load Clean Code (Plot Twist!)',
    pasteLoadCursedSample: 'Load Cursed Snippet',
    pasteSubmit: 'Begin Cross-Examination',
    localCliBannerTitle: 'Local Git Repository Diff Detected via CLI',
    localCliBannerBtn: 'Put Local Diff on Trial',
    deliberatingTitle: 'Multi-Agent Courtroom Convening...',
    deliberatingDesc: 'Forensic Clerk, Prosecutor, Defense & Judge are reviewing your diff.',
    evidenceBtn: 'Evidence',
    prevBtn: 'Prev',
    nextBtn: 'Next',
    autoPlayOn: 'Auto: ON',
    autoPlayOff: 'Auto: OFF',
    skipToVerdict: 'Skip to Verdict',
    viewVerdictBtn: 'Enter Verdict Hall',
    backToLobby: 'New Case',
    replayTrial: 'Replay Trial',
    hotkeyHint: 'Shortcuts: Space / Click = Advance · ←/→ = Step · M = Mute · C = Cinema',
    evidenceDrawerTitle: 'Forensic Evidence Locker',
    evidenceEmpty: 'Zero forensic violations found! The prosecutor is sweating bullets.',
    remediationLabel: 'Court Remediation Order',
    verdictHallTitle: 'Official Court Verdict & Shareable Poster',
    downloadPosterBtn: 'Download Poster PNG',
    copyMarkdownBtn: 'Copy PR Markdown',
    copyBadgeBtn: 'Copy README Badge',
    copiedToast: 'Copied!',
    chargesHeading: 'Indictment & Charges',
    remediationHeading: 'Mandatory Remediation Checklist',
    agentSettingsTitle: 'Multi-Agent LLM Courtroom Setup',
    agentSettingsDesc:
      'Works 100% offline with our 20-rule forensic engine, OR enable real Multi-Agent LLM battles where different models prosecute, defend, and judge your diff!',
    enableLlmLabel: 'Enable Live Multi-Agent LLM Mode',
    enableLlmHint: 'When off, uses the instant zero-cost local static forensic director.',
    perRoleClashLabel: 'Multi-Model Clash Mode (Assign different models per role!)',
    perRoleClashHint: 'e.g., Claude prosecutes, DeepSeek defends, Gemini judges.',
    providerLabel: 'Provider Protocol',
    baseUrlLabel: 'Base URL',
    apiKeyLabel: 'API Key (optional for Ollama)',
    modelLabel: 'Model Name',
    quickPresetLabel: 'Quick Provider Presets',
    saveSettingsBtn: 'Save Court Config',
    cancelBtn: 'Cancel',
    prosecutorRole: 'Prosecutor (Lint Edgeworth)',
    defenseRole: 'Defense (Vibe Wright)',
    judgeRole: 'Judge (Judge Turing)',
    privacyNote: 'Your API keys are stored strictly in browser localStorage and never sent to any third-party backend.',
    modeOffline: 'Offline Forensic Engine',
    modeMultiAgent: 'Multi-Agent LLM Live',
    modePreset: 'Featured Case',
  },
  zh: {
    tagline: '把你的屎山代码送上《逆转裁判》像素法庭！',
    subtitle:
      '开源多智能体像素代码法庭：把任意 Git Commit、Pull Request 或 Vibe Coding 改动送上法庭，由检察官与辩护律师拍桌对线、行号举证、大喊「异议！」，并生成可一键分享的高清《代码刑事判决书》海报。',
    zeroKeyBadge: '无需 API Key 秒玩',
    multiAgentBadge: '4-Agent 多模型对抗',
    cliBadge: '在线 Web + npx CLI',
    navHome: '开庭大厅',
    navModels: '多智能体配置',
    navAudioOn: '8-Bit 音效开',
    navAudioOff: '已静音',
    navCinemaOn: '退出录屏模式',
    navCinemaOff: '纯净录屏模式',
    presetSectionTitle: '精选代码大案剧场（零门槛秒开庭）',
    presetSectionHint: '无需配置任何密钥，点击即可体验完整像素法庭演出、8-bit 配乐与互动法官裁决。',
    launchPresetBtn: '立即开庭',
    customSectionTitle: '审理真实代码 / GitHub PR',
    tabGithub: 'GitHub PR / Commit 链接',
    tabPaste: '粘贴 git diff 或任意代码',
    githubUrlPlaceholder: '输入 https://github.com/owner/repo/pull/123 或 owner/repo#123',
    githubTokenPlaceholder: '可选 GitHub Token（仅私有仓库或遭遇公开 API 限流时需要）',
    githubQuickTry: '查看链接格式示例',
    githubSubmit: '传唤该 PR 上庭',
    pasteTitlePlaceholder: '案件标题或提交日志（例如：fix: final_v2）',
    pasteDiffPlaceholder: '在此粘贴 git diff 输出，或者直接粘一段想吐槽的源代码...',
    pasteLoadCleanSample: '填入干净好代码（触发无罪反转！）',
    pasteLoadCursedSample: '填入经典屎山样例',
    pasteSubmit: '立刻开庭审理',
    localCliBannerTitle: '已检测到本机 CLI 采集的真实 Git 仓库改动',
    localCliBannerBtn: '一键审判本机代码',
    deliberatingTitle: '多智能体合议庭正在紧急阅卷...',
    deliberatingDesc: '法医书记员、毒舌检察官、辩护律师与大法官正在依次质证与裁决。',
    evidenceBtn: '证物袋',
    prevBtn: '上一幕',
    nextBtn: '下一幕',
    autoPlayOn: '自动播放: 开',
    autoPlayOff: '自动播放: 关',
    skipToVerdict: '直达宣判',
    viewVerdictBtn: '进入宣判大厅',
    backToLobby: '审理新案',
    replayTrial: '重看庭审',
    hotkeyHint: '快捷键：空格 / 点击推进 · ←/→ 翻页 · M 静音 · C 纯净录屏模式',
    evidenceDrawerTitle: '法庭法医证物袋',
    evidenceEmpty: '未检出任何代码违规证物！检察官此刻正汗流浃背。',
    remediationLabel: '法院整改要求',
    verdictHallTitle: '最高代码法院 · 正式宣判与晒图海报',
    downloadPosterBtn: '下载高清判决书 PNG',
    copyMarkdownBtn: '复制 PR Markdown 评论',
    copyBadgeBtn: '复制 README 徽章',
    copiedToast: '已复制！',
    chargesHeading: '起诉罪名清单',
    remediationHeading: '法院强制整改罚单',
    agentSettingsTitle: '多智能体（Multi-Agent）模型配置',
    agentSettingsDesc:
      '默认内置 20 项本地法医规则引擎，0 成本直接开庭；开启真多智能体模式后，可接入任意大模型甚至让不同模型分庭互怼！',
    enableLlmLabel: '启用真实 Multi-Agent 大模型对抗',
    enableLlmHint: '关闭时使用零成本、瞬时响应的本地静态法医剧本引擎。',
    perRoleClashLabel: '多模型分庭混战模式（给检察官/律师/法官分别指定模型！）',
    perRoleClashHint: '例如：Claude 当检察官起诉，DeepSeek 当律师硬洗，Gemini 当大法官量刑。',
    providerLabel: '接口协议',
    baseUrlLabel: '接口地址 (Base URL)',
    apiKeyLabel: 'API Key（本地 Ollama 可留空）',
    modelLabel: '模型名称',
    quickPresetLabel: '一键填入常见服务商预设',
    saveSettingsBtn: '保存法庭配置',
    cancelBtn: '取消',
    prosecutorRole: '检察官（林特·御剑）',
    defenseRole: '辩护律师（成步堂·Vibe）',
    judgeRole: '大法官（图灵大法官）',
    privacyNote: '你的 API Key 仅保存在本机浏览器 localStorage 中，绝不上传至任何第三方服务器。',
    modeOffline: '本地法医引擎 (0 Key)',
    modeMultiAgent: 'Multi-Agent 大模型实时辩论',
    modePreset: '精选经典大案',
  },
  ja: {
    tagline: 'そのスパゲッティコード、法廷でお裁きします。',
    subtitle:
      '逆転裁判風マルチエージェント・ピクセル法廷。Git のコミットや Pull Request、Vibe Coding で生まれた diff を法廷尋問にかけ、8 ビットのチップチューン演出とシェアできる判決ポスター付きでお届けします。',
    zeroKeyBadge: 'API キー不要ですぐ遊べる',
    multiAgentBadge: '4エージェント対抗 LLM',
    cliBadge: 'Web + npx CLI',
    navHome: '法廷ロビー',
    navModels: 'AI エージェント設定',
    navAudioOn: '8ビット効果音 ON',
    navAudioOff: 'ミュート中',
    navCinemaOn: 'シネマモード解除',
    navCinemaOff: 'シネマモード',
    presetSectionTitle: '特選法廷事件ファイル (すぐ開廷)',
    presetSectionHint: 'API キー不要——ピクセル法廷の尋問を今すぐ体験できます。',
    launchPresetBtn: '開廷する',
    customSectionTitle: '本物のコードを法廷へ',
    tabGithub: 'GitHub PR / コミット URL',
    tabPaste: 'git diff / コードを貼り付け',
    githubUrlPlaceholder: 'https://github.com/owner/repo/pull/123 または owner/repo#123',
    githubTokenPlaceholder: 'GitHub トークン (任意：非公開リポジトリやレート制限時のみ必要)',
    githubQuickTry: 'サンプル PR 形式を試す',
    githubSubmit: 'PR を法廷へ召喚',
    pasteTitlePlaceholder: '事件名またはコミットメッセージ (例： fix: final_v2)',
    pasteDiffPlaceholder: 'ここに git diff の出力、または審理したいコードをそのまま貼り付けてください...',
    pasteLoadCleanSample: 'クリーンなコードを読み込む (まさかの展開！)',
    pasteLoadCursedSample: '呪われたコードを読み込む',
    pasteSubmit: '尋問を開始する',
    localCliBannerTitle: 'CLI 経由でローカル Git リポジトリの差分を検出しました',
    localCliBannerBtn: 'ローカル diff を法廷へ',
    deliberatingTitle: 'マルチエージェント合議部、評議中...',
    deliberatingDesc: '法医書記官・検事・弁護士・裁判長があなたの diff を審理しています。',
    evidenceBtn: '証拠品',
    prevBtn: '前へ',
    nextBtn: '次へ',
    autoPlayOn: '自動再生: ON',
    autoPlayOff: '自動再生: OFF',
    skipToVerdict: '判決へスキップ',
    viewVerdictBtn: '判決ホールへ',
    backToLobby: '新しい事件',
    replayTrial: '再審',
    hotkeyHint: 'ショートカット: スペース / クリック = 進む · ←/→ = 移動 · M = ミュート · C = シネマモード',
    evidenceDrawerTitle: '法医証拠品ロッカー',
    evidenceEmpty: '違反ゼロ！検事が汗だくになっています。',
    remediationLabel: '裁判所の改善命令',
    verdictHallTitle: '公式判決 & シェア用ポスター',
    downloadPosterBtn: '判決ポスター (PNG) を保存',
    copyMarkdownBtn: 'PR 用 Markdown をコピー',
    copyBadgeBtn: 'README バッジをコピー',
    copiedToast: 'コピーしました！',
    chargesHeading: '起訴罪名一覧',
    remediationHeading: '改善命令チェックリスト',
    agentSettingsTitle: 'マルチエージェント LLM 法廷の設定',
    agentSettingsDesc:
      '内蔵の 20 ルール法医エンジンで完全オフライン・ゼロコストで開廷。あるいは本物のマルチエージェント LLM 対決を有効化して、検事・弁護士・裁判長に別々のモデルを起用できます！',
    enableLlmLabel: 'ライブ マルチエージェント LLM モードを有効化',
    enableLlmHint: 'オフの間は、即応・ゼロコストのローカル静的法医エンジンを使用します。',
    perRoleClashLabel: 'マルチモデル対決モード (役割ごとに別モデルを指定！)',
    perRoleClashHint: '例： Claude が検事、DeepSeek が弁護士、Gemini が裁判長。',
    providerLabel: 'プロバイダー',
    baseUrlLabel: 'Base URL',
    apiKeyLabel: 'API キー (ローカル Ollama なら空欄可)',
    modelLabel: 'モデル名',
    quickPresetLabel: '主要プロバイダーのプリセットを一括入力',
    saveSettingsBtn: '法廷設定を保存',
    cancelBtn: 'キャンセル',
    prosecutorRole: '検事 (リント・御剣)',
    defenseRole: '弁護士 (成歩堂・ヴァイブ)',
    judgeRole: '裁判長 (チューリング裁判長)',
    privacyNote: 'API キーはブラウザの localStorage にのみ保存され、第三者のサーバーへ送信されることはありません。',
    modeOffline: 'ローカル法医エンジン (キー不要)',
    modeMultiAgent: 'マルチエージェント LLM 対決',
    modePreset: '特選事件ファイル',
  },
};
