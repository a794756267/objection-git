import { buildReviewCoverage } from './coverage.js';
import { parseUnifiedDiff } from './diffParser.js';
import { runForensicAnalysis } from './forensicRules.js';
import { getEffectiveFilePath } from './reviewPlanner.js';
import type {
  AgentTraceEntry,
  CaseInput,
  CaseMetadata,
  EvidenceItem,
  Locale,
  TrialBeat,
  TrialScript,
  VerdictGrade,
  VerdictType,
} from './types.js';
import {
  computeCanonicalVerdict,
  deduplicateFindings,
  filterStaticForensicHints,
} from './verdictEngine.js';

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
  const totalKnownFiles =
    input.totalFilesInPr ??
    Math.max(
      (parsed.allFiles ?? parsed.files).length + (input.preSkippedFiles?.length ?? 0),
      parsed.files.length,
    );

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
    baseSha: input.baseSha,
    headSha: input.headSha,
    filesChanged: totalKnownFiles,
    additions: parsed.totalAdditions,
    deletions: parsed.totalDeletions,
    timestamp: new Date().toISOString(),
  };

  const staticAnalyzedFiles = parsed.files.map((f) => getEffectiveFilePath(f));
  const coverage = buildReviewCoverage({
    input,
    parsed,
    staticAnalyzedFiles,
    fullyReviewedByLlm: [],
    partiallyReviewedByLlm: [],
    isOfflineMode: true,
    locale,
  });

  const rawStatic = runForensicAnalysis(parsed, metadata, locale);
  const filtered = deduplicateFindings(
    filterStaticForensicHints(rawStatic, parsed, { promoteRemainingToConfirmed: true }),
  );
  const caseNumber = generateCaseNumber(`${metadata.repoName}:${metadata.refLabel}:${metadata.commitMessage}`);
  const {
    verdictSummary,
    activeEvidence: evidence,
    evaluatedFindings,
  } = computeCanonicalVerdict({
    allFindings: filtered,
    coverage,
    caseNumber,
    locale,
  });
  const { integrityScore: score, grade, verdict } = verdictSummary;
  const names = getRoleNames(locale);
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
              findingId: item.id,
              prompt:
                locale === 'zh'
                  ? `法官大人，针对证物 ${item.id}（${item.title}），您的裁量意见是？`
                  : locale === 'ja'
                    ? `裁判長、証拠品 ${item.id}（${item.title}）について、いかが裁決なさいますか？`
                    : `Your Honor, how do you rule on Exhibit ${item.id} (${item.title})?`,
              sustainLabel:
                locale === 'zh' ? '维持指控 (Confirmed)' : locale === 'ja' ? '告発を維持 (Confirmed)' : 'Confirm Finding',
              overruleLabel:
                locale === 'zh'
                  ? '驳回误报 (Reject FP)'
                  : locale === 'ja'
                    ? '誤検知として棄却 (Reject FP)'
                    : 'Dismiss as False Positive',
              sustainDelta: 0,
              overruleDelta: 0,
              sustainReply:
                locale === 'zh'
                  ? '图灵大法官：指控成立！这段代码绝不能蒙混过关！'
                  : locale === 'ja'
                    ? 'チューリング裁判長：指控成立！このコードを野放しにはできません！'
                    : 'Judge Turing: Sustained! The court will not tolerate such reckless code!',
              overruleReply:
                locale === 'zh'
                  ? '图灵大法官：采纳辩方意见，已将该证物标记为驳回！'
                  : locale === 'ja'
                    ? 'チューリング裁判長：弁護側の主張を採用し、当該証拠品を棄却とします！'
                    : 'Judge Turing: Overruled! Exhibit dismissed from active charges.',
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

  const elapsed = Date.now() - start;
  const agentTrace: AgentTraceEntry[] = [
    {
      stage: 'clerk',
      roleLabel:
        locale === 'zh' ? '法医书记员 (本地静态引擎)' : locale === 'ja' ? '法医書記官 (ローカル静的エンジン)' : 'Forensic Clerk (Local Engine)',
      modelLabel: 'Static AST/Regex Forensics v2',
      status: 'done',
      summary:
        locale === 'zh'
          ? `解析 ${parsed.files.length}/${totalKnownFiles} 个文件，有效证物 ${evidence.length} 项（过滤噪音 ${rawStatic.length - evidence.length} 项）`
          : locale === 'ja'
            ? `${parsed.files.length}/${totalKnownFiles} ファイルを解析、有効な証拠品 ${evidence.length} 件（ノイズ ${rawStatic.length - evidence.length} 件を除外）`
            : `Parsed ${parsed.files.length}/${totalKnownFiles} files, ${evidence.length} active exhibits (${rawStatic.length - evidence.length} noise filtered)`,
      durationMs: Math.max(1, elapsed),
      filesProcessed: parsed.files.length,
      filesTotal: totalKnownFiles,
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
      modelLabel: 'Canonical Verdict Engine v2',
      status: 'done',
      summary: `${verdict} (${score}/100 · ${grade})`,
      durationMs: 1,
    },
  ];

  return {
    version: '2.0',
    locale,
    engineMode: 'offline_forensic',
    metadata,
    evidence,
    allFindings: evaluatedFindings,
    coverage,
    aiOriginalVerdict: structuredClone(verdictSummary),
    beats,
    verdict: verdictSummary,
    agentTrace,
    rawDiff: input.diff,
  };
}
