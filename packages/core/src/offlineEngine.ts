import { parseUnifiedDiff } from './diffParser.js';
import { runForensicAnalysis } from './forensicRules.js';
import type {
  AgentTraceEntry,
  CaseInput,
  CaseMetadata,
  EvidenceItem,
  Locale,
  TrialBeat,
  TrialScript,
  VerdictGrade,
  VerdictSummary,
  VerdictType,
} from './types.js';

export function computeIntegrityAndVerdict(evidence: EvidenceItem[]): {
  score: number;
  grade: VerdictGrade;
  verdict: VerdictType;
} {
  let score = 100;
  for (const item of evidence) {
    if (item.severity === 'critical') score -= 24;
    else if (item.severity === 'major') score -= 13;
    else score -= 6;
  }
  score = Math.max(0, Math.min(100, score));

  let grade: VerdictGrade;
  if (score >= 92) grade = 'S';
  else if (score >= 80) grade = 'A';
  else if (score >= 66) grade = 'B';
  else if (score >= 50) grade = 'C';
  else if (score >= 30) grade = 'D';
  else grade = 'F';

  const hasCritical = evidence.some((e) => e.severity === 'critical');
  let verdict: VerdictType;
  if (score >= 80 && !hasCritical) verdict = 'NOT_GUILTY';
  else if (score >= 52 && !hasCritical) verdict = 'PROBATION';
  else verdict = 'GUILTY';

  return { score, grade, verdict };
}

export function generateCaseNumber(seedText: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const num = (Math.abs(hash) % 8999) + 1000;
  return `OG-${new Date().getFullYear()}-${num}`;
}

export function getRoleNames(locale: Locale) {
  if (locale === 'zh') {
    return {
      judge: '图灵大法官',
      prosecutor: '林特·御剑 (检察官)',
      defense: '成步堂·Vibe (辩护律师)',
      witness: 'Git Blame 证人',
      narrator: '书记官',
    };
  }
  if (locale === 'ja') {
    return {
      judge: 'チューリング裁判長',
      prosecutor: 'リント・御剣 (検事)',
      defense: '成歩堂・ヴァイブ (弁護士)',
      witness: 'Git Blame 証人',
      narrator: '書記官',
    };
  }
  return {
    judge: 'Judge Turing',
    prosecutor: 'Lint Edgeworth',
    defense: 'Vibe Wright',
    witness: 'Witness (Git Blame)',
    narrator: 'Court Clerk',
  };
}

export function buildOfflineTrialScript(input: CaseInput, locale: Locale): TrialScript {
  const start = Date.now();
  const parsed = parseUnifiedDiff(input.diff);
  const metadata: CaseMetadata = {
    id: `case-${Date.now()}`,
    title:
      input.title?.trim() ||
      (locale === 'zh' ? '匿名代码公诉案' : locale === 'ja' ? '匿名 diff 公訴事件' : 'The Unnamed Diff Trial'),
    source: input.source,
    repoName: input.repoName?.trim() || 'local/repository',
    refLabel: input.refLabel?.trim() || 'HEAD',
    author: input.author?.trim() || 'anonymous-dev',
    commitMessage: input.commitMessage?.trim() || input.title?.trim() || 'mystery commit',
    url: input.url,
    filesChanged: parsed.files.length,
    additions: parsed.totalAdditions,
    deletions: parsed.totalDeletions,
    timestamp: new Date().toISOString(),
  };

  const evidence = runForensicAnalysis(parsed, metadata, locale);
  const { score, grade, verdict } = computeIntegrityAndVerdict(evidence);
  const names = getRoleNames(locale);
  const caseNumber = generateCaseNumber(`${metadata.repoName}:${metadata.refLabel}:${metadata.commitMessage}`);
  const featuredEvidence = evidence.slice(0, 5);

  const beats: TrialBeat[] = [];
  let beatIdx = 1;
  const pushBeat = (beat: Omit<TrialBeat, 'id'>) => {
    beats.push({ id: `beat-${beatIdx++}`, ...beat });
  };

  // Opening Gavel
  pushBeat({
    speaker: 'judge',
    speakerName: names.judge,
    pose: 'gavel',
    camera: 'judge',
    sfx: 'gavel',
    bgm: 'lobby',
    text:
      locale === 'zh'
        ? `肃静！最高代码法院现正式开庭审理案件 [${caseNumber}]：《${metadata.title}》。涉案仓库 ${metadata.repoName}（+${metadata.additions} / -${metadata.deletions} 行，共 ${metadata.filesChanged} 个文件）。`
        : locale === 'ja'
          ? `静粛に！最高コード裁判所、事件 [${caseNumber}]：「${metadata.title}」の公判を開廷します。被告リポジトリは ${metadata.repoName} (+${metadata.additions} / -${metadata.deletions} 行・${metadata.filesChanged} ファイル)。`
          : `Order! The Supreme Code Court is now in session for Case [${caseNumber}]: "${metadata.title}" from ${metadata.repoName} (+${metadata.additions} / -${metadata.deletions} across ${metadata.filesChanged} files).`,
  });

  // Witness intro
  pushBeat({
    speaker: 'witness',
    speakerName: `${names.witness} (@${metadata.author})`,
    pose: 'sweating',
    camera: 'witness',
    text:
      locale === 'zh'
        ? `法官大人，我只是提交了一段普普通通的改动 "${metadata.commitMessage}"。本地跑得好好的，真不知道为什么要传唤我上庭……`
        : locale === 'ja'
          ? `裁判長、私はただありふれた変更 "${metadata.commitMessage}" をプッシュしただけです。手元では普通に動いていたのに、どうして法廷に召喚されるのか……。`
          : `Your Honor, I just pushed a completely innocent change: "${metadata.commitMessage}". It worked on my machine—I swear!`,
  });

  if (featuredEvidence.length === 0) {
    // Surprise Acquittal Plot Twist!
    pushBeat({
      speaker: 'prosecutor',
      speakerName: names.prosecutor,
      pose: 'smug',
      camera: 'prosecutor',
      bgm: 'examination',
      text:
        locale === 'zh'
          ? '哼，嘴硬是没用的。让本检察官仔细检查一下法医书记员送来的 diff 证物……等等，怎么……'
          : locale === 'ja'
            ? 'フッ、強がりは無駄ですよ。法医書記官から届いた diff 証拠を、この検事が入念に検分してあげましょう……えっ、なぜ……。'
            : 'Hmph. Every developer says that. Let the prosecution examine the forensic diff packet... wait a second...',
    });

    pushBeat({
      speaker: 'prosecutor',
      speakerName: names.prosecutor,
      pose: 'sweating',
      camera: 'prosecutor',
      sfx: 'shock',
      text:
        locale === 'zh'
          ? '没有空 catch 块？没有硬编码密钥？甚至连一个 console.log 和 @ts-ignore 都没抓到？！这不可能！'
          : locale === 'ja'
            ? '空の catch ブロックなし？ハードコードされた秘密情報なし？console.log や @ts-ignore の一つすら見つからない！？ありえない！'
            : 'No empty catch blocks? No hardcoded secrets? Not even a stray console.log or @ts-ignore?! Impossible!',
    });

    pushBeat({
      speaker: 'defense',
      speakerName: names.defense,
      pose: 'pointing',
      camera: 'defense',
      cutIn: 'OBJECTION',
      sfx: 'objection',
      bgm: 'pursuit',
      speedlines: true,
      text:
        locale === 'zh'
          ? '异议！御剑检察官，你手里的证物袋空空如也！我方当事人的代码整洁、安全、克制——这是一份足以放进教科书的 PR！'
          : locale === 'ja'
            ? '異議あり！御剣検事、その証拠袋は空っぽです！被告のコードは整然・安全・禁欲——教科書に載るレベルの PR です！'
            : 'OBJECTION! Prosecutor Edgeworth, your evidence locker is completely empty! My client’s diff is clean, disciplined, and production-ready!',
    });

    pushBeat({
      speaker: 'prosecutor',
      speakerName: names.prosecutor,
      pose: 'shocked',
      camera: 'prosecutor',
      sfx: 'shock',
      text:
        locale === 'zh'
          ? '呃啊……！（竟然被一份干干净净的 Commit 当庭反杀……我的完美起诉连胜纪录……）'
          : locale === 'ja'
            ? 'ぐああ……！（まさか、どこまでも清潔なコミットに法廷で逆転されるとは……我が全勝の訴訟記録が……！）'
            : 'Gah...! (Defeated in open court by... genuinely clean code?! My undefeated prosecution streak...!)',
    });

    pushBeat({
      speaker: 'judge',
      speakerName: names.judge,
      pose: 'gavel',
      camera: 'judge',
      cutIn: 'NOT_GUILTY',
      sfx: 'verdict',
      bgm: 'verdict',
      text:
        locale === 'zh'
          ? `本庭宣判：代码【无罪】！清白值 ${score}/100（${grade} 级）。准予立刻合并（LGTM），并授予“模范工程师”荣誉！`
          : locale === 'ja'
            ? `本判決は diff を【無罪】と認定します！潔白スコア ${score}/100 (ランク ${grade})。即時マージ (LGTM) を許可し、「模範エンジニア」の称号を授与します！`
            : `This court finds the diff NOT GUILTY! Integrity Score: ${score}/100 (Grade ${grade}). Approved for immediate merge—LGTM!`,
    });
  } else {
    // Prosecutor opening statement
    pushBeat({
      speaker: 'prosecutor',
      speakerName: names.prosecutor,
      pose: 'smug',
      camera: 'prosecutor',
      bgm: 'examination',
      text:
        locale === 'zh'
          ? `“本地能跑”？多么熟悉又苍白的辩词！法医扫描仪刚在你的 Diff 里挖出了 ${evidence.length} 项铁证。今天，本庭就要把这段代码的真面目公之于众！`
          : locale === 'ja'
            ? `「手元では動く」？聞き飽きた無力な弁解ですね！法医スキャナーが、この diff から${evidence.length} 件の揺るぎない証拠を掘り出しました。今日、この法廷でコードの正体を白日のもとに晒します！`
            : `"Worked on my machine"? How tragically cliché. Forensics just uncovered ${evidence.length} counts of engineering misconduct in this diff. Prepare yourself, defense!`,
    });

    featuredEvidence.forEach((item, index) => {
      const isClimax = index === featuredEvidence.length - 1 || item.severity === 'critical';
      const damage = item.severity === 'critical' ? 24 : item.severity === 'major' ? 14 : 7;

      // Prosecutor presents evidence
      pushBeat({
        speaker: 'prosecutor',
        speakerName: names.prosecutor,
        pose: index % 2 === 0 ? 'pointing' : 'desk_slam',
        camera: 'prosecutor',
        cutIn: index === 0 ? 'OBJECTION' : isClimax ? 'HOLD_IT' : undefined,
        evidenceId: item.id,
        damageToIntegrity: damage,
        sfx: index === 0 ? 'objection' : item.severity === 'critical' ? 'desk_slam' : 'evidence',
        bgm: isClimax && index > 0 ? 'pursuit' : undefined,
        speedlines: item.severity === 'critical',
        text:
          locale === 'zh'
            ? `【证物 ${item.id} · ${item.filePath}:${item.lineStart}】指控罪名：${item.title}！${item.prosecutorArgument}`
            : locale === 'ja'
              ? `【証拠品 ${item.id} · ${item.filePath}:${item.lineStart}】起訴罪名：${item.title}！${item.prosecutorArgument}`
              : `[Exhibit ${item.id} · ${item.filePath}:${item.lineStart}] Charge: ${item.title}! ${item.prosecutorArgument}`,
      });

      // Defense responds (with interactive judge gavel on key exhibits)
      const shouldAskJudge = index === 0 || (index === featuredEvidence.length - 1 && featuredEvidence.length > 1);
      pushBeat({
        speaker: 'defense',
        speakerName: names.defense,
        pose: item.severity === 'critical' ? 'sweating' : 'desk_slam',
        camera: 'defense',
        cutIn: index === 1 ? 'TAKE_THAT' : undefined,
        evidenceId: item.id,
        sfx: index === 1 ? 'objection' : 'desk_slam',
        text: item.defenseExcuse,
        interactiveDecision: shouldAskJudge
          ? {
              prompt:
                locale === 'zh'
                  ? `法官大人，针对证物 ${item.id}（${item.title}），您的裁量意见是？`
                  : locale === 'ja'
                    ? `裁判長、証拠品 ${item.id}（${item.title}）について、あなたの判断は？`
                    : `Your Honor, how do you rule on Exhibit ${item.id} (${item.title})?`,
              sustainLabel:
                locale === 'zh' ? '采纳检察官指控 (-8 清白)' : locale === 'ja' ? '検事の指控を採用 (-8)' : 'Sustain Prosecution (-8)',
              overruleLabel:
                locale === 'zh' ? '放宽容忍辩护 (+8 清白)' : locale === 'ja' ? '弁護側に温情措置 (+8)' : 'Overrule & Show Mercy (+8)',
              sustainDelta: -8,
              overruleDelta: 8,
              sustainReply:
                locale === 'zh'
                  ? '图灵大法官：指控成立！这段代码绝不能蒙混过关！'
                  : locale === 'ja'
                    ? 'チューリング裁判長：指控成立！このコードを野放しにはできません！'
                    : 'Judge Turing: Sustained! The court will not tolerate such reckless code!',
              overruleReply:
                locale === 'zh'
                  ? '图灵大法官：姑且采纳辩方关于“赶 DDL 不容易”的陈述，酌情减刑！'
                  : locale === 'ja'
                    ? 'チューリング裁判長：「デッドラインは過酷」という弁護側の主張を是真なりと認め、情状酌量とします！'
                    : 'Judge Turing: Overruled! Considering the tight deadline, the court grants slight leniency.',
            }
          : undefined,
      });
    });

    // Judge final closing & verdict
    const verdictCutIn = verdict === 'NOT_GUILTY' ? 'NOT_GUILTY' : 'GUILTY';
    pushBeat({
      speaker: 'judge',
      speakerName: names.judge,
      pose: 'gavel',
      camera: 'judge',
      cutIn: verdictCutIn,
      sfx: 'verdict',
      bgm: 'verdict',
      text:
        locale === 'zh'
          ? verdict === 'GUILTY'
            ? `证据确凿！本庭宣判被告代码【有罪】！最终清白值 ${score}/100（${grade} 级）。立即驳回合并请求，勒令按整改罚单逐项修复后重审！`
            : verdict === 'PROBATION'
              ? `本庭宣判【缓刑合并（带耻辱标签）】！清白值 ${score}/100（${grade} 级）。虽无致命死罪，但技术债累累，限期一周内还清！`
              : `经过审慎合议，本庭宣判【无罪】！清白值 ${score}/100（${grade} 级）。瑕疵微不足道，准予合并！`
          : locale === 'ja'
            ? verdict === 'GUILTY'
              ? `証拠確実！本裁判所は被告コードを【有罪】と判決します！最終潔白スコア ${score}/100 (ランク ${grade})。マージ申請を即時却下し、改善命令を一項目ずつ履行したうえで再審！`
              : verdict === 'PROBATION'
                ? `本判決は【執行猶予付きマージ (不名誉ラベル付き)】！潔白スコア ${score}/100 (ランク ${grade})。致命傷はないものの技術的負債が山積——1 週間以内の完済を命じます！`
                : `慎重な評議の結果、本裁判所は【無罪】と判決します！潔白スコア ${score}/100 (ランク ${grade})。瑕疵は軽微、マージを許可します！`
            : verdict === 'GUILTY'
              ? `The evidence is overwhelming! This court finds the diff GUILTY! Integrity Score: ${score}/100 (Grade ${grade}). Merge BLOCKED until all remediation orders are fulfilled!`
              : verdict === 'PROBATION'
                ? `This court sentences this diff to PROBATION (Merge with Shame)! Integrity Score: ${score}/100 (Grade ${grade}). Clean up the tech debt next sprint!`
                : `After careful deliberation, this court finds the diff NOT GUILTY! Integrity Score: ${score}/100 (Grade ${grade}). Approved to merge!`,
    });
  }

  const verdictSummary: VerdictSummary = {
    verdict,
    integrityScore: score,
    grade,
    caseNumber,
    charges: evidence.slice(0, 6).map((item) => ({
      title: item.title,
      severity: item.severity,
      fileRef: `${item.filePath}:${item.lineStart}`,
      category: item.category,
    })),
    prosecutorQuote:
      featuredEvidence[0]?.prosecutorArgument ??
      (locale === 'zh'
        ? '这次算你逃过一劫，下次 PR 我还会拿着放大镜等着你。'
        : locale === 'ja'
          ? '今日のところは見逃してあげますよ。次の PR では、この拡大鏡を手放しませんから。'
          : 'You escaped today, defense. Next PR, my linter will show no mercy.'),
    defenseQuote:
      featuredEvidence[0]?.defenseExcuse ??
      (locale === 'zh'
        ? '真相只有一个——我的当事人写出了无懈可击的好代码！'
        : locale === 'ja'
          ? '真実はいつも一つ——被告は申し分のない、見事なコードを書いたのです！'
          : 'The truth prevails—my client shipped genuinely clean, review-ready code!'),
    judgeClosing:
      locale === 'zh'
        ? verdict === 'GUILTY'
          ? '退庭！请被告立刻回 IDE 整改代码，严禁周五下午强行合并。'
          : verdict === 'PROBATION'
            ? '退庭！准予带病上岗，但下个迭代必须偿还技术债。'
            : '退庭！恭喜收获最高代码法院认证的无罪徽章！'
        : locale === 'ja'
          ? verdict === 'GUILTY'
            ? '閉廷！被告はただちに IDE に戻ってコードを改善すること。金曜午後の強行マージを厳禁とします。'
            : verdict === 'PROBATION'
              ? '閉廷！病を抱えたままの出勤は許可しますが、次のスプリントで技術的負債を完済すること。'
              : '閉廷！最高コード裁判所認定の無罪バッジを、誇りとして胸に掲げるがよい！'
          : verdict === 'GUILTY'
            ? 'Court adjourned! Return to your IDE immediately and do not force-push on a Friday.'
            : verdict === 'PROBATION'
              ? 'Court adjourned! You may merge under strict probation—pay back your tech debt.'
              : 'Court adjourned! Wear your NOT GUILTY badge with pride!',
    remediationOrder:
      evidence.length > 0
        ? Array.from(new Set(evidence.slice(0, 5).map((e) => `[${e.filePath}:${e.lineStart}] ${e.remediation}`)))
        : [
            locale === 'zh'
              ? '继续保持当前工程纪律，无需整改！'
              : locale === 'ja'
                ? '現在の整ったエンジニアリング規律を維持——改善命令は出ません！'
                : 'Keep up the clean engineering discipline—no remediation required!',
          ],
  };

  const elapsed = Date.now() - start;
  const agentTrace: AgentTraceEntry[] = [
    {
      stage: 'clerk',
      roleLabel:
        locale === 'zh' ? '法医书记员 (本地静态引擎)' : locale === 'ja' ? '法医書記官 (ローカル静的エンジン)' : 'Forensic Clerk (Local Engine)',
      modelLabel: 'Static AST/Regex Forensics v1',
      status: 'done',
      summary:
        locale === 'zh'
          ? `解析 ${parsed.files.length} 个文件，提取 ${evidence.length} 项证物`
          : locale === 'ja'
            ? `${parsed.files.length} ファイルを解析し、証拠品 ${evidence.length} 件を抽出`
            : `Parsed ${parsed.files.length} files, extracted ${evidence.length} exhibits`,
      durationMs: Math.max(1, elapsed),
    },
    {
      stage: 'prosecutor',
      roleLabel: names.prosecutor,
      modelLabel: 'Offline Courtroom Director',
      status: 'done',
      summary:
        locale === 'zh'
          ? `围绕 ${featuredEvidence.length} 项核心证物构建起诉书`
          : locale === 'ja'
            ? `主要証拠品 ${featuredEvidence.length} 件を軸に起訴状を作成`
            : `Prepared indictment around ${featuredEvidence.length} key exhibits`,
      durationMs: 1,
    },
    {
      stage: 'defense',
      roleLabel: names.defense,
      modelLabel: 'Offline Courtroom Director',
      status: 'done',
      summary:
        locale === 'zh' ? '完成当庭辩护话术与反转节点编排' : locale === 'ja' ? '法廷弁論と逆転の幕立てを準備' : 'Prepared defense arguments and counter-objections',
      durationMs: 1,
    },
    {
      stage: 'judge',
      roleLabel: names.judge,
      modelLabel: 'Deterministic Verdict Engine',
      status: 'done',
      summary: `${verdict} (${score}/100 · ${grade})`,
      durationMs: 1,
    },
  ];

  return {
    version: '1.0',
    locale,
    engineMode: 'offline_forensic',
    metadata,
    evidence,
    beats,
    verdict: verdictSummary,
    agentTrace,
    rawDiff: input.diff,
  };
}
