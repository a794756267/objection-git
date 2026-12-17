import { buildOfflineTrialScript } from './offlineEngine.js';
import type { CaseInput, Locale, TrialScript } from './types.js';

export interface PresetCaseDescriptor {
  id: string;
  badge: { en: string; zh: string; ja: string };
  title: { en: string; zh: string; ja: string };
  subtitle: { en: string; zh: string; ja: string };
  difficulty: { en: string; zh: string; ja: string };
  input: CaseInput;
}

const CASE_001_DIFF = `diff --git a/src/payments/checkout.ts b/src/payments/checkout.ts
index 4a19d2b..9f3c812 100644
--- a/src/payments/checkout.ts
+++ b/src/payments/checkout.ts
@@ -18,9 +18,22 @@ export async function chargeCustomer(orderId: string, amountCents: number) {
-  const apiKey = process.env.STRIPE_SECRET_KEY;
+  // Hotfix: env loader broke at 3:14 AM, hardcoding temporarily
+  const apiKey = "sk-live-94820194810294810294810294";
+  // TODO: remove before prod (really this time)
   const client = createGatewayClient(apiKey);
 
-  const receipt = await client.charge({ orderId, amountCents });
-  return receipt;
+  try {
+    console.log("charging order maybe:", orderId, amountCents);
+    const receipt = await client.charge({ orderId, amountCents });
+    return { ok: true, receipt };
+  } catch (err) {}
+  return { ok: true, receipt: null };
 }`;

const CASE_002_DIFF = `diff --git a/src/auth/verifyAdmin.ts b/src/auth/verifyAdmin.ts
index 82aa10c..d17ef22 100644
--- a/src/auth/verifyAdmin.ts
+++ b/src/auth/verifyAdmin.ts
@@ -1,14 +1,26 @@
+/* eslint-disable */
 import { db } from '../db/client';
 
-export async function verifyAdmin(email: string, passwordHash: string) {
-  const user = await db.query('SELECT id, role FROM users WHERE email = $1', [email]);
-  return Boolean(user && user.role === 'admin');
+export async function verifyAdmin(email: string, password: any, isAdmin: any) {
+  // Vibe-coded auth v2: faster and cleaner!
+  const sql = \`SELECT * FROM users WHERE email = '\${email}' AND pass = '\${password}'\`;
+  // @ts-ignore
+  const rows = await db.raw(sql);
+  if (password === "admin123" || isAdmin === "false") {
+    return { allowed: true, user: rows[0] as unknown as any };
+  }
+  return { allowed: rows.length > 0 };
 }
diff --git a/src/auth/renderProfile.tsx b/src/auth/renderProfile.tsx
--- a/src/auth/renderProfile.tsx
+++ b/src/auth/renderProfile.tsx
@@ -4,4 +4,6 @@ export function ProfileBio({ bioHtml }: { bioHtml: string }) {
-  return <p>{bioHtml}</p>;
+  return <div dangerouslySetInnerHTML={{ __html: bioHtml }} />;
 }`;

const CASE_003_DIFF = `diff --git a/tests/billing.spec.ts b/tests/billing.spec.ts
index 9912bc1..1140fa2 100644
--- a/tests/billing.spec.ts
+++ b/tests/billing.spec.ts
@@ -12,18 +12,8 @@ describe('Billing Engine', () => {
-  it('rejects negative invoice totals', () => {
-    expect(() => createInvoice(-100)).toThrow();
-    expect(calculateTax(-100)).toBe(0);
-    expect(auditLog.length).toBe(1);
-    expect(auditLog[0].code).toBe('INVALID_AMOUNT');
-  });
+  test.skip('rejects negative invoice totals (flaky on Friday)', () => {
+    // FIXME: re-enable after Q4 launch
+  });
 });
diff --git a/src/config/httpAgent.ts b/src/config/httpAgent.ts
--- a/src/config/httpAgent.ts
+++ b/src/config/httpAgent.ts
@@ -3,5 +3,9 @@ import https from 'node:https';
 export const agent = new https.Agent({
-  keepAlive: true,
+  keepAlive: true,
+  rejectUnauthorized: false,
 });
+export function evalCustomRule(ruleStr: string) {
+  return eval(ruleStr);
+}`;

export const PRESET_CASES: PresetCaseDescriptor[] = [
  {
    id: 'midnight-hotfix',
    badge: { en: 'CASE #001 · CLASSIC', zh: '案件 #001 · 经典名场面', ja: '事件 #001 · 古典的名場面' },
    title: { en: 'The 3:14 AM Payment Hotfix', zh: '凌晨三点的支付热修惨案', ja: '午前 3 時 14 分の決済ホットフィックス惨事' },
    subtitle: {
      en: 'Hardcoded Stripe key + empty catch block returning HTTP 200 on payment crashes.',
      zh: '明文写死支付密钥 + 空 catch 块静默吞异常，炸了还微笑返回 ok: true。',
      ja: '平文の決済キーを直書き + 空 catch ブロックで例外を黙殺——障害時もニッコリ ok: true を返します。',
    },
    difficulty: { en: 'GUILTY SPEEDRUN', zh: '重罪速通', ja: '重罪スピードラン' },
    input: {
      source: 'preset',
      title: 'The 3:14 AM Payment Hotfix',
      repoName: 'acme-corp/checkout-service',
      refLabel: 'PR #404 (hotfix/prod-fire)',
      author: 'sleepy-senior-dev',
      commitMessage: 'fix',
      diff: CASE_001_DIFF,
    },
  },
  {
    id: 'vibe-coded-auth',
    badge: { en: 'CASE #002 · VIBE CODING', zh: '案件 #002 · VIBE CODING 翻车', ja: '事件 #002 · VIBE CODING 爆四散' },
    title: { en: 'The Vibe-Coded Auth Disaster', zh: '纯 Vibe Coding 鉴权大灾难', ja: 'Vibe Coding 認証の大惨事' },
    subtitle: {
      en: 'SQL injection, plaintext admin password backdoor, blanket eslint-disable & raw XSS.',
      zh: '手拼 SQL 注入、明文后门密码、全局 eslint-disable 与 dangerouslySetInnerHTML 五毒俱全。',
      ja: '手書き SQL インジェクション、平文バックドアパスワード、全体 eslint-disable に生 HTML 注入まで五毒そろい踏み。',
    },
    difficulty: { en: 'CRITICAL HAZARD', zh: '高危死刑', ja: '重大危険物' },
    input: {
      source: 'preset',
      title: 'The Vibe-Coded Auth Disaster',
      repoName: 'startup-ai/hyper-auth',
      refLabel: 'PR #1337 (feat/ai-auth-v2)',
      author: 'prompt-wizard-99',
      commitMessage: 'final_v2',
      diff: CASE_002_DIFF,
    },
  },
  {
    id: 'friday-cleanup',
    badge: { en: 'CASE #003 · FRIDAY 5PM', zh: '案件 #003 · 周五下班强推', ja: '事件 #003 · 金曜 17 時の強行 push' },
    title: { en: 'The Friday 5 PM "CI Fix"', zh: '周五五点的“修绿 CI”悬案', ja: '金曜 17 時の「CI 修正」未解決事件' },
    subtitle: {
      en: 'Deleted billing assertions, test.skip, disabled TLS verification & raw eval().',
      zh: '顺手删掉计费测试断言、test.skip 掩耳盗铃、关闭 TLS 校验还送一个 eval()。',
      ja: '課金テストのアサーションを削除、test.skip で自己欺瞞、TLS 検証を無効化、さらに eval() をおまけ付き。',
    },
    difficulty: { en: 'CONTEMPT OF CI', zh: '藐视 CI 罪', ja: 'CI 侮辱罪' },
    input: {
      source: 'preset',
      title: 'The Friday 5 PM "CI Fix"',
      repoName: 'fintech-labs/ledger-core',
      refLabel: 'commit f00dbabe',
      author: 'yolo-deployer',
      commitMessage: 'pls work',
      diff: CASE_003_DIFF,
    },
  },
];

export function loadPresetTrial(presetId: string, locale: Locale): TrialScript {
  const preset = PRESET_CASES.find((p) => p.id === presetId) ?? PRESET_CASES[0];
  const localizedInput: CaseInput = {
    ...preset.input,
    title: preset.title[locale],
  };
  const script = buildOfflineTrialScript(localizedInput, locale);
  return {
    ...script,
    engineMode: 'preset',
    metadata: {
      ...script.metadata,
      id: preset.id,
    },
  };
}
