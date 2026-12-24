import { useState } from "react";
import { errorMessage } from "@shared/foundation/errors";
import { runPlaceOf, tableConnectionOf } from "@shared/database/runPlace";
import type { DbConnection, DbQueryResult, DbRowFilter, DbSort, DbValue } from "@shared/database/types";
import { dbApi, dbAt } from "@/features/database/ui/api";
import { useQuery } from "@/foundation/ui/query";
import type { DbTableTab } from "@/features/database/ui/dbClientTabs";
import { useDbClient } from "@/features/database/ui/state/dbClientContext";
import { nextSort } from "@/features/database/ui/dbFormat";
import { replaceRow, rowKeyFilters } from "./dbRowTools";
import { wholeRows, type RowsToExport } from "./wholeRows";

const NO_FILTER: DbRowFilter = { filters: [], where: null };

/**
 * テーブルの行（絞り込み・並べ替え・続きを読む）。長い文字は頭だけ届くので、行の詳細・書き直しの前には選んだ行だけを（fillRow）、
 * 書き出しの前には出ている行をまとめて（readForExport）、全体のまま読み直す
 */
export function useTableRows(tab: DbTableTab, connection: DbConnection, worktree: string | null) {
  const client = useDbClient();
  const [sort, setSort] = useState<DbSort[]>([]);
  // 続き・長い値の読み直しの失敗と、続きを読んでいる間・書き出す行を読んでいる間
  const [moreError, setMoreError] = useState<string>();
  const [moreLoading, setMoreLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  // 裏のタブの結果が多すぎて捨てた（戻ったら取り直す。resultBudget.ts）
  const [evicted, setEvicted] = useState(false);
  const filter = tab.filter ?? NO_FILTER;
  const at = dbAt(client.projectId, connection.id, worktree);
  const page = (offset: number) => dbApi("POST /api/projects/:projectId/db-connections/:connectionId/rows", { ...at, body: { path: tab.path, table: tab.name, sort, offset, filter } });
  // 行がどの DB のものか（読み直しの答えが届くまでは、前の DB の行が出ている）
  const place = runPlaceOf(tableConnectionOf(connection, tab.path), worktree);
  // 読み直すのは、タブ・流す先（接続・つなぎ先・作業場所）・並べ替え・絞り込みの中身が変わったときと、頼まれたときだけ（古い応答は捨てる）
  const rows = useQuery<(DbQueryResult & { place: string }) | null>(["useTableRows", tab.key, place, worktree, JSON.stringify(sort), JSON.stringify(filter)], () => (setMoreError(undefined), page(0).then((got) => ({ ...got, place }))), { keepPrevious: true });
  // 最初の頁を読めなければ行を出さない
  const result = rows.error ? null : (rows.data ?? null);

  /** 1 行を全体のまま読み直し、いまの一覧にまだある行だけを差し替える（行を指すキーの列がなければ頭のまま） */
  const fillRow = async (row: DbValue[], keyColumns: string[] | null) => {
    if (!result) return;
    const { columns } = result;
    const filters = rowKeyFilters(columns, row, keyColumns);
    if (!filters) return;
    try {
      const full = await dbApi("POST /api/projects/:projectId/db-connections/:connectionId/full-row", { ...at, body: { path: tab.path, table: tab.name, filters } });
      if (full.columns.length === columns.length) rows.setData((prev) => prev && { ...prev, rows: replaceRow(prev.rows, row, full.row) });
    } catch (e) {
      setMoreError(`長い値の残りを読めませんでした: ${errorMessage(e)}`);
    }
  };

  /**
   * 書き出す列と行。頭だけの長い文字があれば、いまの並べ替え・絞り込みのまま、出ている行の数だけまとめて読み直す
   * （1 行ずつ探さないので、行を指すキーのない表・ビューでも全体が入る）。読めなければ null（途中までの値を書き出させない）
   */
  const readForExport = async (): Promise<RowsToExport | null> => {
    if (!result) return null;
    setMoreError(undefined);
    const reread = (limit: number) => {
      setExporting(true);
      return dbApi("POST /api/projects/:projectId/db-connections/:connectionId/full-rows", { ...at, body: { path: tab.path, table: tab.name, sort, filter, limit } });
    };
    const read = await wholeRows(result, reread, (e) => setMoreError(`長い値の全体を読めなかったので、書き出し・コピーをやめました: ${errorMessage(e)}`));
    setExporting(false);
    return read;
  };

  const more = async () => {
    if (!result) return;
    setMoreLoading(true);
    setMoreError(undefined);
    try {
      const got = await page(result.rows.length);
      rows.setData((prev) => (prev ? { ...prev, ...got, rows: [...prev.rows, ...got.rows] } : prev));
    } catch (e) {
      setMoreError(errorMessage(e));
    }
    setMoreLoading(false);
  };

  return {
    sort,
    filter,
    result,
    loading: rows.loading || moreLoading,
    error: rows.error ? errorMessage(rows.error) : moreError,
    sortBy: (column: string, add = false) => setSort((s) => nextSort(s, column, add)),
    more: () => void more(),
    reload: () => {
      setEvicted(false);
      void rows.reload();
    },
    evicted,
    /** 結果を捨てる（裏のタブの量が多すぎるとき） */
    evict: () => {
      rows.setData(null);
      setEvicted(true);
    },
    /** 書き出す行を読み直しているか */
    exporting,
    readForExport,
    fillRow,
  };
}
