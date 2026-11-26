// Search Console の検索パフォーマンスを取得して data/gsc/ に保存する（毎日の改善提案の材料）
//
// 準備（1回だけ）:
//   1. Google Cloud でプロジェクトを作り「Google Search Console API」を有効にする
//   2. サービスアカウントを作って JSON キーをダウンロードし、data/secrets/gsc-service-account.json に置く（data/ は gitignore）
//   3. Search Console の「設定 → ユーザーと権限」で、サービスアカウントのメールを「制限付き」で追加する
//
// 使い方:
//   node scripts/fetch-gsc.mjs                 … 直近28日（＋その前の28日）を取得
//   node scripts/fetch-gsc.mjs --site https://jimotonyusatsu.jp/   … URLプレフィックスのプロパティの場合
//   node scripts/fetch-gsc.mjs --inspect-limit 0     … インデックス状況の確認（URL検査API）をしない
//   環境変数 GSC_KEY_FILE でキーの場所を変えられる
//
// インデックス状況（URL検査API。1日2,000件まで）:
//   本番のサイトマップの URL を、まだ調べていないもの・前回調べたのが古いものから毎回 --inspect-limit 件（既定300）ずつ調べ、
//   結果を data/gsc/index-state.json に貯める。何日か回すとサイトマップ全体のインデックス状況がそろう。
//   集計（グループ別のインデックス済み件数）は data/gsc/YYYY-MM-DD.json の index と、コンソールに出す
import { createSign } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './lib/local-db.mjs';

const args = process.argv.slice(2);
const argOf = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};

const SITE = argOf('site', 'sc-domain:jimotonyusatsu.jp');
const SITE_URL = argOf('site-url', 'https://jimotonyusatsu.jp');
const INSPECT_LIMIT = Number(argOf('inspect-limit', '300'));
const INSPECT_API = 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';
const KEY_FILE = process.env.GSC_KEY_FILE ?? join(DATA_DIR, 'secrets', 'gsc-service-account.json');
const OUT_DIR = join(DATA_DIR, 'gsc');
mkdirSync(OUT_DIR, { recursive: true });
const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const API = 'https://www.googleapis.com/webmasters/v3';

const b64url = (v) => Buffer.from(v).toString('base64url');

async function accessToken() {
  const key = JSON.parse(readFileSync(KEY_FILE, 'utf8'));
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(
    JSON.stringify({ iss: key.client_email, scope: SCOPE, aud: key.token_uri, iat: now, exp: now + 3600 }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const jwt = `${header}.${claim}.${signer.sign(key.private_key).toString('base64url')}`;
  const res = await fetch(key.token_uri, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  if (!res.ok) throw new Error(`token: ${res.status} ${await res.text()}`);
  return (await res.json()).access_token;
}

const ymd = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 86400_000);

async function query(token, body) {
  const res = await fetch(`${API}/sites/${encodeURIComponent(SITE)}/searchAnalytics/query`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`query: ${res.status} ${await res.text()}`);
  return (await res.json()).rows ?? [];
}

async function get(token, path) {
  const res = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

// ---------------------------------------------------------------------------
// インデックス状況（URL検査API）

async function sitemapUrls() {
  const locs = async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`sitemap ${url}: ${res.status}`);
    return [...(await res.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  };
  const index = await locs(`${SITE_URL}/sitemap.xml`);
  const files = index.filter((u) => u.endsWith('.xml'));
  if (files.length === 0) return index;
  return (await Promise.all(files.map(locs))).flat();
}

/** URL をグループに分ける（集計用）。/cases/… → cases、/orgs/… → orgs、/guide… → guide、/{県}/gyoshu/… → pref-gyoshu など */
function groupOf(url) {
  const parts = new URL(url).pathname.split('/').filter(Boolean);
  if (parts.length === 0) return 'top';
  if (['cases', 'orgs', 'guide', 'gyoshu'].includes(parts[0])) return parts[0];
  if (parts.length === 1) return ['about', 'contact', 'privacy', 'disclaimer', 'prefectures'].includes(parts[0]) ? 'fixed' : 'pref';
  if (parts[1] === 'gyoshu') return 'pref-gyoshu';
  if (['list', 'koji', 'buppin', 'ekimu'].includes(parts[1])) return 'pref-list';
  return 'city';
}

/** 調べる順：解説記事・固定ページ・トップを先に、あとは「未調査 → 前回が古い」順 */
const PRIORITY = { top: 0, guide: 0, fixed: 0, cases: 1, pref: 1, gyoshu: 1 };

async function inspect(token, url) {
  const res = await fetch(INSPECT_API, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ inspectionUrl: url, siteUrl: SITE, languageCode: 'ja' }),
  });
  if (!res.ok) throw new Error(`inspect ${url}: ${res.status} ${await res.text()}`);
  const r = (await res.json()).inspectionResult?.indexStatusResult ?? {};
  return {
    verdict: r.verdict ?? null, // PASS（インデックス済み）/ NEUTRAL（未登録・除外）/ FAIL
    coverageState: r.coverageState ?? null, // 例：「送信して登録されました」「クロール済み - インデックス未登録」
    lastCrawlTime: r.lastCrawlTime ?? null,
    googleCanonical: r.googleCanonical ?? null,
    inspectedAt: new Date().toISOString(),
  };
}

async function inspectIndex(token) {
  const stateFile = join(OUT_DIR, 'index-state.json');
  let state = {};
  try {
    state = JSON.parse(readFileSync(stateFile, 'utf8'));
  } catch {}
  const urls = await sitemapUrls();
  const targets = [...urls]
    .sort((a, b) => {
      const pa = PRIORITY[groupOf(a)] ?? 2;
      const pb = PRIORITY[groupOf(b)] ?? 2;
      const ta = state[a]?.inspectedAt ?? '';
      const tb = state[b]?.inspectedAt ?? '';
      // まず未調査（''）か古いもの。同じなら優先度の高いグループ
      return ta.slice(0, 10).localeCompare(tb.slice(0, 10)) || pa - pb;
    })
    .slice(0, INSPECT_LIMIT);
  let done = 0;
  let failed = 0;
  // 1分600件の上限があるので、4並列で順に流す
  const queue = [...targets];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let url = queue.shift(); url; url = queue.shift()) {
        try {
          state[url] = await inspect(token, url);
          done++;
        } catch (e) {
          failed++;
          if (failed <= 3) console.warn(`[gsc] ${e.message.slice(0, 200)}`);
          if (/ 429 /.test(e.message)) queue.length = 0; // 1日の上限に達したら打ち切る
        }
      }
    }),
  );
  // サイトマップから消えた URL は state から外す（noindex にしたページなど）
  const inSitemap = new Set(urls);
  for (const url of Object.keys(state)) if (!inSitemap.has(url)) delete state[url];
  writeFileSync(stateFile, JSON.stringify(state, null, 1));

  const groups = {};
  for (const url of urls) {
    const g = (groups[groupOf(url)] ??= { sitemap: 0, inspected: 0, indexed: 0 });
    g.sitemap++;
    if (state[url]) {
      g.inspected++;
      if (state[url].verdict === 'PASS') g.indexed++;
    }
  }
  const coverage = {};
  for (const r of Object.values(state)) coverage[r.coverageState ?? '(不明)'] = (coverage[r.coverageState ?? '(不明)'] ?? 0) + 1;
  const total = Object.values(groups).reduce(
    (t, g) => ({ sitemap: t.sitemap + g.sitemap, inspected: t.inspected + g.inspected, indexed: t.indexed + g.indexed }),
    { sitemap: 0, inspected: 0, indexed: 0 },
  );
  return { inspectedThisRun: done, failedThisRun: failed, total, groups, coverage };
}

const token = await accessToken();
// Search Console のデータは2〜3日遅れるので、3日前までを1期間とする
const cur = { startDate: ymd(daysAgo(30)), endDate: ymd(daysAgo(3)) };
const prev = { startDate: ymd(daysAgo(58)), endDate: ymd(daysAgo(31)) };

const out = {
  site: SITE,
  fetchedAt: new Date().toISOString(),
  period: cur,
  previousPeriod: prev,
  daily: await query(token, { ...cur, dimensions: ['date'], rowLimit: 100 }),
  queries: await query(token, { ...cur, dimensions: ['query'], rowLimit: 500 }),
  previousQueries: await query(token, { ...prev, dimensions: ['query'], rowLimit: 500 }),
  pages: await query(token, { ...cur, dimensions: ['page'], rowLimit: 500 }),
  queryPage: await query(token, { ...cur, dimensions: ['query', 'page'], rowLimit: 1000 }),
  devices: await query(token, { ...cur, dimensions: ['device'] }),
  sitemaps: (await get(token, `/sites/${encodeURIComponent(SITE)}/sitemaps`)).sitemap ?? [],
  index: INSPECT_LIMIT > 0 ? await inspectIndex(token) : null,
};

mkdirSync(OUT_DIR, { recursive: true });
const file = join(OUT_DIR, `${ymd(new Date())}.json`);
writeFileSync(file, JSON.stringify(out, null, 2));
const clicks = out.daily.reduce((s, r) => s + r.clicks, 0);
const impressions = out.daily.reduce((s, r) => s + r.impressions, 0);
console.log(`[gsc] ${file}  clicks=${clicks} impressions=${impressions} queries=${out.queries.length} pages=${out.pages.length}`);
if (out.index) {
  const { total, groups, inspectedThisRun, failedThisRun } = out.index;
  console.log(
    `[gsc] インデックス済み ${total.indexed} / 調査済み ${total.inspected} / サイトマップ ${total.sitemap}（今回 ${inspectedThisRun}件調査、失敗 ${failedThisRun}件）`,
  );
  for (const [g, v] of Object.entries(groups)) console.log(`[gsc]   ${g.padEnd(12)} ${v.indexed} / ${v.inspected} / ${v.sitemap}`);
}
