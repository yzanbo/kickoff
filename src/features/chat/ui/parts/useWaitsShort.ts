import { openWaitsOf, waitsLabel } from "@shared/chat/chatWaits";
import type { Chat } from "@shared/chat/types";
import { rowNeededWidth, useOverflowCompact } from "@/foundation/ui/hooks/useOverflowCompact";

/**
 * 名前と TaskWaitChip を並べる見出しの行で、入らなければ完了待ちの文を隠す（行に返り値の ref とクラスを付ける）。
 * 名前は省く前の幅で数えるので、名前を省くより先に文が隠れる。余りを埋める .spacer は 0 と数える（数えると、いつも入らないことになる）。
 * 測り直すのは行の幅・名前・状態・待ちと、key（ほかに行の中身を変えるもの）が変わったときだけ
 */
export function useWaitsShort<T extends HTMLElement>(chat: Pick<Chat, "title" | "task"> | null, key = "") {
  const label = chat?.task ? waitsLabel(openWaitsOf(chat.task)) : "";
  const { ref, compact } = useOverflowCompact<T>([label, chat?.title, chat?.task?.state, key].join("|"), {
    // 完了待ちのない見出しでは、隠すものがないので測らない
    measure: (el) => (label ? rowNeededWidth(el, (kid) => (kid.classList.contains("spacer") ? 0 : undefined)) : 0),
  });
  return { ref, waitsClass: compact && label !== "" && "waits-short" };
}
