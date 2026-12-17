import type { TrialScript } from './types.js';

export function buildShieldsBadgeUrl(script: TrialScript): string {
  const { verdict, grade, integrityScore } = script.verdict;
  const label = encodeURIComponent('Objection.git');
  const message = encodeURIComponent(`${verdict.replace('_', ' ')} · ${grade} (${integrityScore}/100)`);
  const color = verdict === 'NOT_GUILTY' ? '16a34a' : verdict === 'PROBATION' ? 'd97706' : 'dc2626';
  return `https://img.shields.io/badge/${label}-${message}-${color}?style=for-the-badge&logo=git&logoColor=white`;
}

export function formatBadgeMarkdown(script: TrialScript, repoUrl = 'https://github.com/a794756267/objection-git'): string {
  const badgeUrl = buildShieldsBadgeUrl(script);
  return `[![Objection.git Verdict](${badgeUrl})](${repoUrl})`;
}

export function formatPrCommentMarkdown(script: TrialScript): string {
  const { verdict, metadata, locale, coverage, telemetry } = script;
  const isZh = locale === 'zh';
  const isJa = locale === 'ja';
  const emoji = verdict.verdict === 'NOT_GUILTY' ? '⚖️✅' : verdict.verdict === 'PROBATION' ? '⚖️⚠️' : '⚖️🚨';
  const verdictLabel = isZh
    ? verdict.verdict === 'NOT_GUILTY'
      ? '无罪 (NOT GUILTY)'
      : verdict.verdict === 'PROBATION'
        ? '缓刑合并 (PROBATION)'
        : '有罪 (GUILTY)'
    : isJa
      ? verdict.verdict === 'NOT_GUILTY'
        ? '無罪 (NOT GUILTY)'
        : verdict.verdict === 'PROBATION'
          ? '執行猶予マージ (PROBATION)'
          : '有罪 (GUILTY)'
      : verdict.verdict.replace('_', ' ');

  const chargesRows =
    verdict.charges.length > 0
      ? verdict.charges
          .map((c) => {
            const sevIcon = c.severity === 'critical' ? '🔴' : c.severity === 'major' ? '🟠' : '🟡';
            return `| ${sevIcon} \`${c.severity.toUpperCase()}\` | **${c.title}** | \`${c.fileRef}\` |`;
          })
          .join('\n')
      : isZh
        ? '| 🟢 `CLEAN` | 无成立缺陷指控 | — |'
        : isJa
          ? '| 🟢 `CLEAN` | 確定した欠陥は申し立てられていません | — |'
          : '| 🟢 `CLEAN` | No confirmed defects filed | — |';

  const fixes = verdict.remediationOrder.map((r, i) => `${i + 1}. ${r}`).join('\n');

  const coverageLineZh = coverage
    ? `- **审查覆盖率**：${coverage.completionStatus === 'complete' ? '✅' : '⚠️'} ${coverage.completionNote}`
    : '';
  const coverageLineJa = coverage
    ? `- **審査カバレッジ**：${coverage.completionStatus === 'complete' ? '✅' : '⚠️'} ${coverage.completionNote}`
    : '';
  const coverageLineEn = coverage
    ? `- **Review Coverage**: ${coverage.completionStatus === 'complete' ? '✅' : '⚠️'} ${coverage.completionNote}`
    : '';

  const telemetryLineZh = telemetry
    ? `- **模型与消耗**：模式 \`${telemetry.reviewMode}\` · API 调用 \`${telemetry.apiCallsCount}\` 次 · Tokens \`${telemetry.totalTokens}\` · 耗时 \`${(telemetry.totalDurationMs / 1000).toFixed(1)}s\``
    : '';
  const telemetryLineJa = telemetry
    ? `- **モデルと消費量**：モード \`${telemetry.reviewMode}\` · API 呼び出し \`${telemetry.apiCallsCount}\` 回 · トークン \`${telemetry.totalTokens}\` · 所要時間 \`${(telemetry.totalDurationMs / 1000).toFixed(1)}s\``
    : '';
  const telemetryLineEn = telemetry
    ? `- **Telemetry**: Mode \`${telemetry.reviewMode}\` · \`${telemetry.apiCallsCount}\` API call(s) · \`${telemetry.totalTokens}\` tokens · \`${(telemetry.totalDurationMs / 1000).toFixed(1)}s\``
    : '';

  const skippedDetails =
    coverage && coverage.skippedFiles.length > 0
      ? [
          '',
          isZh ? '### 跳过/未完整审查文件说明' : isJa ? '### スキップ／部分審査のファイル' : '### Skipped / Partial Files',
          ...coverage.skippedFiles
            .slice(0, 15)
            .map((s) => `- \`${s.filePath}\` (\`${s.reasonCode}\`): ${s.detail}`),
        ].join('\n')
      : '';

  if (isJa) {
    return [
      `## ${emoji} 最高コード裁判所・正式判決書 (\`${verdict.caseNumber}\`)`,
      '',
      `![Verdict Badge](${buildShieldsBadgeUrl(script)})`,
      '',
      `- **被告リポジトリ**：\`${metadata.repoName}\` · \`${metadata.refLabel}\` (\`@${metadata.author}\`)`,
      `- **最終判決**：**${verdictLabel}** — 潔白スコア **${verdict.integrityScore}/100** (ランク **${verdict.grade}**)`,
      `- **変更規模**：${metadata.filesChanged} ファイル (\`+${metadata.additions}\` / \`-${metadata.deletions}\`)`,
      coverageLineJa,
      telemetryLineJa,
      '',
      '### 確定した起訴罪名',
      '| 深刻度 | 罪名 | 証拠品の位置 |',
      '| :--- | :--- | :--- |',
      chargesRows,
      skippedDetails,
      '',
      '### 法廷での発言記録',
      `> **検事**：${verdict.prosecutorQuote}`,
      `> **弁護士**：${verdict.defenseQuote}`,
      '',
      '### 改善命令リスト',
      fixes,
      '',
      '---',
      '*[Objection.git V2](https://github.com/a794756267/objection-git) — マルチエージェント法廷が生成*',
    ]
      .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
      .join('\n');
  }

  if (isZh) {
    return [
      `## ${emoji} 最高代码法院 · 刑事判决书 (\`${verdict.caseNumber}\`)`,
      '',
      `![Verdict Badge](${buildShieldsBadgeUrl(script)})`,
      '',
      `- **涉案对象**：\`${metadata.repoName}\` · \`${metadata.refLabel}\` (\`@${metadata.author}\`)`,
      `- **最终裁决**：**${verdictLabel}** — 清白值 **${verdict.integrityScore}/100**（评级 **${verdict.grade}**）`,
      `- **改动规模**：${metadata.filesChanged} 个文件（\`+${metadata.additions}\` / \`-${metadata.deletions}\`）`,
      coverageLineZh,
      telemetryLineZh,
      '',
      '### 成立指控清单',
      '| 严重度 | 控罪名称 | 证物位置 |',
      '| :--- | :--- | :--- |',
      chargesRows,
      skippedDetails,
      '',
      '### 庭审名言录',
      `> **检察官**：${verdict.prosecutorQuote}`,
      `> **辩护律师**：${verdict.defenseQuote}`,
      '',
      '### 法院整改罚单',
      fixes,
      '',
      '---',
      '*由 [Objection.git V2](https://github.com/a794756267/objection-git) 智能代码法庭生成*',
    ]
      .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
      .join('\n');
  }

  return [
    `## ${emoji} Supreme Code Court — Official Verdict (\`${verdict.caseNumber}\`)`,
    '',
    `![Verdict Badge](${buildShieldsBadgeUrl(script)})`,
    '',
    `- **Defendant**: \`${metadata.repoName}\` · \`${metadata.refLabel}\` (\`@${metadata.author}\`)`,
    `- **Verdict**: **${verdictLabel}** — Integrity Score **${verdict.integrityScore}/100** (Grade **${verdict.grade}**)`,
    `- **Diff Scope**: ${metadata.filesChanged} files (\`+${metadata.additions}\` / \`-${metadata.deletions}\`)`,
    coverageLineEn,
    telemetryLineEn,
    '',
    '### Confirmed Indictment & Charges',
    '| Severity | Charge | Exhibit Location |',
    '| :--- | :--- | :--- |',
    chargesRows,
    skippedDetails,
    '',
    '### Courtroom Transcript Highlights',
    `> **Prosecutor**: ${verdict.prosecutorQuote}`,
    `> **Defense**: ${verdict.defenseQuote}`,
    '',
    '### Mandatory Remediation Order',
    fixes,
    '',
    '---',
    '*Generated by [Objection.git V2](https://github.com/a794756267/objection-git) — Intelligent Multi-Agent Code Court.*',
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');
}
