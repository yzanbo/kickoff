// 会議の録音の置き場所の呼び名（コアがメニューバーに渡す名前と、⌘K の行の右で同じ）
import type { MeetingRecordingPlace } from "./types";

/** 共通のノートの置き場所の呼び名 */
export const COMMON_PLACE_LABEL = "共通のノート";

/** 置き場所の呼び名（「kickoff のノート」「kickoff の AI に見せないノート」「共通のノート」。projectName は共通のノートでは読まない） */
export function placeLabel(place: MeetingRecordingPlace, projectName: string): string {
  if (place.kind === "common") return COMMON_PLACE_LABEL;
  return place.kind === "hidden" ? `${projectName} の AI に見せないノート` : `${projectName} のノート`;
}
