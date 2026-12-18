import { useRef, useState } from "react";
import type { SummaryTarget } from "@shared/composer/draftSummaryFlow";

/** パネルを置く画面の点（右クリックした位置） */
export interface PanelPoint {
  x: number;
  y: number;
}

/**
 * ▾ のパネルの開閉と、要約する所（右クリックの「AI を選んで要約…」から開いたときは右クリックした時の範囲。▾ からは null = 押した時の範囲）。
 * パネルは要約のボタンの組を基準にし、▾ から開いたらその上、右クリックから開いたら右クリックした位置（at）に置く
 * （欄が狭くて ▾ を隠していても、右クリックから開ける）
 */
export function useSummaryPanel() {
  const anchor = useRef<HTMLSpanElement>(null);
  const [state, setState] = useState<{ target: SummaryTarget | null; at: PanelPoint | null } | null>(null);
  return {
    anchor,
    open: state !== null,
    target: state?.target ?? null,
    at: state?.at ?? null,
    toggle: (target: SummaryTarget | null) => setState((now) => (now ? null : { target, at: null })),
    show: (target: SummaryTarget | null, at: PanelPoint | null) => setState({ target, at }),
    close: () => setState(null),
  };
}

export type SummaryPanel = ReturnType<typeof useSummaryPanel>;
