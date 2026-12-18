import { useEffect, useRef } from "react";
import type { StateCounts } from "@shared/chat/stateCounts";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { SCOPE_TABS, scopeTabLabel, tabCount, type ScopeTab } from "./scopeChatsModel";

/**
 * 見出しの組の下の一覧の、状態を 1 つ選ぶタブ（全部・作業中・回答待ち・未読・失敗。どれも出して数を添える）。
 * 0 件のタブは押せない。ただし選んでいるタブは 0 件になっても押せなくしない（ピントのあるタブを押せなくすると、ピントが外れて ↑↓ が効かなくなるため）。
 * 開いたとき、選んだタブにピントを置く（↓ で行へ。←→ で隣のタブ）
 */
export function StateTabs({ counts, tab, onChange }: { counts: StateCounts; tab: ScopeTab; onChange: (tab: ScopeTab) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // 開いたときだけ（タブを替えるたびには動かさない。チップを押してタブを替えたときは、ピントはチップのまま）
    ref.current?.querySelector<HTMLElement>("button.active")?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={ref} className="state-tabs">
      <Segmented
        size="sm"
        label="状態"
        value={tab}
        onChange={onChange}
        options={SCOPE_TABS.map((t) => {
          const count = tabCount(counts, t);
          return { value: t, label: `${scopeTabLabel(t)} ${count}`, disabled: count === 0 && t !== tab };
        })}
      />
    </div>
  );
}
