import { Search } from "lucide-react";
import { Fragment, useLayoutEffect } from "react";
import { PaletteDialog } from "@/foundation/ui/kit/floating/PaletteDialog";
import { PillGroup } from "@/foundation/ui/kit/PillGroup";
import { cx } from "@/foundation/ui/lib/cx";
import type { PaletteItem as Item } from "./paletteItem";
import { PALETTE_FAMILY_LABELS, pillRows } from "./pillModel";
import { useNamedSourceItems } from "./sources";
import { isNamed, usePaletteState } from "./usePaletteState";
import "./CommandPalette.css";

/**
 * ⌘K: 持ち主の機能が出した探す対象（paletteSources）を名前で（選べば中身の文でも）探して移動する。
 * 何も打たないときは最近開いたもの（いま見ているものを除く）、打ったときは合い方と使い方の点数の順（状態と操作は ./usePaletteState.ts）
 */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const p = usePaletteState();
  const { items, nav } = p;
  return (
    <PaletteDialog
      modal={p.modal}
      nav={nav}
      icon={<Search size={16} className="muted" />}
      input={{ value: p.query, onChange: p.setQuery, placeholder: p.placeholder }}
      inputAfter={p.texts.loading && <span className="spinner" aria-label="検索中" />}
      onClose={onClose}
      bars={
        // 探す対象のピル（仲間ごとの行の頭に見出し。押すたびに付け外し。1 つは全部の行を通して残す。⌘⇧A のプロジェクトの絞り込みと同じピル）
        <div className="palette-filters bar">
          <div className="palette-pill-rows">
            {pillRows(p.pillSources).map((row) => (
              <Fragment key={row.family}>
                <span className="palette-pill-head muted">{PALETTE_FAMILY_LABELS[row.family]}</span>
                <PillGroup
                  className="palette-projects"
                  pillClassName="palette-project pill"
                  label={`探す対象（${PALETTE_FAMILY_LABELS[row.family]}）`}
                  mode="multi"
                  keepOne
                  selected={p.targets}
                  pills={row.sources.map((s) => {
                    const on = p.targets.includes(s.id);
                    return { key: s.id, label: s.label, title: on ? (p.targets.length > 1 ? `${s.label}を探す対象から外す` : "探す対象は 1 つ以上選びます") : `${s.label}も探す` };
                  })}
                  onChange={p.togglePills}
                />
              </Fragment>
            ))}
          </div>
        </div>
      }
    >
      {p.sources.filter(isNamed).map((s) => (
        <NamedRows key={s.id} id={s.id} enabled={p.targets.includes(s.id)} query={p.query} onItems={p.report} />
      ))}
      {items.length === 0 && !p.texts.loading && <li className="palette-empty">{p.typed ? "見つかりません" : "最近開いたものはまだありません（打って探せます）"}</li>}
      {!p.typed && items.length > 0 && (
        <li className="palette-group" role="presentation">
          最近開いたもの
        </li>
      )}
      {items.map((item, i) => (
        <li key={item.key} role="option" {...nav.optionProps(i)}>
          <button className={cx("palette-item", i === nav.index && "active")} onMouseEnter={() => nav.setIndex(i)} onClick={() => p.go(item)}>
            {item.icon}
            <span className="palette-label">{item.label}</span>
            {item.chips}
            <span className="palette-hint">
              {item.hintMark}
              <span className="palette-hint-text">{item.hint}</span>
            </span>
          </button>
        </li>
      ))}
    </PaletteDialog>
  );
}

/** 名前で探す対象 1 つの行を読み、描く前に ⌘K へ渡す（何も描かない。hook は対象ごとに 1 つ） */
function NamedRows({ id, enabled, query, onItems }: { id: string; enabled: boolean; query: string; onItems: (id: string, items: readonly Item[]) => void }) {
  const items = useNamedSourceItems(id, enabled, query);
  useLayoutEffect(() => onItems(id, items), [id, items, onItems]);
  return null;
}
