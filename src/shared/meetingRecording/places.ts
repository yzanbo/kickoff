// 会議の録音の置き場所の呼び名（コアがメニューバーに渡す名前と、⌘K の行の右で同じ）と、メニューバーの入れ子のメニューの並び
import { isActiveUserProject } from "@shared/projects/kinds";
import type { ProjectGroupLayout } from "@shared/projects/groups";
import { sidebarOrder } from "@shared/projects/order";
import type { Project } from "@shared/projects/types";
import type { MeetingRecordingMenuPlace, MeetingRecordingPlace } from "./types";

/** 共通のノートの置き場所の呼び名 */
const COMMON_PLACE_LABEL = "共通のノート";

/** 置き場所の呼び名（「kickoff のノート」「kickoff の AI に見せないノート」「共通のノート」。projectName は共通のノートでは読まない） */
export function placeLabel(place: MeetingRecordingPlace, projectName: string): string {
  if (place.kind === "common") return COMMON_PLACE_LABEL;
  return place.kind === "hidden" ? `${projectName} の AI に見せないノート` : `${projectName} のノート`;
}

/** 置き場所を見分ける文（メニューバーの行の ID。プロジェクトの名前が変わっても同じ） */
export const placeKey = (place: MeetingRecordingPlace): string => (place.kind === "common" ? "common" : `${place.kind}:${place.project_id}`);

/**
 * メニューバーの「会議の録音を始める」に並べる置き場所: 共通のノート（使えるときだけ）とアーカイブしていないプロジェクトのノートをサイドバーの順に並べ、
 * 前回の置き場所がその中にあれば先頭へ出す（前回がなければ共通のノートが先頭）。AI に見せない欄は出さない（そこはノートの欄から始める）
 */
export function menuPlaces(input: { projects: readonly Project[]; groups: ProjectGroupLayout; common: boolean; last: MeetingRecordingPlace | null }): MeetingRecordingMenuPlace[] {
  const places: MeetingRecordingPlace[] = [
    ...(input.common ? [{ kind: "common" } as const] : []),
    ...sidebarOrder(input.projects.filter(isActiveUserProject), input.groups).map((p) => ({ kind: "notes", project_id: p.id }) as const),
  ];
  const names = new Map(input.projects.map((p) => [p.id, p.name]));
  const entries = places.map((place) => ({ key: placeKey(place), label: placeLabel(place, place.kind === "common" ? "" : (names.get(place.project_id) ?? "")), place }));
  const last = input.last ? placeKey(input.last) : null;
  const first = entries.findIndex((e) => e.key === last);
  return first > 0 ? [entries[first]!, ...entries.slice(0, first), ...entries.slice(first + 1)] : entries;
}
