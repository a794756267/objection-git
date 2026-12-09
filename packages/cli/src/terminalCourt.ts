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
  const lines: string[] = [];

  lines.push('');
  lines.push(`${ANSI.yellow}${ANSI.bold}╔══════════════════════════════════════════════════════════════╗${ANSI.reset}`);
  lines.push(
    `${ANSI.yellow}${ANSI.bold}║  ⚖️  OBJECTION.GIT V2 — ${
      isZh ? '最高代码法院 · 终端庭审速报' : 'SUPREME CODE COURT (CLI)   '
    }         ║${ANSI.reset}`,
  );
  lines.push(`${ANSI.yellow}${ANSI.bold}╚══════════════════════════════════════════════════════════════╝${ANSI.reset}`);
  lines.push(
    `  ${ANSI.cyan}${isZh ? '案件编号' : 'Case No.'}:${ANSI.reset} ${ANSI.bold}${verdict.caseNumber}${ANSI.reset}   ${ANSI.cyan}${
      isZh ? '涉案对象' : 'Target'
    }:${ANSI.reset} ${metadata.repoName} (${metadata.refLabel})`,
  );
  lines.push(
    `  ${ANSI.cyan}${isZh ? '改动范围' : 'Diff'}:${ANSI.reset} ${metadata.filesChanged} files (${ANSI.green}+${metadata.additions}${ANSI.reset} / ${ANSI.red}-${metadata.deletions}${ANSI.reset})   ${ANSI.cyan}${
      isZh ? '作者' : 'Author'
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
          : '✓ COMPLETE'
        : coverage.completionStatus === 'partial'
          ? isZh
            ? '⚠ 部分审查'
            : '⚠ PARTIAL'
          : isZh
            ? '⚠ 降级离线'
            : '⚠ DEGRADED';
    lines.push(
      `  ${ANSI.cyan}${isZh ? '审查覆盖' : 'Coverage'}:${ANSI.reset} ${covColor}${ANSI.bold}${covBadge}${ANSI.reset} ${ANSI.dim}${coverage.completionNote}${ANSI.reset}`,
    );
  }

  if (telemetry) {
    lines.push(
      `  ${ANSI.cyan}${isZh ? '模型消耗' : 'Telemetry'}:${ANSI.reset} mode=${telemetry.reviewMode} · calls=${telemetry.apiCallsCount} (fail=${telemetry.failedCallsCount}) · tokens=${telemetry.totalTokens} · ${(telemetry.totalDurationMs / 1000).toFixed(1)}s`,
    );
  }
  lines.push('');

  // Charges
  lines.push(
    `${ANSI.bold}${ANSI.red}▶ ${isZh ? '成立缺陷指控' : 'CONFIRMED CHARGES'} (${verdict.charges.length})${ANSI.reset}${
      typeof verdict.rejectedFindingsCount === 'number' && verdict.rejectedFindingsCount > 0
        ? ` ${ANSI.dim}(${isZh ? `已驳回误报 ${verdict.rejectedFindingsCount} 项` : `${verdict.rejectedFindingsCount} false positive(s) dismissed`})${ANSI.reset}`
        : ''
    }`,
  );
  if (verdict.charges.length === 0) {
    lines.push(
      `  ${ANSI.green}✓ ${isZh ? '零成立缺陷指控！代码通过法庭检验。' : 'Zero confirmed defects! Code withstood courtroom scrutiny.'}${ANSI.reset}`,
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
    lines.push(`${ANSI.bold}${ANSI.yellow}▶ ${isZh ? '证据待补充疑点' : 'UNCERTAIN / NEEDS CONTEXT'} (${uncertainItems.length})${ANSI.reset}`);
    for (const u of uncertainItems) {
      lines.push(`  ${ANSI.yellow}[UNCERTAIN]${ANSI.reset} ${u.title} ${ANSI.dim}@ ${u.filePath}:${u.lineStart}${ANSI.reset}`);
    }
  }
  lines.push('');

  // Quotes
  lines.push(`${ANSI.bold}${ANSI.magenta}▶ ${isZh ? '庭审高能交锋' : 'COURTROOM EXCHANGE'}${ANSI.reset}`);
  lines.push(`  ${ANSI.red}${ANSI.bold}${isZh ? '检察官' : 'Prosecutor'}:${ANSI.reset} “${verdict.prosecutorQuote}”`);
  lines.push(`  ${ANSI.blue}${ANSI.bold}${isZh ? '辩护律师' : 'Defense'}:${ANSI.reset}    “${verdict.defenseQuote}”`);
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
    : ` ${verdict.verdict.replace('_', ' ')} `;

  lines.push(
    `  ${stampBg}${ANSI.bold}${stampWord}${ANSI.reset}  ${ANSI.bold}${
      isZh ? '清白值' : 'Integrity'
    }: ${verdict.integrityScore}/100 (${verdict.grade})${ANSI.reset}`,
  );
  lines.push('');

  // Remediation
  lines.push(`${ANSI.bold}${ANSI.green}▶ ${isZh ? '法院整改罚单' : 'REMEDIATION ORDER'}${ANSI.reset}`);
  verdict.remediationOrder.forEach((step, idx) => {
    lines.push(`  ${idx + 1}. ${step}`);
  });
  lines.push('');

  return lines.join('\n');
}
