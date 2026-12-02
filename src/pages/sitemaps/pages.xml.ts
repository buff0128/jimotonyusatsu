// トップ・固定ページ・解説記事、都道府県のトップ、全国の業種ページ、掲載の多い市区町村（src/lib/indexing.ts のインデックス対象）
// 都道府県の一覧・都道府県×種別・都道府県×業種・発注機関・絞り込み・ページ送り（?page=）・検索・お気に入りは noindex なので載せない
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { listSitemapAreas, listSitemapNationalTags } from '../../lib/db';
import { findGyoshu } from '../../lib/gyoshu';
import { MIN_INDEXED_CITY_CASES } from '../../lib/indexing';
import { MIN_LISTED_CASES, MIN_YEARLY_CASES } from '../../lib/insights';
import { type SitemapEntry, urlsetResponse } from '../../lib/sitemap';

export const GET: APIRoute = async () => {
  const [areas, nationalTags, docs] = await Promise.all([
    listSitemapAreas(MIN_INDEXED_CITY_CASES),
    listSitemapNationalTags(MIN_YEARLY_CASES, MIN_LISTED_CASES),
    getCollection('pages'),
  ]);
  const paths: string[] = [
    '/',
    '/prefectures',
    '/gyoshu',
    '/guide',
    '/guide/labels',
    ...docs.map((d) => d.data.path).sort(),
    ...areas.prefs.map((pref) => `/${pref}`),
    ...areas.cities.map((r) => `/${r.pref_slug}/${r.slug}`),
    ...nationalTags.filter((tag) => findGyoshu(tag)).map((tag) => `/gyoshu/${tag}`),
  ];
  const entries: SitemapEntry[] = [...new Set(paths)].map((path) => ({ path }));
  return urlsetResponse(entries);
};
