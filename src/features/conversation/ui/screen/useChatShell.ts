// チャットの画面の殻が持つもの（API・画面の要素・流れのスクロール・右の欄の API）を、チャットごとに 1 回だけ作る
import { useState, type MutableRefObject } from "react";
import type { ScreenPorts, SidePanelHandle } from "@/features/chat/ui";
import { useTimelineScrollHandle, type TimelineScroll } from "@/features/conversation/ui/timeline/timelineScroll";
import { createScreenActions, type ScreenActions } from "./screenActions";

export interface ChatShellHandles extends ScreenActions {
  /** 登録簿に載せる API（描き直しても同じ物） */
  ports: ScreenPorts;
  scroll: TimelineScroll;
  side: MutableRefObject<SidePanelHandle | null>;
}

/**
 * API は会話の欄を隠しても止まらない殻で 1 回だけ作る。API が読む描いた値（仮想スクロール・送り方）は会話の欄が描くたびに入れる
 * （隠れている間は、隠す前の値のまま。隠れた会話の欄の state を変える操作は、表に戻したときに描かれる）
 */
export function useChatShell({
  chatId,
  focus,
  canOpenSide,
  beforeReveal,
}: {
  chatId: number;
  focus?: number;
  canOpenSide: boolean;
  /** 会話へ移る前にすること（呼ぶときに読む） */
  beforeReveal: () => void;
}): ChatShellHandles {
  // 検索結果から開いたときは、初めから一番下へ付いていかない（移り先へ跳ぶ前に一番下へ寄せない）
  const scroll = useTimelineScrollHandle(!focus);
  // 画面の要素・右の欄の API の入れ物も、API と一緒に 1 回だけ作る（timelineScroll.ts の ref と同じ形）
  const [handles] = useState<ChatShellHandles>(() => {
    const root: MutableRefObject<HTMLDivElement | null> = { current: null };
    const side: MutableRefObject<SidePanelHandle | null> = { current: null };
    const actions = createScreenActions({ chatId, canOpenSide, scroll, side: () => side.current, beforeReveal: () => beforeReveal() });
    const ports: ScreenPorts = { root, timeline: actions.timeline, subagents: actions.subagents, activity: actions.activity };
    return { ...actions, ports, scroll, side };
  });
  return handles;
}
