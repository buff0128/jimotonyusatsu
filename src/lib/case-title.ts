// 件名の表示用の整形。官公需情報ポータルサイトの件名には、リンク文字列のまま「(PDF:204KB)」「[PDFファイル／165KB]」
// のようなファイルの種類・サイズが付いてくることがあるので、表示（一覧・案件ページの見出し・<title>）では取り除く。
// D1 の値そのものは変えない（落札結果の照合や検索は元の件名のまま）

const OPEN = '\\(（\\[［【〔<＜';
const CLOSE = '\\)）\\]］】〕>＞';
/** 括弧の中が「（種類など）数字＋KB/MB」で終わるもの。例：(PDF 191 KB)、（PDFファイル／216KB）、（ファイル : 3.5MB）、(149KB) */
const FILE_SIZE_NOTE = new RegExp(
  `\\s*[${OPEN}][^${OPEN}${CLOSE}]{0,24}?[\\d０-９][\\d０-９.,，．]*\\s*(?:KB|MB|GB|kB|KiB|MiB|Kb|kb|mb|ＫＢ|ＭＢ|キロバイト|メガバイト|バイト|bytes?)\\s*[${CLOSE}]`,
  'g',
);

export function cleanCaseTitle(title: string): string {
  const cleaned = title.replace(FILE_SIZE_NOTE, '').trim();
  return cleaned || title;
}

/** 一覧・案件ページで使う件名（AI が補正した件名があればそれ） */
export function caseTitle(c: { project_name: string; ai_project_name?: string | null }): string {
  return cleanCaseTitle(c.ai_project_name ?? c.project_name);
}
