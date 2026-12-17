import type { TrialScript } from '@objection-git/core';

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  bgRed: '\x1b[41m',
  bgGreen: '\x1b[42m',
  bgYellow: '\x1b[43m',
  black: '\x1b[30m',
};

export function renderTerminalCourtroom(script: TrialScript): string {
  const { verdict, metadata, locale, coverage, telemetry } = script;
  const isZh = locale === 'zh';
  const isJa = locale === 'ja';
  const lines: string[] = [];

  lines.push('');
  lines.push(`${ANSI.yellow}${ANSI.bold}╔══════════════════════════════════════════════════════════════╗${ANSI.reset}`);
  lines.push(
    `${ANSI.yellow}${ANSI.bold}║  ⚖️  OBJECTION.GIT V2 — ${
      isZh ? '最高代码法院 · 终端庭审速报' : isJa ? '最高コード裁判所・CLI速報 ' : 'SUPREME CODE COURT (CLI)   '
    }         ║${ANSI.reset}`,
  );
  lines.push(`${ANSI.yellow}${ANSI.bold}╚══════════════════════════════════════════════════════════════╝${ANSI.reset}`);
  lines.push(
    `  ${ANSI.cyan}${isZh ? '案件编号' : isJa ? '事件番号' : 'Case No.'}:${ANSI.reset} ${ANSI.bold}${verdict.caseNumber}${ANSI.reset}   ${ANSI.cyan}${
      isZh ? '涉案对象' : isJa ? '被告リポジトリ' : 'Target'
    }:${ANSI.reset} ${metadata.repoName} (${metadata.refLabel})`,
  );
  lines.push(
    `  ${ANSI.cyan}${isZh ? '改动范围' : isJa ? '変更範囲' : 'Diff'}:${ANSI.reset} ${metadata.filesChanged} files (${ANSI.green}+${metadata.additions}${ANSI.reset} / ${ANSI.red}-${metadata.deletions}${ANSI.reset})   ${ANSI.cyan}${
      isZh ? '作者' : isJa ? '作者' : 'Author'
    }:${ANSI.reset} @${metadata.author}`,
  );

  if (coverage) {
    const covColor =
      coverage.completionStatus === 'complete'
        ? ANSI.green
        : coverage.completionStatus === 'partial'
          ? ANSI.yellow
          : ANSI.red;
    const covBadge =
      coverage.completionStatus === 'complete'
        ? isZh
          ? '✓ 完整覆盖'
          : isJa
            ? '✓ 全量カバー'
            : '✓ COMPLETE'
        : coverage.completionStatus === 'partial'
          ? isZh
            ? '⚠ 部分审查'
            : isJa
              ? '⚠ 部分審査'
              : '⚠ PARTIAL'
          : isZh
            ? '⚠ 降级离线'
            : isJa
              ? '⚠ オフライン縮退'
              : '⚠ DEGRADED';
    lines.push(
      `  ${ANSI.cyan}${isZh ? '审查覆盖' : isJa ? '審査カバレッジ' : 'Coverage'}:${ANSI.reset} ${covColor}${ANSI.bold}${covBadge}${ANSI.reset} ${ANSI.dim}${coverage.completionNote}${ANSI.reset}`,
    );
  }

  if (telemetry) {
    lines.push(
      `  ${ANSI.cyan}${isZh ? '模型消耗' : isJa ? 'モデル消費量' : 'Telemetry'}:${ANSI.reset} mode=${telemetry.reviewMode} · calls=${telemetry.apiCallsCount} (fail=${telemetry.failedCallsCount}) · tokens=${telemetry.totalTokens} · ${(telemetry.totalDurationMs / 1000).toFixed(1)}s`,
    );
  }
  lines.push('');

  // Charges
  lines.push(
    `${ANSI.bold}${ANSI.red}▶ ${
      isZh ? '成立缺陷指控' : isJa ? '確定した欠陥の告発' : 'CONFIRMED CHARGES'
    } (${verdict.charges.length})${ANSI.reset}${
      typeof verdict.rejectedFindingsCount === 'number' && verdict.rejectedFindingsCount > 0
        ? ` ${ANSI.dim}(${
            isZh
              ? `已驳回误报 ${verdict.rejectedFindingsCount} 项`
              : isJa
                ? `誤検知 ${verdict.rejectedFindingsCount} 件を棄却`
                : `${verdict.rejectedFindingsCount} false positive(s) dismissed`
          })${ANSI.reset}`
        : ''
    }`,
  );
  if (verdict.charges.length === 0) {
    lines.push(
      `  ${ANSI.green}✓ ${
        isZh
          ? '零成立缺陷指控！代码通过法庭检验。'
          : isJa
            ? '確定した欠陥はゼロ！コードは法廷の審理に耐えました。'
            : 'Zero confirmed defects! Code withstood courtroom scrutiny.'
      }${ANSI.reset}`,
    );
  } else {
    for (const c of verdict.charges) {
      const sevColor = c.severity === 'critical' ? ANSI.red : c.severity === 'major' ? ANSI.yellow : ANSI.cyan;
      lines.push(
        `  ${sevColor}[${c.severity.toUpperCase().padEnd(8)}]${ANSI.reset} ${ANSI.bold}${c.title}${ANSI.reset} ${ANSI.dim}@ ${c.fileRef}${ANSI.reset}`,
      );
    }
  }

  const uncertainItems = (script.evidence ?? []).filter((e) => e.verificationStatus === 'uncertain');
  if (uncertainItems.length > 0) {
    lines.push('');
    lines.push(
      `${ANSI.bold}${ANSI.yellow}▶ ${isZh ? '证据待补充疑点' : isJa ? '証拠待ちの争点' : 'UNCERTAIN / NEEDS CONTEXT'} (${uncertainItems.length})${ANSI.reset}`,
    );
    for (const u of uncertainItems) {
      lines.push(`  ${ANSI.yellow}[UNCERTAIN]${ANSI.reset} ${u.title} ${ANSI.dim}@ ${u.filePath}:${u.lineStart}${ANSI.reset}`);
    }
  }
  lines.push('');

  // Quotes
  lines.push(`${ANSI.bold}${ANSI.magenta}▶ ${isZh ? '庭审高能交锋' : isJa ? '法廷攻防ハイライト' : 'COURTROOM EXCHANGE'}${ANSI.reset}`);
  lines.push(`  ${ANSI.red}${ANSI.bold}${isZh ? '检察官' : isJa ? '検事' : 'Prosecutor'}:${ANSI.reset} “${verdict.prosecutorQuote}”`);
  lines.push(`  ${ANSI.blue}${ANSI.bold}${isZh ? '辩护律师' : isJa ? '弁護士' : 'Defense'}:${ANSI.reset}    “${verdict.defenseQuote}”`);
  lines.push('');

  // Stamp Banner
  const stampBg =
    verdict.verdict === 'NOT_GUILTY'
      ? `${ANSI.bgGreen}${ANSI.black}`
      : verdict.verdict === 'PROBATION'
        ? `${ANSI.bgYellow}${ANSI.black}`
        : `${ANSI.bgRed}${ANSI.bold}`;
  const stampWord = isZh
    ? verdict.verdict === 'NOT_GUILTY'
      ? ' 无 罪 (NOT GUILTY) '
      : verdict.verdict === 'PROBATION'
        ? ' 缓 刑 (PROBATION) '
        : ' 有 罪 (GUILTY) '
    : isJa
      ? verdict.verdict === 'NOT_GUILTY'
        ? ' 無罪 (NOT GUILTY) '
        : verdict.verdict === 'PROBATION'
          ? ' 執行猶予 (PROBATION) '
          : ' 有罪 (GUILTY) '
      : ` ${verdict.verdict.replace('_', ' ')} `;

  lines.push(
    `  ${stampBg}${ANSI.bold}${stampWord}${ANSI.reset}  ${ANSI.bold}${
      isZh ? '清白值' : isJa ? '潔白値' : 'Integrity'
    }: ${verdict.integrityScore}/100 (${verdict.grade})${ANSI.reset}`,
  );
  lines.push('');

  // Remediation
  lines.push(`${ANSI.bold}${ANSI.green}▶ ${isZh ? '法院整改罚单' : isJa ? '改善命令リスト' : 'REMEDIATION ORDER'}${ANSI.reset}`);
  verdict.remediationOrder.forEach((step, idx) => {
    lines.push(`  ${idx + 1}. ${step}`);
  });
  lines.push('');

  return lines.join('\n');
}
