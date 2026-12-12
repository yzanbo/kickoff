import { Search } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useState } from "react";
import { useDebouncedSearch } from "@/foundation/ui/hooks/useDebouncedSearch";
import { PaletteDialog, usePaletteDialog } from "@/foundation/ui/kit/floating/PaletteDialog";
import { PillGroup } from "@/foundation/ui/kit/PillGroup";
import { useRovingList } from "@/foundation/ui/kit/list/useRovingList";
import { cx } from "@/foundation/ui/lib/cx";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { navigate } from "@/foundation/ui/navigation/router";
import { storage } from "./storage";
import type { PaletteItem as Item } from "./paletteItem";
import { arrangePaletteItems, type PaletteGroup } from "./arrangeModel";
import { onPills, PALETTE_FAMILY_LABELS, pillRows, pillsToStore } from "./pillModel";
import { familyOf, paletteSources, useNamedSourceItems, type PaletteNamedSource, type PaletteSource, type PaletteTextSource } from "./sources";
import "./CommandPalette.css";

const isNamed = (s: PaletteSource): s is PaletteNamedSource => "useItems" in s;
const isText = (s: PaletteSource): s is PaletteTextSource => "search" in s;

/** ⌘K: 持ち主の機能が出した探す対象（paletteSources）を名前で（選べば中身の文でも）探して移動する */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const sources = paletteSources.items();
  const [query, setQuery] = useState("");
  const modal = usePaletteDialog();
  // 探す対象のピル（複数選べる。開き直しても覚えておく。1 つは必ず残す。あとから増えたピルは持ち主の初めの値で足す）
  const [stored, setStored] = useSetting(storage.settings.pills);
  const [legacy] = useSetting(storage.settings.targets);
  const pillSources = sources.map((s) => ({ id: s.id, label: s.label, family: familyOf(s), byDefault: s.byDefault }));
  const targets = onPills(pillSources, stored, legacy);
  const targetKey = targets.join(",");
  // 名前で探す対象の行（対象ごとの hook が NamedRows の中で読み、ここへ渡す）
  const [namedBy, setNamedBy] = useState<Record<string, readonly Item[]>>({});
  const report = (id: string, items: readonly Item[]) => setNamedBy((prev) => (prev[id] === items ? prev : { ...prev, [id]: items }));
  // 中身の文で探す対象（入力が止まってから、選んだ対象をまとめて探す。選んでいなければ探さない）
  const textSources = sources.filter(isText).filter((s) => targets.includes(s.id));
  const texts = useDebouncedSearch(textSources.length > 0 ? query : "", (q) => Promise.all(textSources.map((s) => s.search(q).catch(() => []))).then((r) => r.flat()), 200, targetKey);

  // 名前で探す対象ごとの行（対象の順。OFF のピルの対象は、何も打たないときも出さない）
  const groups: PaletteGroup[] = sources
    .filter(isNamed)
    .filter((s) => targets.includes(s.id))
    .map((s) => ({ id: s.id, items: namedBy[s.id] ?? [] }));
  const items = arrangePaletteItems(groups, texts.results, query);

  function go(item: Item | undefined) {
    if (!item) return;
    modal.close();
    if (item.run) item.run();
    else if (item.route) navigate(item.route);
  }
  const nav = useRovingList({ mode: "activeDescendant", keys: items, onPick: go });
  useEffect(() => nav.setIndex(0), [query, targetKey]);

  const placeholder = `${sources
    .filter((s) => targets.includes(s.id))
    .map((s) => s.label)
    .join("・")}を検索`;
  return (
    <PaletteDialog
      modal={modal}
      nav={nav}
      icon={<Search size={16} className="muted" />}
      input={{ value: query, onChange: setQuery, placeholder }}
      inputAfter={texts.loading && <span className="spinner" aria-label="検索中" />}
      onClose={onClose}
      bars={
        // 探す対象のピル（仲間ごとの行の頭に見出し。押すたびに付け外し。1 つは全部の行を通して残す。⌘⇧A のプロジェクトの絞り込みと同じピル）
        <div className="palette-filters bar">
          <div className="palette-pill-rows">
            {pillRows(pillSources).map((row) => (
              <Fragment key={row.family}>
                <span className="palette-pill-head muted">{PALETTE_FAMILY_LABELS[row.family]}</span>
                <PillGroup
                  className="palette-projects"
                  pillClassName="palette-project pill"
                  label={`探す対象（${PALETTE_FAMILY_LABELS[row.family]}）`}
                  mode="multi"
                  keepOne
                  selected={targets}
                  pills={row.sources.map((s) => {
                    const on = targets.includes(s.id);
                    return { key: s.id, label: s.label, title: on ? (targets.length > 1 ? `${s.label}を探す対象から外す` : "探す対象は 1 つ以上選びます") : `${s.label}も探す` };
                  })}
                  onChange={(next) => setStored(pillsToStore(pillSources, stored, next))}
                />
              </Fragment>
            ))}
          </div>
        </div>
      }
    >
      {sources.filter(isNamed).map((s) => (
        <NamedRows key={s.id} id={s.id} enabled={targets.includes(s.id)} query={query} onItems={report} />
      ))}
      {items.length === 0 && !texts.loading && <li className="palette-empty">見つかりません</li>}
      {items.map((item, i) => (
        <li key={item.key} role="option" {...nav.optionProps(i)}>
          <button className={cx("palette-item", i === nav.index && "active")} onMouseEnter={() => nav.setIndex(i)} onClick={() => go(item)}>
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
