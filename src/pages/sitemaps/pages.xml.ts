// ハブ（トップ・都道府県・市区町村・種別・業種）、統計のある業種ページ、解説記事、固定ページ
// 市区町村・業種は掲載中が MIN_LISTED_CASES 件以上のときだけ（ページ側の noindex と同じ条件）
// 絞り込み・ページ送り（?page=）・検索・お気に入りは noindex なので載せない
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { listSitemapAreas, listSitemapAreaTags } from '../../lib/db';
import { findGyoshu } from '../../lib/gyoshu';
import { MIN_LISTED_CASES, MIN_YEARLY_CASES } from '../../lib/insights';
import { type SitemapEntry, urlsetResponse } from '../../lib/sitemap';

export const GET: APIRoute = async () => {
  const [areas, areaTags, docs] = await Promise.all([
    listSitemapAreas(MIN_LISTED_CASES),
    listSitemapAreaTags(MIN_YEARLY_CASES, MIN_LISTED_CASES),
    getCollection('pages'),
  ]);
  const paths: string[] = [
    '/',
    '/prefectures',
    '/gyoshu',
    '/guide',
    '/guide/labels',
    ...docs.map((d) => d.data.path).sort(),
    ...areas.prefs.flatMap((pref) => [`/${pref}`, `/${pref}/list`]),
    ...areas.prefCategories.map((r) => `/${r.pref_slug}/${r.category}`),
    ...areas.cities.map((r) => `/${r.pref_slug}/${r.slug}`),
    ...areaTags
      .filter((r) => findGyoshu(r.tag))
      .map((r) => (r.pref_slug ? `/${r.pref_slug}/gyoshu/${r.tag}` : `/gyoshu/${r.tag}`)),
  ];
  const entries: SitemapEntry[] = [...new Set(paths)].map((path) => ({ path }));
  return urlsetResponse(entries);
};
