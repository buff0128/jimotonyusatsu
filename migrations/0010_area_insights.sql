-- 都道府県・市区町村の統計（過去12か月。scripts/lib/stats.mjs）。地域ページの「入札の傾向」に使う
-- area_code は areas.code（都道府県は '08'、市区町村は '08201'）。data は JSON。年間の件数が少ない地域は行を作らない
CREATE TABLE area_insights (
  area_code TEXT PRIMARY KEY,
  data      TEXT NOT NULL
) WITHOUT ROWID;
