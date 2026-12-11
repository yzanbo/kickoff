import "./TableFilterField.css";
import { Filter, Plus, X } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import { DB_FILTER_OP_LABELS, DB_FILTER_OPS, type DbFilter, type DbFilterOp, type DbRowFilter } from "@shared/database/types";
import { activeFilters, filterNeedsValue } from "@shared/database/dbFilter";
import { matchKeyOf, useCommandKeyProps } from "@/foundation/ui/commands";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { databaseKeys } from "@/features/database/ui/keys";

type Mode = "conditions" | "where";
const MODES: { value: Mode; label: string }[] = [
  { value: "conditions", label: "条件" },
  { value: "where", label: "WHERE を書く" },
];

const blank = (column: string): DbFilter => ({ column, op: "eq", value: "" });

/**
 * テーブルのデータの絞り込みの欄: 条件（列 ▾・演算子 ▾・値。「＋ 条件」で足し、すべてを満たす行）か、WHERE の文を書く。
 * 書いている間は下書きで、「絞る」か当てるキー（databaseKeys.applyFilter。既定 Enter）で当てる（applied はタブに覚えた、いま当てている絞り込み）
 */
export function TableFilterField({ columns, applied, onApply }: { columns: string[]; applied: DbRowFilter | undefined; onApply: (filter: DbRowFilter | null) => void }) {
  const [mode, setMode] = useState<Mode>(applied?.where ? "where" : "conditions");
  const [rows, setRows] = useState<DbFilter[]>(() => (applied?.filters.length ? applied.filters : [blank(columns[0] ?? "")]));
  const [where, setWhere] = useState(applied?.where ?? "");
  // ほかから絞り込みが変わったら（セルの「この値で絞る」・外部キーで移った）下書きを合わせる
  const appliedKey = JSON.stringify(applied ?? null);
  const syncDraft = useEffectEvent(() => {
    setMode(applied?.where ? "where" : "conditions");
    setRows(applied?.filters.length ? applied.filters : [blank(columns[0] ?? "")]);
    setWhere(applied?.where ?? "");
  });
  useEffect(() => {
    syncDraft();
  }, [appliedKey]);
  // 列が届いたら、まだ列を選んでいない行に最初の列を入れる
  useEffect(() => {
    if (columns.length > 0) setRows((rs) => rs.map((r) => (r.column ? r : { ...r, column: columns[0] })));
  }, [columns]);

  const apply = () => {
    if (mode === "where") return onApply(where.trim() ? { filters: [], where: where.trim() } : null);
    const filters = activeFilters(rows);
    onApply(filters.length > 0 ? { filters, where: null } : null);
  };
  const update = (i: number, patch: Partial<DbFilter>) => setRows((rs) => rs.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  const onKey = (e: React.KeyboardEvent) => {
    if (matchKeyOf(e, databaseKeys.applyFilter)) {
      e.preventDefault();
      apply();
    }
  };
  const active = Boolean(applied);
  // 「絞る」の説明と読み上げに添える、当てるキー（なければ添えない）
  const applyKeyProps = useCommandKeyProps(databaseKeys.applyFilter, { tip: "この絞り込みで取り直す" });

  return (
    <div className="db-filter-field bar">
      <Segmented className="db-filter-mode" label="絞り込みの書き方" value={mode} options={MODES} onChange={setMode} />
      {mode === "where" ? (
        <label className="db-filter-where">
          <span className="db-filter-where-head">WHERE</span>
          <input type="text" value={where} placeholder="例: price > 100 AND name LIKE '%a%'" spellCheck={false} onChange={(e) => setWhere(e.target.value)} onKeyDown={onKey} aria-label="WHERE の式" />
        </label>
      ) : (
        <div className="db-filter-rows">
          {rows.map((r, i) => (
            <div key={i} className="db-filter-row">
              <select value={r.column} onChange={(e) => update(i, { column: e.target.value })} aria-label="列">
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select value={r.op} onChange={(e) => update(i, { op: e.target.value as DbFilterOp })} aria-label="比べ方">
                {DB_FILTER_OPS.map((op) => (
                  <option key={op} value={op}>
                    {DB_FILTER_OP_LABELS[op]}
                  </option>
                ))}
              </select>
              {filterNeedsValue(r.op) && <input type="text" value={r.value} placeholder="値" spellCheck={false} onChange={(e) => update(i, { value: e.target.value })} onKeyDown={onKey} aria-label="値" />}
              {rows.length > 1 && <IconButton icon={X} iconSize={12} label="この条件を外す" onClick={() => setRows((rs) => rs.filter((_, n) => n !== i))} />}
            </div>
          ))}
          <button type="button" className="link-button small" onClick={() => setRows((rs) => [...rs, blank(columns[0] ?? "")])}>
            <Plus size={12} aria-hidden /> 条件
          </button>
        </div>
      )}
      <span className="db-filter-actions">
        <button type="button" className="btn btn-primary" data-size="sm" onClick={apply} {...applyKeyProps}>
          <Filter size={12} aria-hidden /> 絞る
        </button>
        {active && (
          <button type="button" className="btn" data-size="sm" onClick={() => onApply(null)}>
            絞り込みを外す
          </button>
        )}
      </span>
    </div>
  );
}
