import "./DraftSummary.css";
import type { KeyboardEvent } from "react";
import { PROPOSAL_SELECTOR, useDraftSummary } from "./useDraftSummary";
import { useSummaryPanel, type PanelPoint } from "./useSummaryPanel";
import { SummaryButton } from "./SummaryButton";
import { SummaryMenuItems } from "./SummaryMenuItems";
import { SummaryProposal } from "./SummaryProposal";
import type { Picked } from "@/features/composer/ui/useComposerTextMenu";

/** 入力欄の要約を入力欄に置く部品と操作（Composer はこれを並べるだけ） */
export function useComposerSummary(input: Parameters<typeof useDraftSummary>[0]) {
  const s = useDraftSummary(input);
  const panel = useSummaryPanel();
  const entry = s.entry;
  return {
    /** 下の行の本体と ▾ の組 */
    button: <SummaryButton s={s} panel={panel} />,
    /** 入力欄の上の案の欄（案があるときだけ） */
    proposal: entry?.phase === "ready" ? <SummaryProposal s={s} entry={entry} /> : null,
    /** 右クリックの項目（右クリックした時の範囲に効く） */
    menuItems: (picked: Picked, point: PanelPoint | null) => <SummaryMenuItems s={s} panel={panel} picked={picked} point={point} text={input.text} />,
    error: s.error,
    /** 下の行の幅を測り直す鍵（待ち・押せるか） */
    barKey: `${s.waiting}|${s.blockReason !== null}`,
    forget: s.forget,
    /** 枠の中のキー。案の欄から来たキーは案の欄に任せ、枠のキー（中断・権限モードの切り替え）に回さない。扱ったら true */
    onKeyDown: (e: KeyboardEvent<HTMLElement>): boolean => (e.target as Element).closest(PROPOSAL_SELECTOR) !== null || s.onKeyDown(e),
  };
}
