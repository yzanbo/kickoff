import "./TableView.css";
import { Columns3, FileCode, Info, Link2, Table2 } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import { DB_OBJECT_KIND_LABELS, type DbConnection, type DbForeignKey, type DbRowFilter, type DbTableDetail } from "@shared/database/types";
import { runPlaceOf, tableConnectionOf } from "@shared/database/runPlace";
import { dbApi, dbAt } from "@/features/database/ui/api";
import { errorText, useQuery } from "@/foundation/ui/query";
import { cx } from "@/foundation/ui/lib/cx";
import { matchKeyOf } from "@/foundation/ui/commands";
import { documentKeys } from "@/foundation/ui/kit/keys";
import { formatBytes } from "@shared/foundation/text/bytes";
import type { DbTableTab } from "@/features/database/ui/dbClientTabs";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { RefreshButton } from "@/foundation/ui/kit/IconButton";
import { Segmented, type SegmentOption } from "@/foundation/ui/kit/Segmented";
import { AskAiButton, OpenAsSqlButton } from "@/features/database/ui/ai/DbAiButtons";
import { useDbClient } from "@/features/database/ui/state/dbClientContext";
import { objectPathLabel } from "@/features/database/ui/dbFormat";
import { DbWriteNotice } from "@/features/database/ui/write/DbWriteNotice";
import { DbDdlBlock, DbInfoTable, DbViewHead } from "./DbDetailParts";
import { TableData } from "./TableData";
import { useTableRows } from "./useTableRows";
import { estimateRowsBytes, useResultBudget } from "@/features/database/ui/state/resultBudget";
import { useTableEdits } from "./useTableEdits";

type View = "data" | "structure" | "relations" | "ddl" | "info";
const VIEWS: SegmentOption<View>[] = [
  { value: "data", label: "データ", icon: Table2 },
  { value: "structure", label: "構造", icon: Columns3 },
  { value: "relations", label: "リレーション", icon: Link2 },
  { value: "ddl", label: "DDL", icon: FileCode },
  { value: "info", label: "情報", icon: Info },
];
/** 狭い所ではアイコンだけ（名前は乗せたときの説明と読み上げ） */
const ICON_VIEWS = VIEWS.map((v) => ({ ...v, iconOnly: true }));

/** テーブル・ビューのタブ（データ / 構造 / リレーション / DDL / 情報）。保存していない変更は表示を切り替えても残るようここで持ち、文書の保存のキー（documentKeys.save。⌘S）で保存する */
export function TableView({
  tab,
  connection,
  active,
  onFilter,
}: {
  tab: DbTableTab;
  connection: DbConnection;
  /** いま見ているタブか（裏のタブの結果は多すぎれば捨て、戻ったら取り直す） */
  active: boolean;
  onFilter: (filter: DbRowFilter | null) => void;
}) {
  const client = useDbClient();
  const worktree = client.worktreeOf(connection.id);
  const [view, setView] = useState<View>("data");
  const place = runPlaceOf(tableConnectionOf(connection, tab.path), worktree);
  const detail = useQuery(["TableView.detail", place, tab.key, worktree], () => dbApi("POST /api/projects/:projectId/db-connections/:connectionId/table", { ...dbAt(client.projectId, connection.id, worktree), body: { path: tab.path, name: tab.name } }).then((got) => ({ ...got, place })), { keepPrevious: true });
  const data = useTableRows(tab, connection, worktree);
  const edit = useTableEdits(tab, connection, detail.data, data.result?.place, worktree, data.reload);
  // 保存していない変更があるタブの結果は捨てない（変更は読んだ行に重ねて見せるため）
  const bytes = data.result && edit.counts.total === 0 ? estimateRowsBytes(data.result.rows) : 0;
  useResultBudget(`${client.surfaceKey}:${tab.key}`, bytes, active, data.evict);
  const reloadRows = useEffectEvent(() => data.reload());
  // 残す: 裏にいる間に捨てた表を、DB から読み直す
  useEffect(() => {
    if (active && data.evicted) reloadRows();
  }, [active, data.evicted]);
  const label = objectPathLabel(tab.path, tab.name);

  return (
    <div
      className={cx("db-table-view", edit.write.on && "writing")}
      onKeyDown={(e) => {
        if (!matchKeyOf(e, documentKeys.save)) return;
        e.preventDefault();
        void edit.save();
      }}
    >
      {edit.write.on && <DbWriteNotice connection={connection} what="保存する" blocked={edit.saving ? "保存し終わってから戻せます" : null} onRevert={edit.write.revert} />}
      <DbViewHead label={label} kind={tab.object}>
        <Segmented className="db-view-switch" label="表示" value={view} options={client.narrow ? ICON_VIEWS : VIEWS} onChange={setView} />
        <span className="db-view-actions">
          <AskAiButton connection={connection} path={tab.path} tables={[tab.name]} />
          <OpenAsSqlButton connection={connection} tab={tab} filter={data.filter} sort={data.sort} />
        </span>
        <RefreshButton
          label="取り直す"
          busy={detail.loading || data.loading}
          onClick={() => {
            detail.reload();
            data.reload();
          }}
        />
      </DbViewHead>
      <ErrorText message={errorText(detail.error)} />
      {view === "data" && <TableData data={data} detail={detail.data} connection={connection} tab={tab} worktree={worktree} edit={edit} onFilter={onFilter} />}
      {view === "structure" && detail.data && <TableStructure detail={detail.data} />}
      {view === "relations" && detail.data && <TableRelations detail={detail.data} />}
      {view === "ddl" && detail.data && <DbDdlBlock className="db-ddl" ddl={detail.data.ddl} missing="この DB からは作る文を読めませんでした" />}
      {view === "info" && detail.data && <TableInfo detail={detail.data} label={label} />}
    </div>
  );
}

function TableStructure({ detail }: { detail: DbTableDetail }) {
  return (
    <div className="db-detail">
      <h3 className="db-detail-head">列（{detail.columns.length}）</h3>
      <table className="db-detail-table">
        <thead>
          <tr>
            <th>名前</th>
            <th>型</th>
            <th>NULL</th>
            <th>既定値</th>
            <th>説明</th>
          </tr>
        </thead>
        <tbody>
          {detail.columns.map((c) => (
            <tr key={c.name}>
              <td>
                {c.name}
                {c.primary_key && <span className="db-pk"> 主キー</span>}
              </td>
              <td className="db-mono">{c.type}</td>
              <td>{c.nullable ? "可" : "不可"}</td>
              <td className="db-mono">{c.default ?? ""}</td>
              <td>{c.comment ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3 className="db-detail-head">インデックス（{detail.indexes.length}）</h3>
      {detail.indexes.length === 0 ? (
        <p className="muted small">ありません</p>
      ) : (
        <table className="db-detail-table">
          <tbody>
            {detail.indexes.map((i) => (
              <tr key={i.name}>
                <td>{i.name}</td>
                <td className="db-mono">{i.columns.join(", ")}</td>
                <td>{i.primary ? "主キー" : i.unique ? "一意" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3 className="db-detail-head">トリガー（{detail.triggers.length}）</h3>
      {detail.triggers.length === 0 ? (
        <p className="muted small">ありません</p>
      ) : (
        <table className="db-detail-table">
          <tbody>
            {detail.triggers.map((t) => (
              <tr key={t.name}>
                <td>{t.name}</td>
                <td>{[t.timing, t.event].filter(Boolean).join(" ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const fkText = (fk: DbForeignKey) => `${fk.columns.join(", ")} → ${fk.ref_schema ? `${fk.ref_schema}.` : ""}${fk.ref_table}(${fk.ref_columns.join(", ")})`;

function TableRelations({ detail }: { detail: DbTableDetail }) {
  return (
    <div className="db-detail">
      <h3 className="db-detail-head">このテーブルから指す（外部キー {detail.foreign_keys.length}）</h3>
      {detail.foreign_keys.length === 0 ? (
        <p className="muted small">ありません</p>
      ) : (
        <ul className="db-relations">
          {detail.foreign_keys.map((fk, i) => (
            <li key={i} className="db-mono">
              {fkText(fk)}
              {fk.on_delete && fk.on_delete !== "NO ACTION" && <span className="muted"> · 削除時 {fk.on_delete}</span>}
            </li>
          ))}
        </ul>
      )}
      <h3 className="db-detail-head">このテーブルを指す（{detail.referenced_by.length}）</h3>
      {detail.referenced_by.length === 0 ? (
        <p className="muted small">ありません</p>
      ) : (
        <ul className="db-relations">
          {detail.referenced_by.map((fk, i) => (
            <li key={i} className="db-mono">
              {fk.schema ? `${fk.schema}.` : ""}
              {fk.table}({fk.columns.join(", ")}) → ({fk.ref_columns.join(", ")})
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TableInfo({ detail, label }: { detail: DbTableDetail; label: string }) {
  const rows: [string, string][] = [
    ["名前", label],
    ["種類", DB_OBJECT_KIND_LABELS[detail.kind]],
    ["列の数", String(detail.columns.length)],
    ["行の数（推定）", detail.estimated_rows != null ? detail.estimated_rows.toLocaleString() : "分かりません"],
    ["大きさ", detail.size_bytes != null ? formatBytes(detail.size_bytes) : "分かりません"],
    ["説明", detail.comment ?? ""],
  ];
  return (
    <div className="db-detail">
      <DbInfoTable rows={rows} />
    </div>
  );
}
