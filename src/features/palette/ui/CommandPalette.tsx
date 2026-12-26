import { Search } from "lucide-react";
import { Fragment, useLayoutEffect } from "react";
import { PaletteDialog } from "@/foundation/ui/kit/floating/PaletteDialog";
import { PillGroup } from "@/foundation/ui/kit/PillGroup";
import { RenderBoundary } from "@/foundation/ui/kit/RenderBoundary";
import { PaletteFooter, PaletteRow, PaletteRowMenu } from "./PaletteRow";
import { PALETTE_FAMILY_LABELS, pillRows } from "./pillModel";
import { useSourceRows, type FamilySource, type SourceRows } from "./sources";
import { usePaletteState } from "./usePaletteState";
import "./CommandPalette.css";

/**
 * ⌘K: 持ち主の機能が出した探す対象（paletteSources）を名前で（選べば中身の文でも）探して移動する。
 * 何も打たないときは最近開いたもの（いま見ているものを除く）とこのプロジェクトの画面、打ったときは合い方と使い方の点数の順の名前の行と、
 * その下に画面の中のもの（ファイル・コミットなど）の種類ごとの節（2 文字以上打ったとき。./viewSections.tsx）（状態と操作は ./usePaletteState.ts）。
 * 行は ./PaletteRow.tsx（右端のキー・「キーを付ける」・右クリック）、一覧の下は選んでいる行で使えるキーの案内
 */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const p = usePaletteState(onClose);
  const { sources, targets, query, viewQuery, report, wantedOf, items, heads, nav, onRow } = p;
  return (
    <PaletteDialog
      modal={p.modal}
      nav={nav}
      icon={<Search size={16} className="muted" />}
      input={{ value: query, onChange: p.setQuery, placeholder: p.placeholder, onKeyDown: p.onInputKey }}
      inputAfter={(p.textsLoading || p.sectionsLoading) && <span className="spinner" aria-label="検索中" />}
      footer={<PaletteFooter item={items[nav.index]} />}
      bars={
        // 探す対象のピル（仲間ごとの行の頭に見出し。押すたびに付け外し。1 つは全部の行を通して残す。⌘⇧A のプロジェクトの絞り込みと同じピル）
        <div className="palette-filters bar">
          <div className="palette-pill-rows">
            {pillRows(sources).map((row) => (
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
                  onChange={p.togglePills}
                />
              </Fragment>
            ))}
          </div>
        </div>
      }
    >
      {sources.map((s) => s.family === "name" && <SourceReport key={s.id} source={s} enabled={targets.includes(s.id)} query={query} wanted={0} onReport={report} />)}
      {/* 持ち主の節が投げても（描き直しが止まらないときも）、その節だけを出さずに ⌘K は使えるままにする。打ち直したら試し直す */}
      {sources.map(
        (s) =>
          s.family === "inView" && (
            <RenderBoundary key={s.id} resetKey={viewQuery} fallback={null}>
              <SourceReport source={s} enabled={targets.includes(s.id)} query={viewQuery} wanted={wantedOf(s.id)} onReport={report} />
            </RenderBoundary>
          ),
      )}
      {items.length === 0 && !p.textsLoading && !p.sectionsLoading && <li className="palette-empty">{p.typed ? "見つかりません" : "最近開いたものはまだありません（打って探せます）"}</li>}
      {items.map((item, i) => (
        <Fragment key={item.key}>
          {/* 見出し（何も打たないときは最近開いたもの・このプロジェクトの画面、打ったときは画面の中のものの節） */}
          {heads.has(i) && (
            <li className="palette-group" role="presentation">
              {heads.get(i)}
            </li>
          )}
          <PaletteRow item={item} index={i} active={i === nav.index} optionProps={nav.optionProps(i)} onRow={onRow} />
        </Fragment>
      ))}
      {p.rowMenu && <PaletteRowMenu {...p.rowMenu} />}
    </PaletteDialog>
  );
}

/**
 * 探す対象 1 つの名前の行か画面の中のものの節を読み、読んだときの言葉と一緒に、描く前に ⌘K へ渡す（何も描かない。hook は対象ごとに 1 つ。
 * wanted は節に出したい数で、名前の行では使わない）
 */
function SourceReport({
  source,
  enabled,
  query,
  wanted,
  onReport,
}: {
  source: Extract<FamilySource, { family: "name" | "inView" }>;
  enabled: boolean;
  query: string;
  wanted: number;
  onReport: (id: string, rows: SourceRows, forQuery: string) => void;
}) {
  const rows = useSourceRows(source, enabled, query, wanted);
  // 残す: 探す相手の数だけ hook を呼ぶために部品を並べているので、結果は親へ渡すしかない（外の物に触らない、ただ 1 つの例外）
  useLayoutEffect(() => onReport(source.id, rows, query), [source.id, rows, query, onReport]);
  return null;
}
