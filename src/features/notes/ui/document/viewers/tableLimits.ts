// 欄の中に出す表（CSV・TSV と Excel）の大きさの上限と、超えたときの案内（純粋な関数）。大きな表でも開くのを重くしないよう、超えた分は元の文字・Excel で見てもらう

/** 表に出す行の上限（CSV は見出しの 1 行目を除く） */
export const TABLE_MAX_ROWS = 2_000;
/** 表に出す列の上限（区切りの多すぎる行・広すぎるシートで、見出しだけでも描けなくならないように） */
export const TABLE_MAX_COLUMNS = 200;
/** 表に出すセルの上限（行 × 列。列の多い表は、そのぶん出す行を減らす） */
export const TABLE_MAX_CELLS = 40_000;

/** 列の数に合わせた、出す行の上限 */
export const tableRowLimit = (columns: number): number => Math.min(TABLE_MAX_ROWS, Math.floor(TABLE_MAX_CELLS / Math.max(columns, 1)));

/** 上限で切ったときの案内（どこまで出したか。rows は出した行の数、rest は続きの見方） */
export function tableCutNote(rows: number, cut: { rowsCut: boolean; columnsCut: boolean }, rest: string): string {
  const parts = [cut.rowsCut && `最初の ${rows.toLocaleString()} 行`, cut.columnsCut && `最初の ${TABLE_MAX_COLUMNS} 列`].filter(Boolean);
  return `表には${parts.join("と")}だけを出しています。${rest}`;
}
