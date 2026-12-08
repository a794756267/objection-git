import { formatHunkSnippet } from './diffParser.js';
import type {
  CaseMetadata,
  EvidenceCategory,
  EvidenceItem,
  EvidenceSeverity,
  Locale,
  ParsedDiff,
  ParsedDiffFile,
} from './types.js';

interface LocalizedCopy {
  en: string;
  zh: string;
  ja: string;
}

interface LineRuleDefinition {
  id: string;
  category: EvidenceCategory;
  severity: EvidenceSeverity;
  pattern: RegExp;
  excludePattern?: RegExp;
  onlyFilePattern?: RegExp;
  title: LocalizedCopy;
  summary: LocalizedCopy;
  prosecutorArgument: LocalizedCopy;
  defenseExcuse: LocalizedCopy;
  remediation: LocalizedCopy;
}

const LINE_RULES: LineRuleDefinition[] = [
  {
    id: 'hardcoded-secret',
    category: 'security',
    severity: 'critical',
    pattern:
      /(?:api[_-]?key|secret[_-]?key|access[_-]?token|admin[_-]?token|private[_-]?key|password|passwd|jwt[_-]?secret)\s*[:=]\s*['"`][A-Za-z0-9_\-./+=]{6,}['"`]|sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}/i,
    excludePattern: /process\.env|import\.meta\.env|example|placeholder|your[_-]?key|changeme|dummy|mock/i,
    title: {
      en: 'First-Degree Hardcoded Secret Leakage',
      zh: '一等硬编码密钥泄露罪',
      ja: '機密情報ハードコード罪（一等）',
    },
    summary: {
      en: 'Plaintext credential or API token committed directly into source code.',
      zh: '将明文密钥、密码或 API Token 直接写死并提交进源码仓库。',
      ja: '平文のクレデンシャルや API トークンをソースコードに直接書き込んでコミットしています。',
    },
    prosecutorArgument: {
      en: 'Look at that hardcoded credential sitting in broad daylight! Bots on GitHub scrape secrets in under 12 seconds. Were you trying to sponsor a crypto-miner’s cloud bill?!',
      zh: '庭上请看！明文密钥就这么大摇大摆地躺在代码里！GitHub 爬虫不到 12 秒就能把账号刷爆，被告你是打算给挖矿黑客发年终奖吗？！',
      ja: '法廷御覧！平文の認証情報がこれほど堂々とコードに転がっています！GitHub のボットは 12 秒足らずで秘密情報をかき集めます。被告、マイニング業者のクラウド代を奢るつもりですか！？',
    },
    defenseExcuse: {
      en: 'Your Honor, my client merely left a... "high-availability fallback credential" for rapid local prototyping! Surely nobody reads private repos, right?!',
      zh: '法官大人，我方当事人只是为了本地调试顺手放了个“高可用兜底凭证”！而且……这只是个测试号，应该没人会扫到的吧？！',
      ja: '裁判長、被告はローカル開発を速くするための……いわば「高可用フェイルオーバー認証情報」を置いただけです！プライベートリポジトリなんて誰も読みませんよね！？',
    },
    remediation: {
      en: 'Revoke and rotate the leaked credential immediately, move secrets to environment variables, and scrub Git history.',
      zh: '立即吊销并轮换已泄露的密钥，改为从环境变量或密钥管理服务读取，并清理 Git 历史记录。',
      ja: '直ちに漏洩した認証情報を失効・ローテーションし、環境変数やシークレット管理サービスから読み込むよう改めたうえで、Git 履歴を消去してください。',
    },
  },
  {
    id: 'empty-catch',
    category: 'reliability',
    severity: 'critical',
    pattern: /catch\s*(?:\([^)]*\))?\s*\{\s*(?:\/\/[^\n]*)?\s*\}/,
    title: {
      en: 'Silent Exception Swallowing (Murder of Stack Traces)',
      zh: '恶意吞噬异常罪（堆栈灭口案）',
      ja: '例外黙殺罪（スタックトレース殺人事件）',
    },
    summary: {
      en: 'An empty catch block silently swallows runtime errors without logging or recovery.',
      zh: '空的 catch 代码块静默吞掉了所有运行时异常，既不记录日志也不做兜底处理。',
      ja: '空の catch ブロックがランタイムエラーを例外ログもフォールバック処理もなしに握りつぶしています。',
    },
    prosecutorArgument: {
      en: 'An empty catch block! When payments fail or databases explode at 3 AM, this code smiles politely and returns HTTP 200. That is premeditated observability sabotage!',
      zh: '一个空荡荡的 catch 块！凌晨三点支付炸了、数据库断了，这段代码还会微笑着返回成功。这是蓄意谋杀可观测性、毁尸灭迹！',
      ja: '空っぽの catch ブロック！深夜 3 時に決済が落ちても DB が爆発しても、このコードはニッコリ笑って 200 を返します。これは計画的なオブザーバビリティ殺人です！',
    },
    defenseExcuse: {
      en: 'Objection, Your Honor! If an exception is never thrown in production, technically the crash rate is ZERO percent! That is what we call "radical resilience"!',
      zh: '反对！法官大人，只要把异常吞了，监控面板上的报错率就是 0%！这在业内叫做“极致防崩溃架构”！',
      ja: '異議あり、裁判長！例外を握りつぶせば、監視ダッシュボードに映るエラー率は技術的に 0%！これぞ業界で言う「究極の耐障害アーキテクチャ」です！',
    },
    remediation: {
      en: 'Log the structured error with context, rethrow or return an explicit failure state, and alert on unexpected exceptions.',
      zh: '在 catch 块中记录带上下文的结构化错误日志，显式返回失败状态或向上抛出，杜绝静默失败。',
      ja: 'catch ブロックでは文脈付きの構造化エラーログを記録し、失敗状態を明示的に返すか再スローして、サイレント障害を根絶してください。',
    },
  },
  {
    id: 'sql-injection',
    category: 'security',
    severity: 'critical',
    pattern:
      /(?:SELECT|INSERT|UPDATE|DELETE)\b[^;\n]*(?:\$\{[^}]+\}|['"`]\s*\+\s*[A-Za-z_$][\w.$]*)/i,
    title: {
      en: 'Reckless SQL Injection Endangerment',
      zh: '重度 SQL 注入危害公共数据罪',
      ja: 'SQL インジェクション重大過失罪',
    },
    summary: {
      en: 'Dynamic SQL query constructed via string interpolation or concatenation.',
      zh: '通过字符串拼接或模板插值直接构造 SQL 语句，存在严重注入风险。',
      ja: '文字列連結やテンプレート補間で SQL を直接組み立てており、深刻なインジェクションの危険があります。',
    },
    prosecutorArgument: {
      en: 'String-interpolated SQL in the year 2026?! Little Bobby Tables is weeping tears of joy right now! One malicious quote and the entire production database evaporates!',
      zh: '2026 年了还在手拼 SQL 字符串？！黑客敲一个单引号就能把整张生产库表 `DROP` 干净，被告你是嫌运维同事太清闲吗？！',
      ja: '2026 年になっても文字列連結で SQL を組むのですか！？攻撃者がシングルクォート 1 つで本番テーブルを `DROP` し放題ですよ。被告、運用チームが暇すぎるとでも！？',
    },
    defenseExcuse: {
      en: 'Hold it! Our users are trustworthy, law-abiding citizens who would never type a semicolon into a search box... probably!',
      zh: '等等！我们的用户都是遵纪守法的良民，怎么可能往输入框里敲单引号和分号呢……大概吧！',
      ja: '待った！うちのユーザーは法を守る善良な市民です。検索ボックスにセミコロンなんて打つはずが……た、たぶん！',
    },
    remediation: {
      en: 'Use parameterized queries, prepared statements, or a query builder/ORM with bound parameters.',
      zh: '一律改用参数化查询（Prepared Statements）或带参数绑定的 ORM / Query Builder。',
      ja: 'プレースホルダを使うプリペアドステートメント、またはパラメータバインディング付きの ORM / クエリビルダーに統一してください。',
    },
  },
  {
    id: 'eval-exec',
    category: 'security',
    severity: 'critical',
    pattern: /\b(?:eval|new\s+Function)\s*\(/,
    title: {
      en: 'Unlicensed Arbitrary Code Execution (eval)',
      zh: '非法调用 eval 任意代码执行罪',
      ja: 'eval による無認可任意コード実行罪',
    },
    summary: {
      en: 'Dynamic evaluation of code strings opens severe RCE and XSS attack vectors.',
      zh: '使用 eval 或 new Function 动态执行字符串代码，极易导致远程代码执行或 XSS。',
      ja: 'eval や new Function で文字列を動的に実行しており、リモートコード実行 (RCE) や XSS に直結します。',
    },
    prosecutorArgument: {
      en: 'The defense actually invokes `eval()` in production code! Calling `eval` is literally handing root access to whoever controls the input string!',
      zh: '被告竟然直接在业务代码里调用 `eval()`！这等于把服务器大门钥匙绑在砖头上直接扔给攻击者！',
      ja: '被告は実務コードで平然と `eval()` を呼んでいる！入力文字列を握る者に root 権限をそのまま進呈しているも同然です！',
    },
    defenseExcuse: {
      en: 'Your Honor, `eval` is just JavaScript’s built-in "dynamic plugin engine"! Look how few lines of code it took!',
      zh: '法官大人，`eval` 是语言自带的“轻量级动态插件引擎”！你看代码多简洁，一行顶十行！',
      ja: '裁判長、`eval` は言語標準装備の「動的プラグインエンジン」です！これだけ少ない行数で済んだのですから立派な実装でしょう！',
    },
    remediation: {
      en: 'Replace `eval` / `new Function` with safe parsers (e.g., `JSON.parse`), explicit lookup maps, or a sandboxed expression evaluator.',
      zh: '移除 `eval` / `new Function`，改用安全的解析器、显式映射表或受限沙箱表达式引擎。',
      ja: '`eval` / `new Function` をやめ、安全なパーサー (例: `JSON.parse`)、明示的なマップ、またはサンドボックス化された式エンジンに置き換えてください。',
    },
  },
  {
    id: 'xss-sink',
    category: 'security',
    severity: 'critical',
    pattern: /dangerouslySetInnerHTML|\.\s*innerHTML\s*=|\bdocument\.write\s*\(/,
    title: {
      en: 'Aggravated XSS Injection Exposure',
      zh: '放任 XSS 跨站脚本注入罪',
      ja: 'XSS 注入放置罪',
    },
    summary: {
      en: 'Raw HTML injection sink detected without visible sanitization.',
      zh: '使用了危险的原生 HTML 注入接口（innerHTML / dangerouslySetInnerHTML），存在 XSS 风险。',
      ja: '危険な生 HTML 注入インターフェース (innerHTML / dangerouslySetInnerHTML) を使用しており、XSS の危険があります。',
    },
    prosecutorArgument: {
      en: 'The API literally has the word "DANGEROUSLY" in its name, and the defendant still typed it without flinching! Where is the HTML sanitizer?!',
      zh: '这 API 名字里都明晃晃写着 “DANGEROUSLY” 了，被告敲键盘的时候眼都不眨一下！净化库（DOMPurify）呢？！',
      ja: 'API の名前に「DANGEROUSLY」と書いてあるのですよ！被告は眉ひとつ動かさず入力した！サニタイザー (DOMPurify) はどこに！？',
    },
    defenseExcuse: {
      en: 'My client needed bold text rendered quickly! Living dangerously is the spirit of agile software delivery!',
      zh: '我方当事人只是想快速渲染个加粗标签！拥抱风险正是敏捷开发的精髓！',
      ja: '被告はただ太字を手早く表示したかっただけです！危険と隣り合わせで生きるのがアジャイル魂でしょう！',
    },
    remediation: {
      en: 'Render structured JSX/text nodes instead of raw HTML, or sanitize strictly via DOMPurify before injection.',
      zh: '优先使用框架安全文本渲染，若必须渲染富文本请先通过 DOMPurify 等白名单库严格过滤。',
      ja: '生 HTML ではなくフレームワークの安全なテキスト描画を使い、リッチテキストが必須なら DOMPurify などでホワイトリスト方式に厳密に無害化してください。',
    },
  },
  {
    id: 'tls-disabled',
    category: 'security',
    severity: 'critical',
    pattern: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"`]?0|verify\s*=\s*False\b/,
    title: {
      en: 'Disabling TLS Certificate Verification',
      zh: '擅自关闭 TLS 证书校验罪',
      ja: 'TLS 証明書検証無効化罪',
    },
    summary: {
      en: 'TLS certificate validation is explicitly disabled, exposing traffic to MITM attacks.',
      zh: '显式关闭了 HTTPS/TLS 证书校验，使通信完全暴露于中间人攻击之下。',
      ja: 'HTTPS/TLS の証明書検証を明示的に無効化しており、通信が中間者攻撃 (MITM) に無防備です。',
    },
    prosecutorArgument: {
      en: '`rejectUnauthorized: false`?! Turning off HTTPS verification to fix a certificate warning is like removing your smoke detector because it beeps too loudly!',
      zh: '为了消除证书报错直接关闭 TLS 校验？！这就像嫌烟雾报警器太吵，直接把电池抠了一样离谱！',
      ja: '`rejectUnauthorized: false` だと！？証明書の警告を黙らせるために検証ごと切るなんて、うるさいからと煙探知機の電池を抜くようなものです！',
    },
    defenseExcuse: {
      en: 'Your Honor, the staging certificate expired on Friday afternoon and the demo was in 5 minutes! Desperate times call for desperate flags!',
      zh: '法官大人，测试环境证书周五下午刚好过期，离老板演示只剩 5 分钟！非常时期只能行非常之事！',
      ja: '裁判長、ステージングの証明書が金曜の午後にちょうど切れて、デモまで残り 5 分だったのです！非常時には非常のフラグを！',
    },
    remediation: {
      en: 'Restore TLS verification immediately and install or trust the proper CA certificate bundle.',
      zh: '立刻恢复 TLS 证书校验，正确配置受信任的 CA 证书链而非跳过验证。',
      ja: '直ちに TLS 検証を有効に戻し、信頼できる CA 証明書を正しく導入・信頼設定してください。',
    },
  },
  {
    id: 'auth-bypass-smell',
    category: 'security',
    severity: 'critical',
    pattern:
      /(?:isAdmin|isAuthorized|hasPermission|authenticated)\s*={2,3}\s*['"`]false['"`]|password\s*={2,3}\s*['"`][^'"]+['"`]|\|\|\s*true\b.*(?:auth|admin|allow|valid|pass)/i,
    title: {
      en: 'Catastrophic Auth Logic Backdoor',
      zh: '灾难性鉴权逻辑漏洞罪',
      ja: '認証ロジック大惨事バックドア罪',
    },
    summary: {
      en: 'Suspicious authentication bypass, stringified boolean check, or plaintext password comparison detected.',
      zh: '发现疑似鉴权短路、字符串布尔值误判或明文密码直接比对等致命逻辑漏洞。',
      ja: '認証のショートサーキット、文字列化した真偽値判定、平文パスワードの直接比較など、致命的なロジック不備が検出されました。',
    },
    prosecutorArgument: {
      en: 'Look closely at that authentication check! Comparing passwords in plaintext or short-circuiting admin checks—even a toddler mashing the keyboard gets admin privileges!',
      zh: '请大家放大看这行鉴权条件！明文比对密码或者离谱的权限短路——连猫在键盘上踩两脚都能拿到管理员权限！',
      ja: 'この認証条件をよく御覧ください！平文パスワードの比較に、とんでもない権限ショートサーキット——猫がキーボードを踏んでも管理者権限を得られます！',
    },
    defenseExcuse: {
      en: 'Wait! The AI autocomplete swore this auth middleware passed all mental unit tests! Blame the prompt, not the coder!',
      zh: '等等！AI 补全拍着胸脯保证这段鉴权逻辑绝对丝滑！要判刑也得判大模型，不能全怪我当事人啊！',
      ja: '待った！AI 補完はこのミドルウェアが頭の中のユニットテストを全部合格したと断言していました！罰するならプロンプトを！',
    },
    remediation: {
      en: 'Use constant-time hash comparison (bcrypt/Argon2), strict boolean checks, and fail-closed authorization middleware with tests.',
      zh: '改用 Argon2/bcrypt 哈希与常量时间比对，使用严格布尔判断，并补全“默认拒绝”的鉴权单元测试。',
      ja: 'Argon2/bcrypt の定数時間比較と厳密な真偽判定を使い、デフォルト拒否の認可ミドルウェアにユニットテストを添えてください。',
    },
  },
  {
    id: 'wildcard-cors',
    category: 'security',
    severity: 'major',
    pattern: /Access-Control-Allow-Origin['"`]?\s*[:,]\s*['"`]\*['"`]|origin\s*:\s*['"`]\*['"`]/i,
    title: {
      en: 'Open-Border Wildcard CORS Policy',
      zh: '门户大开 CORS 通配符配置罪',
      ja: 'ワイルドカード CORS 国境開放罪',
    },
    summary: {
      en: 'Wildcard `*` CORS policy allows any external origin to interact with the API.',
      zh: 'CORS 允许源被设置为 `*`，可能使任意第三方恶意网站向接口发起跨站请求。',
      ja: 'CORS の許可オリジンが `*` に設定されており、任意の第三者サイトから API へクロスサイトリクエストが可能です。',
    },
    prosecutorArgument: {
      en: 'Hit a CORS error once and immediately slapped `*` on the server headers! Classic "fix the symptom, open the castle gates" engineering!',
      zh: '刚遇到一个跨域报错，二话不说直接贴上 `*` 全部放行！典型的为了治感冒把防盗门拆了！',
      ja: '一度 CORS エラーに遭遇しただけで、問答無用でヘッダーに `*` を貼りましたね！風邪をひいたからと城門をこじ開ける、典型的な対症療法エンジニアリングです！',
    },
    defenseExcuse: {
      en: 'Your Honor, we believe in an open, borderless web! And besides, localhost:3000 was really getting on my client’s nerves!',
      zh: '法官大人，我们倡导开放互联的互联网精神！再说 localhost 跨域报错真的太折磨人了！',
      ja: '裁判長、我々は境界なき開かれたウェブを信じています！そもそも localhost の CORS エラーには本当に泣かされたんです！',
    },
    remediation: {
      en: 'Restrict CORS allowed origins to an explicit environment-configured allowlist.',
      zh: '将 CORS 允许域名收紧为基于环境变量配置的显式白名单。',
      ja: 'CORS の許可オリジンを、環境変数ベースの明示的な許可リストに絞り込んでください。',
    },
  },
  {
    id: 'ts-suppression',
    category: 'reliability',
    severity: 'major',
    pattern: /@ts-(?:ignore|nocheck)\b/,
    title: {
      en: 'Gagging the TypeScript Compiler (@ts-ignore)',
      zh: '捂嘴 TypeScript 编译器罪（@ts-ignore）',
      ja: 'TypeScript コンパイラ黙らせ罪 (@ts-ignore)',
    },
    summary: {
      en: 'TypeScript safety diagnostics were forcibly silenced with `@ts-ignore` or `@ts-nocheck`.',
      zh: '使用 `@ts-ignore` 或 `@ts-nocheck` 强行屏蔽编译器类型报错，掩盖潜在运行时崩溃。',
      ja: '`@ts-ignore` や `@ts-nocheck` でコンパイラの型診断を強引に封じ、潜在的な実行時クラッシュを隠蔽しています。',
    },
    prosecutorArgument: {
      en: 'The compiler screamed in agony to warn you of a type bug, and your response was to put duct tape over its mouth with `@ts-ignore`!',
      zh: '编译器声嘶力竭地警告这里要出类型事故，被告的解决办法竟然是贴一张 `@ts-ignore` 封口胶直接捂嘴！',
      ja: 'コンパイラは型バグを警告しようと声を限りに叫んだのに、被告の対応は `@ts-ignore` のガムテープで口を封じただけ！',
    },
    defenseExcuse: {
      en: 'TypeScript is merely a friendly suggestion, Your Honor! The red squiggly line was ruining my client’s aesthetic flow!',
      zh: '法官大人，TypeScript 只是一种善意的建议！那条红色波浪线实在太影响我方当事人 Vibe Coding 的心流了！',
      ja: '裁判長、TypeScript はあくまで親切な提案です！あの赤い波線が、被告の Vibe Coding のフローを台無しにしていたんです！',
    },
    remediation: {
      en: 'Fix the underlying type mismatch or narrow the value with a proper type guard instead of suppressing the compiler.',
      zh: '修复真实的类型不匹配或补充类型守卫（Type Guard），若确需临时豁免请使用带原因说明的 `@ts-expect-error`。',
      ja: '型の不一致を根本から修正するか、型ガードで値を絞り込んでください。一時的な免除が必要なら理由付きの `@ts-expect-error` を。',
    },
  },
  {
    id: 'any-abuse',
    category: 'maintainability',
    severity: 'major',
    pattern: /:\s*any\b|\bas\s+any\b|<any>/,
    excludePattern: /\/\/.*any/,
    title: {
      en: 'Abandonment of Type Safety (AnyScript)',
      zh: '放弃类型治疗罪（AnyScript 滥用）',
      ja: '型安全放棄罪（AnyScript 乱用）',
    },
    summary: {
      en: 'Explicit `any` type disables static checking and invites `undefined is not a function`.',
      zh: '滥用 `any` 或 `as any` 绕过静态类型检查，为线上 `Cannot read properties of undefined` 埋雷。',
      ja: '`any` や `as any` の乱用が静的型検査を無効化し、本番で `Cannot read properties of undefined` を呼び込む地雷となっています。',
    },
    prosecutorArgument: {
      en: 'Why even install TypeScript if every variable is typed as `any`?! You are writing JavaScript with extra compilation steps!',
      zh: '每个变量都标成 `any`，那装 TypeScript 干嘛？！被告你这是在写“带编译步骤的原生 JavaScript”啊！',
      ja: '全変数を `any` にするなら、TypeScript を入れた意味がありません！被告が書いたのは「コンパイル工程付き JavaScript」です！',
    },
    defenseExcuse: {
      en: '`any` represents infinite possibility, Your Honor! My client refuses to put variables inside rigid societal boxes!',
      zh: '法官大人，`any` 代表着无限可能！我方当事人只是拒绝给变量贴上刻板标签！',
      ja: '裁判長、`any` は無限の可能性の証です！被告は変数を硬直した「型」という枠に押し込みたくなかっただけなんです！',
    },
    remediation: {
      en: 'Replace `any` with `unknown` plus runtime validation (e.g., Zod) or an explicit interface.',
      zh: '将 `any` 替换为明确的接口定义，或改用 `unknown` 并配合运行时校验收窄类型。',
      ja: '`any` を明示的なインターフェースに置き換えるか、`unknown` + 実行時バリデーション (例: Zod) で型を絞り込んでください。',
    },
  },
  {
    id: 'eslint-disable',
    category: 'maintainability',
    severity: 'major',
    pattern: /eslint-disable(?!-next-line\s+\S+)|biome-ignore|stylelint-disable/,
    title: {
      en: 'Contempt of Linter (Blanket eslint-disable)',
      zh: '藐视代码规范罪（全局禁用 Linter）',
      ja: 'リンター侮辱罪（eslint-disable 全体無効化）',
    },
    summary: {
      en: 'Broad linter suppression disables quality and safety checks across code blocks or entire files.',
      zh: '无差别禁用 ESLint/Linter 规则，使代码质量和潜在 Bug 检查形同虚设。',
      ja: 'ESLint/Linter ルールを無差別に無効化し、コード品質とバグ検出のチェックを形骸化させています。',
    },
    prosecutorArgument: {
      en: 'A blanket `eslint-disable` right at the top?! That is the software equivalent of unplugging the speed camera before drag-racing through downtown!',
      zh: '上来就一个全局 `eslint-disable`？！这相当于飙车前先把整条街的测速摄像头电线全剪了！',
      ja: 'ファイル先頭にいきなり全体 `eslint-disable`！？これは繁華街を爆走する前に、通りのオービスを全て停電させるのと同じです！',
    },
    defenseExcuse: {
      en: 'The linter was being overly pedantic about "unused variables" and "missing hook dependencies", Your Honor! CI had to go green somehow!',
      zh: '法官大人，Linter 实在太吹毛求疵了！为了在周五下班前让 CI 变绿，这也是迫不得已啊！',
      ja: '裁判長、Linter が「未使用変数」「フックの依存不足」と 小言ばかり並べるものですから！なんとか金曜中に CI を緑にしないと！',
    },
    remediation: {
      en: 'Remove blanket disables, fix the lint violations, or scope exceptions to a single line with a justification comment.',
      zh: '移除全局禁用注释并修复对应规则告警；若确有例外，仅针对单行禁用并注明理由。',
      ja: '全体無効化のコメントを外して警告を修正してください。例外が必要なら単一行に限定し、理由コメントを添えてください。',
    },
  },
  {
    id: 'deleted-tests',
    category: 'testing',
    severity: 'critical',
    pattern: /\b(?:it|test|describe)\.(?:skip|only)\s*\(|xit\s*\(|xdescribe\s*\(/,
    title: {
      en: 'Obstruction of Justice (Skipping Tests)',
      zh: '妨碍司法公正罪（跳过单元测试）',
      ja: '司法妨害罪（テストのスキップ）',
    },
    summary: {
      en: 'Tests were intentionally skipped or isolated with `.skip` / `.only`, hiding regressions.',
      zh: '使用 `.skip` / `.only` 跳过测试套件，让 CI 假绿并掩盖回归缺陷。',
      ja: '`.skip` / `.only` でテストを意図的に除外し、リグレッションを隠して CI を偽装成功させています。',
    },
    prosecutorArgument: {
      en: 'Look at that `.skip`! When the test caught your bug, you didn’t fix the bug—you silenced the witness! Classic obstruction of CI justice!',
      zh: '庭上请看这个 `.skip`！测试抓出了你的 Bug，你不是修 Bug，而是直接把证人关进小黑屋！典型的妨碍 CI 司法公正！',
      ja: 'この `.skip` を御覧ください！テストがバグを突き止めたのに、被告はバグを直さず証人を黙らせました！典型的な CI 司法妨害です！',
    },
    defenseExcuse: {
      en: 'That test was "flaky", Your Honor! It kept failing every single time my client broke the feature!',
      zh: '那个测试太“不稳定”了，法官大人！每次我当事人把功能改坏，它就跟着报错，实在太不给面子了！',
      ja: 'あのテストは「不安定」だったんです、裁判長！被告が機能を壊すたびに毎回失敗して、まったく顔を立ててくれない！',
    },
    remediation: {
      en: 'Remove `.skip` / `.only` immediately, fix the failing behavior, and ensure the full suite passes.',
      zh: '立即移除 `.skip` / `.only`，修复真实缺陷并确保全量测试稳定通过。',
      ja: '直ちに `.skip` / `.only` を外し、失敗している挙動を修正して、全テストが安定して通るようにしてください。',
    },
  },
  {
    id: 'json-parse-unwrapped',
    category: 'reliability',
    severity: 'minor',
    pattern: /\bJSON\.parse\s*\(/,
    title: {
      en: 'Unprotected JSON.parse Daredevilry',
      zh: '裸奔调用 JSON.parse 罪',
      ja: 'JSON.parse 無防備使用罪',
    },
    summary: {
      en: '`JSON.parse()` throws synchronously on malformed input and can crash request handlers.',
      zh: '直接调用 `JSON.parse()` 在遇到畸形输入时会同步抛错导致崩溃。',
      ja: '整形されていない入力に対し `JSON.parse()` が同期的に例外を投げ、リクエスト処理ごと落ちる恐れがあります。',
    },
    prosecutorArgument: {
      en: 'A raw `JSON.parse()` trusting external data blindly! One truncated byte from a flaky network and the whole runtime detonates!',
      zh: '对外部输入直接裸调 `JSON.parse()`！网络稍微抖动丢一个字节，整个页面或服务就地爆炸！',
      ja: '外部データを盲信した生の `JSON.parse()`！不安定な回線が 1 バイト落とすだけで、ランタイム全体が爆発します！',
    },
    defenseExcuse: {
      en: 'Our API contract guarantees valid JSON 100% of the time, Your Honor—well, except when the gateway returns an HTML 502 page!',
      zh: '后端接口保证 100% 返回合法 JSON，法官大人——好吧，除了网关抽风返回 HTML 502 页面的时候！',
      ja: 'うちの API は 100% 正しい JSON を返す契約です、裁判長——ええ、ゲートウェイが HTML の 502 ページを返す時以外は！',
    },
    remediation: {
      en: 'Wrap `JSON.parse()` in a helper with `try/catch` and validate the parsed shape before use.',
      zh: '使用带 `try/catch` 的安全解析函数封装 `JSON.parse()`，并对解析结果做结构校验。',
      ja: '`JSON.parse()` を `try/catch` 付きのヘルパーで包み、利用前に解析結果の構造を検証してください。',
    },
  },
  {
    id: 'console-leftover',
    category: 'maintainability',
    severity: 'minor',
    pattern: /\bconsole\.(?:log|debug)\s*\(|\bdebugger\s*;?/,
    title: {
      en: 'Littering Production with Debug Artifacts',
      zh: '乱扔调试垃圾罪（console.log / debugger 残留）',
      ja: 'デバッグ廃棄物ポイ捨て罪（console.log / debugger 残留）',
    },
    summary: {
      en: 'Leftover `console.log` or `debugger` statements pollute logs or freeze DevTools users.',
      zh: '代码中残留调试用的 `console.log` 或 `debugger` 语句，污染日志甚至阻塞浏览器。',
      ja: 'デバッグ用の `console.log` や `debugger` 文が残っており、ログを汚染したり DevTools を固めたりします。',
    },
    prosecutorArgument: {
      en: 'Behold: `console.log("here 123")` left right inside the diff! Did you forget to clean up your crime scene before running `git push`?!',
      zh: '请看现场遗留物：`console.log` / `debugger` 原封不动地提交上来了！被告你 `git push` 前都不打扫作案现场的吗？！',
      ja: '御覧ください、現場に残された遺留品：`console.log` / `debugger` がそのままコミットされています！`git push` の前に現場を掃除しなかったのですか！？',
    },
    defenseExcuse: {
      en: 'That is not debug litter, Your Honor—that is "lightweight, zero-dependency telemetry"!',
      zh: '那不是调试垃圾，法官大人——那是“零依赖轻量化可观测性埋点”！',
      ja: 'あれはデバッグゴミではありません、裁判長——「依存ゼロの超軽量テレメトリ」です！',
    },
    remediation: {
      en: 'Remove stray `debugger` and `console.log` calls, or replace them with a leveled logger.',
      zh: '清理残留的 `debugger` 与 `console.log`，需要日志时统一接入分级日志模块。',
      ja: '残った `debugger` と `console.log` を撤去するか、レベル付きロガーに統一してください。',
    },
  },
  {
    id: 'todo-timebomb',
    category: 'vibe_sin',
    severity: 'minor',
    pattern: /\b(?:TODO|FIXME|HACK|XXX)\b[:\s-]*/i,
    title: {
      en: 'Planting an Eternal TODO/FIXME Time Bomb',
      zh: '私埋跨世纪 TODO/FIXME 定时炸弹罪',
      ja: '永遠に残る TODO/FIXME 時限爆弾設置罪',
    },
    summary: {
      en: 'Unresolved TODO/FIXME/HACK comment introduced in diff—statistically unlikely to be revisited.',
      zh: '引入新的 TODO/FIXME/HACK 注释，根据软件工程统计学，它大概率会活到项目倒闭。',
      ja: '未解決の TODO/FIXME/HACK コメントを diff に混入——統計上、二度と見返される可能性はきわめて低い。',
    },
    prosecutorArgument: {
      en: '"`// TODO: fix before prod`"?! Court records prove 94% of TODO comments outlive the company that wrote them!',
      zh: '“TODO: 上线前修好”？！本庭历史档案证明，94% 的 TODO 注释活得比写下它的公司还要长！',
      ja: '「// TODO: リリース前に直す」だと！？本庁の記録によれば、TODO コメントの 94% は書いた会社よりも長生きしています！',
    },
    defenseExcuse: {
      en: 'My client fully intends to fix that next sprint, Your Honor! Right after refactoring the legacy billing service!',
      zh: '我方当事人下个迭代一定修，法官大人！就在重构完祖传计费系统之后立刻就修！',
      ja: '被告は次のスプリントで必ず直すつもりです、裁判長！伝説の課金システムのリファクタリングが終わり次第、すぐに！',
    },
    remediation: {
      en: 'Either resolve the hack now or link the TODO to a tracked GitHub Issue with an owner and milestone.',
      zh: '尽快当场解决临时方案，或将 TODO 关联到具体的 GitHub Issue 编号与排期。',
      ja: '暫定対応はこの場で解消するか、担当者とマイルストーン付きの GitHub Issue に紐付けて管理してください。',
    },
  },
  {
    id: 'force-unwrap-chain',
    category: 'reliability',
    severity: 'major',
    pattern: /\bas\s+unknown\s+as\b|[A-Za-z0-9_)\]]!\.[A-Za-z0-9_]+!\./,
    title: {
      en: 'Double-Assertion Type Fraud (as unknown as)',
      zh: '类型欺诈罪（双重强转 / 连续非空断言）',
      ja: '型詐欺罪（二重アサーション / 連続非 null 断言）',
    },
    summary: {
      en: 'Chained non-null assertions or `as unknown as` forcibly lie to the type system.',
      zh: '使用 `as unknown as` 或连续 `!.` 非空断言欺骗类型系统，极易引发空指针异常。',
      ja: '`as unknown as` や連続した `!.` の非 null 断言で型システムを欺いており、ヌルポインタ例外の火種です。',
    },
    prosecutorArgument: {
      en: '`as unknown as`—the classic double-cast laundering scheme! You tricked TypeScript into believing a potato is a spaceship!',
      zh: '`as unknown as`——经典的双重洗白强转！你硬是把编译器忽悠得相信一个土豆是宇宙飞船！',
      ja: '`as unknown as`——悪名高い二重キャスト・マネーロンダリング！被告は TypeScript を騙して、ジャガイモを宇宙船だと信じ込ませたのです！',
    },
    defenseExcuse: {
      en: 'If it quacks like a duck at runtime, why should the compiler interrogate its passport, Your Honor?!',
      zh: '只要运行时它看起来像只鸭子，编译器干嘛非要查它户口呢，法官大人？！',
      ja: '実行時にアヒルのように鳴くなら、コンパイラまでパスポートを調べる必要があるんですか、裁判長！？',
    },
    remediation: {
      en: 'Replace unsafe casts with proper type guards, optional chaining (`?.`), and explicit runtime checks.',
      zh: '移除不安全强转，改用可选链（`?.`）、类型守卫函数或显式空值检查。',
      ja: '危険なキャストをやめ、型ガード、オプショナルチェーン (`?.`)、明示的な null チェックに置き換えてください。',
    },
  },
  {
    id: 'magic-timeout-sleep',
    category: 'reliability',
    severity: 'minor',
    pattern: /setTimeout\s*\([^,]+,\s*(?:0|100|500|1000|2000|3000|5000)\s*\)|time\.sleep\s*\(/,
    title: {
      en: 'Race-Condition Band-Aid (Magic Sleep/Timeout)',
      zh: '用魔数 Sleep 掩盖竞态条件罪',
      ja: 'マジックナンバー Sleep 競合隠蔽罪',
    },
    summary: {
      en: 'Hardcoded delay/sleep used in logic, often masking async race conditions.',
      zh: '使用硬编码 `setTimeout` 或 `sleep` 延时，常见于掩盖异步竞态条件。',
      ja: 'ロジックにハードコードされた `setTimeout` / `sleep` を使っており、非同期の競合状態を隠しているケースが多々あります。',
    },
    prosecutorArgument: {
      en: 'A hardcoded `setTimeout` hoping the async state finishes in time! It works on your M4 Max, and blows up on every user’s phone!',
      zh: '靠硬编码 `setTimeout` 祈祷异步任务刚好跑完！在你顶配开发机上能跑，到了用户手机上必定翻车！',
      ja: 'ハードコードした `setTimeout` で「間に合うだろう」と願うだけ！あなたの最強開発機では動いても、ユーザーのスマホでは確実に爆発します！',
    },
    defenseExcuse: {
      en: 'Patience is a virtue, Your Honor! Waiting 500 milliseconds lets the electrons settle into place!',
      zh: '耐心是一种美德，法官大人！多等 500 毫秒让电子先沉淀一下怎么了！',
      ja: '忍耐は美徳です、裁判長！500 ミリ秒だけ電子たちが落ち着くのを待ってあげたまでです！',
    },
    remediation: {
      en: 'Await the actual Promise, event, or lifecycle callback instead of relying on arbitrary timers.',
      zh: '直接等待真实的 Promise、事件回调或生命周期钩子，不要依赖魔法延时。',
      ja: '恣意的なタイマーに頼らず、実際の Promise・イベント・ライフサイクルコールバックを await してください。',
    },
  },
  {
    id: 'sync-fs-blocking',
    category: 'reliability',
    severity: 'major',
    pattern: /\b(?:readFileSync|writeFileSync|execSync)\s*\(|\bwhile\s*\(\s*true\s*\)/,
    excludePattern: /scripts\/|cli\/|bin\/|config\./i,
    title: {
      en: 'Event-Loop Hostage Taking (Blocking Sync / Infinite Loop)',
      zh: '劫持主线程事件循环罪（同步阻塞 / 死循环）',
      ja: 'イベントループ人質取り罪（同期ブロッキング / 無限ループ）',
    },
    summary: {
      en: 'Synchronous I/O or unbounded `while (true)` loop risks freezing the event loop or CPU.',
      zh: '同步阻塞调用或无明显退出条件的 `while (true)` 可能导致主线程卡死或 CPU 飙满。',
      ja: '同期 I/O や明確な終了条件のない `while (true)` は、イベントループの停止や CPU の張り付きを引き起こします。',
    },
    prosecutorArgument: {
      en: 'Blocking the event loop like it is 1998! While this single call stalls, every other user request waits in purgatory!',
      zh: '还在业务路径里同步阻塞主线程！这一行卡住的时候，其他所有并发请求都在原地干瞪眼！',
      ja: '1998 年か！というくらいイベントループを同期で塞いでいます！この 1 行が固まっている間、他の全リクエストは煉獄で待たされます！',
    },
    defenseExcuse: {
      en: 'Fast disks make synchronous I/O practically asynchronous, Your Honor! Mostly!',
      zh: '现在 SSD 这么快，同步读写四舍五入也算异步了，法官大人！',
      ja: '今の SSD は高速ですから、同期 I/O も四捨五入すれば非同期みたいなものです、裁判長！た、たぶん！',
    },
    remediation: {
      en: 'Use async non-blocking APIs (`fs.promises`) and enforce explicit loop bounds or cancellation tokens.',
      zh: '在服务端/UI 路径改用异步非阻塞 API，并为循环设置明确的退出上限或中断信号。',
      ja: 'サーバー/UI の経路では非同期ノンブロッキング API (`fs.promises`) を使うか、ループに明示的な上限やキャンセルを設けてください。',
    },
  },
];

const VIBE_COMMIT_REGEX = /^(?:fix|wip|update|test|asdf|tmp|temp|final|final[_ -]?v\d|pls work|please work|idk|lol|stuff|changes|misc|commit|修复|改了下|更新|随便改改|\.+)\s*!*$/i;

export function runForensicAnalysis(
  parsed: ParsedDiff,
  metadata: Partial<CaseMetadata>,
  locale: Locale,
): EvidenceItem[] {
  const items: EvidenceItem[] = [];
  const seenRuleFile = new Set<string>();
  let counter = 1;

  const nextId = () => `EX-${String(counter++).padStart(2, '0')}`;

  // 1. Line-level forensic scan across added lines (skip plain documentation prose files)
  for (const file of parsed.files) {
    if (file.isBinary) continue;
    if (/\.(?:md|mdx|txt|rst|adoc|csv)$/i.test(file.newPath) || /(^|\/)LICENSE$/i.test(file.newPath)) {
      continue;
    }
    const isTestFile = /\.(test|spec)\.[jt]sx?$|__tests__|test_/i.test(file.newPath);

    for (const hunk of file.hunks) {
      let deletedTestAssertions = 0;
      let firstDeletedTestIdx = -1;

      for (let idx = 0; idx < hunk.lines.length; idx++) {
        const dl = hunk.lines[idx];

        if (dl.type === 'del' && isTestFile && /\b(?:expect|assert|it|test)\s*\(/.test(dl.content)) {
          deletedTestAssertions += 1;
          if (firstDeletedTestIdx === -1) firstDeletedTestIdx = idx;
          continue;
        }

        if (dl.type !== 'add') continue;
        const content = dl.content;

        for (const rule of LINE_RULES) {
          if (rule.onlyFilePattern && !rule.onlyFilePattern.test(file.newPath)) continue;
          if (rule.id === 'sync-fs-blocking' && /(?:scripts|cli|bin)\//i.test(file.newPath)) continue;
          if (rule.id === 'console-leftover' && /(?:cli|bin|scripts)\//i.test(file.newPath)) continue;
          if (rule.excludePattern && rule.excludePattern.test(content)) continue;
          if (!rule.pattern.test(content)) continue;

          const dedupeKey = `${rule.id}::${file.newPath}`;
          if (seenRuleFile.has(dedupeKey)) continue;
          seenRuleFile.add(dedupeKey);

          const { snippet, lineStart, lineEnd } = formatHunkSnippet(hunk, idx, 3);
          items.push({
            id: nextId(),
            ruleId: rule.id,
            filePath: file.newPath,
            lineStart,
            lineEnd,
            snippet,
            category: rule.category,
            severity: rule.severity,
            title: rule.title[locale],
            summary: rule.summary[locale],
            prosecutorArgument: rule.prosecutorArgument[locale],
            defenseExcuse: rule.defenseExcuse[locale],
            remediation: rule.remediation[locale],
          });
        }
      }

      // 2. Mass test deletion detection
      if (deletedTestAssertions >= 3 && firstDeletedTestIdx !== -1 && !seenRuleFile.has(`mass-test-del::${file.newPath}`)) {
        seenRuleFile.add(`mass-test-del::${file.newPath}`);
        const { snippet, lineStart, lineEnd } = formatHunkSnippet(hunk, firstDeletedTestIdx, 4);
        items.push({
          id: nextId(),
          ruleId: 'mass-test-deletion',
          filePath: file.newPath,
          lineStart,
          lineEnd,
          snippet,
          category: 'testing',
          severity: 'critical',
          title:
            locale === 'zh' ? '批量销毁测试证据罪' : locale === 'ja' ? 'テスト証拠大量破壊罪' : 'Mass Destruction of Unit Test Witnesses',
          summary:
            locale === 'zh'
              ? `在 ${file.newPath} 中一口气删除了 ${deletedTestAssertions} 条测试断言，疑似通过删测试换取 CI 变绿。`
              : locale === 'ja'
                ? `${file.newPath} でテストアサーションを ${deletedTestAssertions} 件一括削除——CI を緑にするための古典的手段です。`
                : `Deleted ${deletedTestAssertions} test assertions in ${file.newPath}—the oldest trick to turn a red CI green.`,
          prosecutorArgument:
            locale === 'zh'
              ? `一口气删掉了 ${deletedTestAssertions} 条单元测试！测试不通过怎么办？被告的回答是：把测试删了就没有不通过！`
              : locale === 'ja'
                ? `ユニットテストを ${deletedTestAssertions} 件もまとめて消去！テストが落ちる？被告の答えは「テストがなければ落ちない」！`
                : `${deletedTestAssertions} unit test assertions wiped off the face of the earth! Can't fail a test if there are no tests left, right?!`,
          defenseExcuse:
            locale === 'zh'
              ? '法官大人，那些测试都是“历史包袱”，严重阻碍了我们大胆重构的步伐！'
              : locale === 'ja'
                ? '裁判長、あのテストは「歴史的負債」でして、我々の大胆なリファクタリングの足を引っ張っていたんです！'
                : 'Your Honor, those legacy tests were "over-coupled to reality" and slowing down our velocity!',
          remediation:
            locale === 'zh'
              ? '恢复被删除的核心测试用例，并根据新业务行为更新断言，而非直接删除。'
              : locale === 'ja'
                ? '削除された主要なテストを復元し、新しい振る舞いに合わせてアサーションを更新してください。削除が正解ではありません。'
                : 'Restore the removed test coverage and update assertions to validate the intended new behavior.',
        });
      }
    }
  }

  // 3. Giant diff dump detection
  if (parsed.totalAdditions + parsed.totalDeletions >= 500) {
    const largestFile: ParsedDiffFile | undefined = [...parsed.files].sort(
      (a, b) => b.additions + b.deletions - (a.additions + a.deletions),
    )[0];
    items.push({
      id: nextId(),
      ruleId: 'giant-diff-dump',
      filePath: largestFile?.newPath ?? 'repository',
      lineStart: 1,
      lineEnd: Math.max(1, largestFile?.additions ?? 1),
      snippet: `+${parsed.totalAdditions} / -${parsed.totalDeletions} lines across ${parsed.files.length} files`,
      category: 'vibe_sin',
      severity: 'major',
      title:
        locale === 'zh' ? '巨无霸 PR 精神折磨审稿人罪' : locale === 'ja' ? '超巨大 PR レビュイー拷問罪' : 'Cruel & Unusual Mega-Diff (Reviewer Fatigue)',
      summary:
        locale === 'zh'
          ? `单次改动高达 ${parsed.totalAdditions + parsed.totalDeletions} 行，强迫审稿人只能闭眼打 LGTM。`
          : locale === 'ja'
            ? `1 回の変更が ${parsed.totalAdditions + parsed.totalDeletions} 行——レビュアーは LGTM と打つことしか許されません。`
            : `A colossal ${parsed.totalAdditions + parsed.totalDeletions}-line change designed to bully reviewers into blindly typing "LGTM".`,
      prosecutorArgument:
        locale === 'zh'
          ? `一次提交狂改 ${parsed.totalAdditions + parsed.totalDeletions} 行代码！业内铁律：10 行 PR 挑 10 个毛病，1000 行 PR 全员装瞎打 LGTM！`
          : locale === 'ja'
            ? `一撃で ${parsed.totalAdditions + parsed.totalDeletions} 行！業界の鉄則です——10 行の PR には 10 個の指摘が付き、1000 行の PR には全員が目を閉じて LGTM を贈る！`
            : `${parsed.totalAdditions + parsed.totalDeletions} lines in a single shot! You knew nobody would read past line 80—you engineered an automatic LGTM!`,
      defenseExcuse:
        locale === 'zh'
          ? '法官大人，这都是“原子化重构”，拆开反而破坏了艺术的完整性！'
          : locale === 'ja'
            ? '裁判長、これは「アトミックな全体リファクタリング」です！小さく分割したら芸術的な統一感が壊れます！'
            : 'Your Honor, it is an "atomic holistic refactor"! Splitting it into small PRs would ruin the artistic cohesion!',
      remediation:
        locale === 'zh'
          ? '将大型 PR 拆分为多个职责单一、200 行以内的小提交，方便逐项审查与回滚。'
          : locale === 'ja'
            ? '大きな変更は責務が単一の 200 行程度の小さなコミット/PR に分割し、レビューと安全なロールバックを容易にしてください。'
            : 'Split large changes into small, focused commits/PRs (< 300 lines each) for meaningful review and safe rollbacks.',
    });
  }

  // 4. Lazy commit message detection
  const commitMsg = (metadata.commitMessage ?? '').trim();
  if (commitMsg && VIBE_COMMIT_REGEX.test(commitMsg)) {
    items.push({
      id: nextId(),
      ruleId: 'vibe-commit-msg',
      filePath: '.git/COMMIT_EDITMSG',
      lineStart: 1,
      lineEnd: 1,
      snippet: `commit message: "${commitMsg}"`,
      category: 'vibe_sin',
      severity: 'minor',
      title:
        locale === 'zh' ? '敷衍提交日志罪（历史盲盒）' : locale === 'ja' ? 'コミットメッセージ怠慢罪（歴史ガチャ）' : 'Vandalism of Git History (Cryptic Commit Message)',
      summary:
        locale === 'zh'
          ? `提交信息仅为 "${commitMsg}"，六个月后做 git bisect 时连你自己都看不懂。`
          : locale === 'ja'
            ? `コミットメッセージが "${commitMsg}" のみ——半年後の深夜 2 時の git bisect で、未来の自分が絶句します。`
            : `Commit message "${commitMsg}" gives future engineers zero clue during a 2 AM git bisect.`,
      prosecutorArgument:
        locale === 'zh'
          ? `看看这份提交说明：“${commitMsg}”！六个月后线上炸锅翻 ` + '`git blame`' + `，看到这条日志的人会当场血压拉满！`
          : locale === 'ja'
            ? `このコミットメッセージを御覧ください：「${commitMsg}」！半年後に障害対応で ` + '`git blame`' + ` を開いた担当者は、その場で血圧が爆発します！`
            : `Exhibit ${counter - 1}: a commit message that literally says "${commitMsg}"! Six months from now, whoever runs git bisect will weep!`,
      defenseExcuse:
        locale === 'zh'
          ? '好代码是自解释的，法官大人！写长提交日志纯属冗余信息！'
          : locale === 'ja'
            ? '良いコードは自己文書化されます、裁判長！長いコミットメッセージは単なる冗長なメタデータです！'
            : 'Good code is self-documenting, Your Honor! Writing descriptive commit messages is basically redundant metadata!',
      remediation: {
        en: 'Use Conventional Commits (e.g., `fix(auth): validate session token expiry`) explaining the "why".',
        zh: '遵循 Conventional Commits 规范（如 `fix(auth): 校验会话过期时间`），清楚说明修改原因。',
        ja: 'Conventional Commits に従い (例: `fix(auth): セッショントークンの有効期限を検証`)、「なぜ」を明記してください。',
      }[locale],
    });
  }

  // Sort by severity: critical > major > minor
  const weight: Record<EvidenceSeverity, number> = { critical: 3, major: 2, minor: 1 };
  items.sort((a, b) => weight[b.severity] - weight[a.severity]);

  // Re-number EX-01..EX-NN after sorting
  return items.map((item, idx) => ({
    ...item,
    id: `EX-${String(idx + 1).padStart(2, '0')}`,
  }));
}
