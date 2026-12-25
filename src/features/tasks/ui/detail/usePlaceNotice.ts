import type { Chat } from "@shared/chat/types";
import type { StartPlace } from "@shared/tasks/startDraft";
import type { BusyPlaces } from "@/features/chat/ui";
import { useMoveCheck } from "@/features/workplaceMove/ui";
import { movesChat, NO_PLACE_NOTICE, placeNoticeOf, type PlaceNotice } from "./placeNoticeModel";

/**
 * ［作業場所］の枠の知らせ（shown = 枠を出しているか。出していなければ空）。
 * 元の場所の変更と動いているものは、ポップオーバーを開いていて、いまあるチャットで移す先を選んだときだけ読む
 */
export function usePlaceNotice({ open, shown, place, path, chat, busy }: { open: boolean; shown: boolean; place: StartPlace; path: string | null | undefined; chat: Chat | null; busy: BusyPlaces }): PlaceNotice {
  const check = useMoveCheck(open && shown && chat !== null && movesChat(place, chat) ? chat.id : null);
  return shown ? placeNoticeOf({ place, path, chat, busy, check }) : NO_PLACE_NOTICE;
}
