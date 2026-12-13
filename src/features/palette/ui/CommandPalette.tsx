import { Search } from "lucide-react";
import { Fragment, useLayoutEffect } from "react";
import { PaletteDialog } from "@/foundation/ui/kit/floating/PaletteDialog";
import { PillGroup } from "@/foundation/ui/kit/PillGroup";
import { RenderBoundary } from "@/foundation/ui/kit/RenderBoundary";
import type { PaletteItem as Item } from "./paletteItem";
import { PaletteFooter, PaletteRow, PaletteRowMenu } from "./PaletteRow";
import { PALETTE_FAMILY_LABELS, pillRows } from "./pillModel";
import { useNamedSourceItems, useViewSection, type PaletteSection } from "./sources";
import { isNamed, isView, usePaletteState } from "./usePaletteState";
import "./CommandPalette.css";

/**
 * ⌘K: 持ち主の機能が出した探す対象（paletteSources）を名前で（選べば中身の文でも）探して移動する。
 * 何も打たないときは最近開いたもの（いま見ているものを除く）とこのプロジェクトの画面、打ったときは合い方と使い方の点数の順の名前の行と、
 * その下に画面の中のもの（ファイル・コミットなど）の種類ごとの節（2 文字以上打ったとき。./viewSections.tsx）（状態と操作は ./usePaletteState.ts）。
 * 行は ./PaletteRow.tsx（右端のキー・「キーを付ける」・右クリック）、一覧の下は選んでいる行で使えるキーの案内
 */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const p = usePaletteState();
  const { items, nav } = p;
  return (
    <PaletteDialog
      modal={p.modal}
      nav={nav}
      icon={<Search size={16} className="muted" />}
      input={{ value: p.query, onChange: p.setQuery, placeholder: p.placeholder, onKeyDown: p.onInputKey }}
      inputAfter={(p.texts.loading || p.sectionsLoading) && <span className="spinner" aria-label="検索中" />}
      onClose={onClose}
      footer={<PaletteFooter item={items[nav.index]} />}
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
      {/* 持ち主の節が投げても（描き直しが止まらないときも）、その節だけを出さずに ⌘K は使えるままにする。打ち直したら試し直す */}
      {p.sources.filter(isView).map((s) => (
        <RenderBoundary key={s.id} resetKey={p.viewQuery} fallback={null}>
          <ViewRows id={s.id} enabled={p.targets.includes(s.id)} query={p.viewQuery} wanted={p.wantedOf(s.id)} onSection={p.reportSection} />
        </RenderBoundary>
      ))}
      {items.length === 0 && !p.texts.loading && !p.sectionsLoading && <li className="palette-empty">{p.typed ? "見つかりません" : "最近開いたものはまだありません（打って探せます）"}</li>}
      {items.map((item, i) => (
        <Fragment key={item.key}>
          {/* 見出し（何も打たないときは最近開いたもの・このプロジェクトの画面、打ったときは画面の中のものの節） */}
          {p.heads.has(i) && (
            <li className="palette-group" role="presentation">
              {p.heads.get(i)}
            </li>
          )}
          <PaletteRow
            item={item}
            active={i === nav.index}
            optionProps={nav.optionProps(i)}
            onHover={() => nav.setIndex(i)}
            onPick={() => p.go(item)}
            onMenu={(e) => p.openMenu(e, item, i)}
            onBindKey={() => p.bindKey(item)}
          />
        </Fragment>
      ))}
      {p.rowMenu && <PaletteRowMenu {...p.rowMenu} />}
    </PaletteDialog>
  );
}

/** 名前で探す対象 1 つの行を読み、読んだときの打った言葉と一緒に、描く前に ⌘K へ渡す（何も描かない。hook は対象ごとに 1 つ） */
function NamedRows({ id, enabled, query, onItems }: { id: string; enabled: boolean; query: string; onItems: (id: string, items: readonly Item[], forQuery: string) => void }) {
  const items = useNamedSourceItems(id, enabled, query);
  useLayoutEffect(() => onItems(id, items, query), [id, items, query, onItems]);
  return null;
}

/** 画面の中のもので探す対象 1 つの節を読み、読んだときの探す言葉と一緒に、描く前に ⌘K へ渡す（何も描かない。hook は対象ごとに 1 つ） */
function ViewRows({ id, enabled, query, wanted, onSection }: { id: string; enabled: boolean; query: string; wanted: number; onSection: (id: string, section: PaletteSection, forQuery: string) => void }) {
  const section = useViewSection(id, enabled, query, wanted);
  useLayoutEffect(() => onSection(id, section, query), [id, section, query, onSection]);
  return null;
}
