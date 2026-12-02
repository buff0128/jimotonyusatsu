// 検索エンジンに載せるページのルール（docs/LOG_2026-11-05.md「インデックスの対象」、2026-12-02 に AdSense 審査に向けて絞った）
//
// インデックスの対象にするのは、次のページだけ。サイトマップにも同じものだけを載せる（src/pages/sitemaps/*.xml.ts）。
//   - トップ・固定ページ・解説記事
//   - 都道府県のトップ（/ibaraki）
//   - 全国の業種ページ（/gyoshu/seiso。統計が出せて掲載中が少なくないもの）
//   - 掲載中が MIN_INDEXED_CITY_CASES 件以上の市区町村（/ibaraki/mito）
//   - AI で公告を読んだ案件の詳細ページ
// 次のページは中身の多くが API の一覧の並べ替えなので、常に noindex（ページは残し、リンクはたどってもらう）。
//   - 都道府県の一覧（/ibaraki/list）・都道府県×種別（/ibaraki/koji）
//   - 都道府県×業種（/ibaraki/gyoshu/seiso）
//   - 発注機関（/orgs/{id}）
// ステージングの全体 noindex（src/lib/site.ts の STAGING_NOINDEX）とは別のルールで、両方を満たしたページだけがインデックスされる。

/** 市区町村のページは、掲載中がこの件数以上のときだけインデックスする（「締切が近い仕事」「新しく貼り出された仕事」が埋まる件数） */
export const MIN_INDEXED_CITY_CASES = 20;

/** 案件ページを noindex にするか（AI で公告を読んでいない案件は noindex） */
export function caseNoindex({ hasAi }: { hasAi: boolean }): boolean {
  return !hasAi;
}

/** 市区町村のページを noindex にするか */
export function cityNoindex(listedCases: number | null | undefined): boolean {
  return (listedCases ?? 0) < MIN_INDEXED_CITY_CASES;
}
