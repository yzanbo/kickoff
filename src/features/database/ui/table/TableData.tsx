import "./TableData.css";
import { PanelRight } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { isFileDb } from "@shared/database/connectionShape";
import { previewRowsSql } from "@shared/database/dbFilter";
import { DB_DIALECTS } from "@shared/database/dialect";
import { errorMessage } from "@shared/foundation/errors";
import { DB_EDITS_MAX, DB_TABLE_PAGE_ROWS, type DbConnection, type DbFilter, type DbObjectPath, type DbRowFilter, type DbTableDetail, type DbValue } from "@shared/database/types";
import { dbApi, dbAt } from "@/features/database/ui/api";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { cx } from "@/foundation/ui/lib/cx";
import type { DbTableTab } from "@/features/database/ui/dbClientTabs";
import { CopyButton } from "@/foundation/ui/kit/CopyButton";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { CsvImportDialog } from "./CsvImportDialog";
import { DataGrid, type DataGridEdit } from "./DataGrid";
import { useDbClient } from "@/features/database/ui/state/dbClientContext";
import { durationLabel } from "@/features/database/ui/dbFormat";
import { columnKeysOf, hasLongValue, hasUnreadImage } from "./dbRowTools";
import { RowsExport } from "./RowsExport";
import { TableCellMenu } from "./TableCellMenu";
import { TableEditBar } from "./TableEditBar";
import { addInserts, displayRows, setCell, setInsertCell } from "./tableEdits";
import { TableFilterField } from "./TableFilterField";
import { TableRowDetail } from "./TableRowDetail";
import type { TableEditsState } from "./useTableEdits";
import type { useTableRows } from "./useTableRows";
import { useGridCell, type GridCell } from "./useGridCell";

/** つながった行へ移る先（外部キーの参照先・この行を指しているテーブル） */
export interface RowLink {
  schema: string | null;
  table: string;
  filters: DbFilter[];
}

/** つながった行の場所（PostgreSQL は参照先のスキーマ、MySQL は参照先の DB、SQLite は同じ場所） */
function linkPath(connection: DbConnection, path: DbObjectPath, schema: string | null): DbObjectPath {
  if (!schema) return path;
  if (DB_DIALECTS[connection.engine].hasSchemas) return { database: path.database, schema };
  return isFileDb(connection.engine) ? path : { database: schema, schema: null };
}

/**
 * テーブルのデータ: 絞り込みの欄・編集のボタンの行・表（右クリックで「この値で絞る / 除く」・参照先の行を開く・NULL にする・行を消す）・行の詳細・結果の情報の行
 * （流す SQL・行数・正確に数える・書き出し CSV / TSV / JSON）。セルの書き換え・足す行・消す行は edit（TableView が持つ）に、保存するまで持つ
 */
export function TableData({
  data,
  detail,
  connection,
  tab,
  worktree,
  edit,
  onFilter,
}: {
  data: ReturnType<typeof useTableRows>;
  detail: DbTableDetail | undefined;
  connection: DbConnection;
  tab: DbTableTab;
  worktree: string | null;
  edit: TableEditsState;
  onFilter: (filter: DbRowFilter | null) => void;
}) {
  const client = useDbClient();
  // 正確な行数（まだ数えていなければ exact が null）。どの絞り込みの数かを一緒に持ち、数えている間に絞り込みが変わったら、あとから届いた数は使わない
  const countKey = `${tab.key}\n${JSON.stringify(tab.filter ?? null)}`;
  const [counted, setCounted] = useState<{ of: string; exact: number | "counting" | null; error?: string }>({ of: countKey, exact: null });
  if (counted.of !== countKey) setCounted({ of: countKey, exact: null });
  const { exact, error: countError } = counted;
  const [showDetail, setShowDetail] = useState(false);
  const menu = useContextMenu<{ row: number; col: number }>();
  const [importing, setImporting] = useState(false);
  const [revealRequest, setRevealRequest] = useState<GridCell | null>(null);

  const columns = detail?.columns.map((c) => c.name) ?? data.result?.columns.map((c) => c.name) ?? [];
  // 見出しの 🔑 主キー・↗ 外部キー
  const keys = detail ? columnKeysOf(detail) : undefined;
  const result = data.result;
  const { edits, keyColumns, writable } = edit;
  const display = result ? displayRows(result.columns, result.rows, keyColumns, edits) : null;
  const cell = useGridCell(result?.columns, display?.rows.length ?? 0);
  const pickedRow = cell.picked?.row ?? null;
  // 残す: edit.change は描き直しごとに作り直すが、中で読むのはいちばん新しい変更なので、表は中身が変わったときだけ作り直す（決めたときにいまの change を呼ぶ）
  const changeRef = useLatest(edit.change);
  const gridEdit = useMemo((): DataGridEdit | undefined => {
    if (!display || !result) return undefined;
    return {
      canEdit: (row, col) => {
        const value = display.rows[row]?.[col];
        if (!writable || value === undefined || (value !== null && typeof value === "object")) return false;
        return display.insertIds[row] !== null || (display.keys[row] !== null && display.rowState(row) !== "deleted");
      },
      rowState: display.rowState,
      cellState: display.cellState,
      onCommit: (row, col, text) => {
        const name = result.columns[col].name;
        const insertId = display.insertIds[row];
        const key = display.keys[row];
        if (insertId !== null) changeRef.current((e) => setInsertCell(e, insertId, name, text));
        else if (key) changeRef.current((e) => setCell(e, key, name, text, result.rows[row][col]));
      },
    };
  }, [display, result, writable, changeRef]);
  /** 行を足し、足した初めの行の頭のセルを選んで見せる */
  const addRows = (rows: Parameters<typeof addInserts>[1]) => {
    edit.change((e) => addInserts(e, rows));
    if (!display) return;
    const first = { row: display.rows.length, col: 0 };
    cell.setPicked(first);
    setRevealRequest(first);
  };

  const count = async () => {
    setCounted({ of: countKey, exact: "counting" });
    const settle = (next: { exact: number | null; error?: string }) => setCounted((prev) => (prev.of === countKey ? { of: countKey, ...next } : prev));
    try {
      settle({ exact: (await dbApi("POST /api/projects/:projectId/db-connections/:connectionId/count", { ...dbAt(client.projectId, connection.id, worktree), body: { path: tab.path, name: tab.name, filter: data.filter } })).count });
    } catch (e) {
      settle({ exact: null, error: errorMessage(e) });
    }
  };
  /** 絞り込みに条件を足す（WHERE の文で絞っていたら、条件に切り替える） */
  const addFilter = (f: DbFilter) => onFilter({ filters: [...(tab.filter?.where ? [] : (tab.filter?.filters ?? [])), f], where: null });
  const openLink = (link: RowLink) => client.openTable(connection, linkPath(connection, tab.path, link.schema), link.table, "table", { filters: link.filters, where: null });
  const sql = previewRowsSql(tab.name, data.filter, data.sort, connection.engine, DB_TABLE_PAGE_ROWS);
  const shown = result?.rows.length ?? 0;
  const filtered = Boolean(tab.filter);
  const detailRow = showDetail && pickedRow !== null && display ? display.rows[pickedRow] : undefined;
  // 選んだ行に頭だけの長い文字があれば、行の詳細を開いているとき・書き換えられるときに残りを読む（書き直しは全体の値から）。
  // 画像のバイナリは、行の詳細を開いているときに中身を読んで縮小表示する
  const pickedRead = pickedRow !== null && result && pickedRow < result.rows.length ? result.rows[pickedRow] : undefined;
  const needFill = Boolean(pickedRead && ((hasLongValue(pickedRead) && (showDetail || writable)) || (hasUnreadImage(pickedRead) && showDetail)));
  const fillRow = useEffectEvent((row: DbValue[]) => void data.fillRow(row, keyColumns));
  // 行の番号でなく行そのものを見る（読んでいる間に表を取り直したら、新しい行の残りを読む）
  useEffect(() => {
    if (needFill && pickedRead) fillRow(pickedRead);
  }, [needFill, pickedRead]);

  return (
    <div className="db-table-data">
      <TableFilterField columns={columns} applied={tab.filter} onApply={onFilter} />
      {detail && <TableEditBar state={edit} connection={connection} onAddRow={() => display && addRows([{}])} onImportCsv={() => setImporting(true)} />}
      <div className="db-table-body">
        {result && display && (
          <DataGrid
            columns={result.columns}
            rows={display.rows}
            sort={data.sort}
            onSort={data.sortBy}
            cell={cell}
            onCellMenu={(e, row, col) => menu.open(e, { row, col })}
            edit={gridEdit}
            revealRequest={revealRequest}
            keys={keys}
          />
        )}
        {result && showDetail && (
          detailRow ? (
            <TableRowDetail columns={result.columns} row={detailRow} index={pickedRow!} detail={detail} onLink={openLink} onClose={() => setShowDetail(false)} />
          ) : (
            <aside className="db-row-detail db-row-detail-empty small muted">セルを押すと、その行の詳細を出します。</aside>
          )
        )}
      </div>
      <ErrorText message={data.error ?? countError} className="db-table-error" />
      <div className="db-table-foot small">
        <span>
          {shown.toLocaleString()} 行を表示{filtered && "（絞り込み中）"}
        </span>
        {result?.truncated && (
          <button type="button" className="btn" data-size="sm" disabled={data.loading} onClick={data.more}>
            {data.loading ? "読み込み中…" : "さらに 100 行読む"}
          </button>
        )}
        <span className="db-table-count muted">
          {typeof exact === "number"
            ? `${filtered ? "当てはまる行" : "全体"} ${exact.toLocaleString()} 行`
            : !filtered && detail?.estimated_rows != null
              ? `全体 約 ${detail.estimated_rows.toLocaleString()} 行（推定）`
              : filtered
                ? "当てはまる行は数えていません"
                : "全体の行数は数えていません"}
        </span>
        {typeof exact !== "number" && (
          <button type="button" className="link-button small" disabled={exact === "counting"} onClick={() => void count()}>
            {exact === "counting" ? "数えています…" : "正確に数える"}
          </button>
        )}
        {result && <span className="muted">{durationLabel(result.duration_ms)}</span>}
        <code className="db-table-sql" title={sql}>
          {sql}
        </code>
        <CopyButton label="流す SQL をコピー" iconSize={12} text={sql} />
        <button type="button" className={cx("btn", showDetail && "active")} data-size="sm" aria-pressed={showDetail} onClick={() => setShowDetail((v) => !v)} data-tip="選んだセルの行を右に縦に並べる">
          <PanelRight size={12} aria-hidden /> 行の詳細
        </button>
        <RowsExport fileName={tab.name} count={shown} disabled={data.loading || data.exporting} read={data.readForExport} />
      </div>
      {menu.menu && result && display && (
        <TableCellMenu
          at={menu.menu.at}
          row={menu.menu.value.row}
          col={menu.menu.value.col}
          result={result}
          display={display}
          detail={detail}
          edit={edit}
          onClose={menu.close}
          onFilter={addFilter}
          onLink={openLink}
        />
      )}
      {importing && (
        <CsvImportDialog
          table={tab.name}
          columns={columns}
          room={DB_EDITS_MAX - edit.counts.total}
          onImport={addRows}
          onClose={() => setImporting(false)}
        />
      )}
    </div>
  );
}
