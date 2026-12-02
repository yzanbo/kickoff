// CSV・TSV のファイルを表にする（純粋な関数）。大きな文でも開くのを重くしないよう、表に出す行・列・セルの数に上限を置き、超えた分は元の文字で見てもらう
import { parseDelimited } from "@/foundation/ui/lib/delimited";

/** 表に出す行の上限（見出しの 1 行目を除く） */
export const CSV_TABLE_MAX_ROWS = 2_000;
/** 表に出す列の上限（区切りが多すぎる行で、見出しだけでも描けなくならないように） */
export const CSV_TABLE_MAX_COLUMNS = 200;
/** 表に出すセルの上限（行 × 列。列の多い表は、そのぶん出す行を減らす） */
export const CSV_TABLE_MAX_CELLS = 40_000;

export interface CsvTable {
  /** 1 行目（見出しとして上に留める）。中身がなければ null */
  header: string[] | null;
  /** 2 行目から（上限まで） */
  rows: string[][];
  /** 上限で切って、表に出していない行・列がある */
  rowsCut: boolean;
  columnsCut: boolean;
}

/** ファイルの区切り（.tsv はタブ、ほか（.csv）はカンマ。中身から推し量らない） */
export function csvDelimiterOf(path: string): "," | "\t" {
  return path.toLowerCase().endsWith(".tsv") ? "\t" : ",";
}

/** 文を表にする。どの行も同じ列の数にそろえる（短い行は空のセルで埋める） */
export function csvTableOf(text: string, delimiter: string): CsvTable {
  const parsed = parseDelimited(text, delimiter, CSV_TABLE_MAX_ROWS + 1);
  const [head, ...body] = parsed.rows;
  if (!head) return { header: null, rows: [], rowsCut: false, columnsCut: false };
  const width = body.reduce((w, row) => Math.max(w, row.length), head.length);
  const columns = Math.min(width, CSV_TABLE_MAX_COLUMNS);
  const rowLimit = Math.min(CSV_TABLE_MAX_ROWS, Math.floor(CSV_TABLE_MAX_CELLS / columns));
  const fit = (row: string[]) => Array.from({ length: columns }, (_, i) => row[i] ?? "");
  return {
    header: fit(head),
    rows: body.slice(0, rowLimit).map(fit),
    rowsCut: parsed.more || body.length > rowLimit,
    columnsCut: width > columns,
  };
}
