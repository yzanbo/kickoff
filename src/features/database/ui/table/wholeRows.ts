// 書き出し・コピーに渡す行（長い値は頭だけ届いているので、全体を読めたときだけ渡す）。React に依らない
import type { DbColumnInfo, DbValue } from "@shared/database/types";
import { exportRows, hasLongValue, type DbExportFormat } from "./dbRowTools";

export interface RowsToExport {
  columns: DbColumnInfo[];
  rows: DbValue[][];
}

/** 頭だけの長い文字があれば、出ている行の数だけ読み直す。読めなければ失敗を伝えて null（途中までの値を書き出させない） */
export async function wholeRows(shown: RowsToExport, reread: (limit: number) => Promise<RowsToExport>, onError: (e: unknown) => void): Promise<RowsToExport | null> {
  if (!shown.rows.some(hasLongValue)) return shown;
  return reread(shown.rows.length).catch((e: unknown) => {
    onError(e);
    return null;
  });
}

/** 行を読み、読めたときだけ、選んだ形の文にして渡す（ファイルに書く・クリップボードへ写す） */
export async function exportWhole(read: () => Promise<RowsToExport | null>, format: DbExportFormat, write: (text: string) => void): Promise<void> {
  const got = await read();
  if (got) write(exportRows(got.columns, got.rows, format));
}
