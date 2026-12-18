import { useRef, useState } from "react";
import type { SummaryTarget } from "@shared/composer/draftSummaryFlow";

/**
 * ▾ のパネルの開閉と、要約する所（右クリックの「AI を選んで要約…」から開いたときは右クリックした時の範囲。▾ からは null = 押した時の範囲）。
 * パネルは要約のボタンの組に付ける（欄が狭くて ▾ を隠していても、右クリックから開ける）
 */
export function useSummaryPanel() {
  const anchor = useRef<HTMLSpanElement>(null);
  const [state, setState] = useState<{ target: SummaryTarget | null } | null>(null);
  return {
    anchor,
    open: state !== null,
    target: state?.target ?? null,
    toggle: (target: SummaryTarget | null) => setState((now) => (now ? null : { target })),
    show: (target: SummaryTarget | null) => setState({ target }),
    close: () => setState(null),
  };
}

export type SummaryPanel = ReturnType<typeof useSummaryPanel>;
