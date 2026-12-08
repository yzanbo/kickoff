import "./HeadCounts.css";
import { COLUMN_LOOKS } from "@shared/chat/stateLooks";
import { cx } from "@/foundation/ui/lib/cx";
import { COUNTED_COLUMNS, type CountedColumn, type StateCounts } from "@shared/chat/stateCounts";

/** 数を押したときの動き: 絞り込む（プロジェクトの見出し）/ まとまりを開く（閉じたまとまりの見出し） */
type Press = { filter: CountedColumn | null; onFilter: (state: CountedColumn | null) => void } | { onOpen: () => void };

/**
 * 状態ごとのチャット数（作業中・回答待ち・未読・失敗。色はカンバンの列と同じ。0 のものは出さない）。
 * プロジェクトの見出し: 1 つのプロジェクトで何本も動かすので、閉じていても「いくつ動いていて、いくつ自分を待っているか」が分かるようにする。
 * 押すと、そのプロジェクトのチャットをその状態だけに絞る（もう一度押すと戻す。絞っている状態は 0 件でも出しておく）。
 * 閉じたまとまりの見出し（sidebarHeads の closedCounts）: 中に確かめるものがあるかを見せ、押すとそのまとまりを開く
 */
export function HeadCounts({ counts, className, ...press }: { counts: StateCounts; className?: string } & Press) {
  const filtering = "filter" in press;
  const filter = filtering ? press.filter : null;
  const shown = COUNTED_COLUMNS.filter((c) => counts[c] > 0 || c === filter);
  if (shown.length === 0) return null;
  return (
    <span className={cx("head-counts", className)}>
      {shown.map((c) => {
        const on = c === filter;
        const label = `${COLUMN_LOOKS[c].label} ${counts[c]} 件`;
        return (
          <button
            key={c}
            type="button"
            className={cx("head-count tag", `head-count-${c}`, on && "active")}
            data-state={COLUMN_LOOKS[c].tone}
            title={
              !filtering ? `${label}（押すと開く）` : on ? `${label}（押すと、すべてのチャットに戻す）` : `${label}（押すと、${COLUMN_LOOKS[c].label}のチャットだけを出す）`
            }
            aria-label={filtering ? label : `${label}。開く`}
            aria-pressed={filtering ? on : undefined}
            onClick={() => ("filter" in press ? press.onFilter(on ? null : c) : press.onOpen())}
          >
            <span className="head-count-dot" aria-hidden />
            {counts[c]}
          </button>
        );
      })}
    </span>
  );
}
