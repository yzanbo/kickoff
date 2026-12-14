// ⌘K の会議の録音の行（純粋な関数）: 置き場所ごとの「会議の録音を始める」の並びと、行の右の置き場所・キー
import type { MeetingRecordingPlace } from "@shared/meetingRecording/types";
import { placeLabel } from "@shared/meetingRecording/places";
import { samePlace } from "../statusModel";

/** 置き場所の候補になるプロジェクト（しまったものは渡さない） */
export interface PlaceProject {
  id: number;
  name: string;
}

/** 始める行 1 つ（key は行の見分け、detail は行の右の置き場所、keys は右端のキーの表示） */
export interface StartRow {
  key: string;
  place: MeetingRecordingPlace;
  detail: string;
  /** プロジェクトの名前（「ろくおん site」で絞れるように。共通のノートは null） */
  projectName: string | null;
  keys: string | null;
}

const keyOf = (place: MeetingRecordingPlace) => (place.kind === "common" ? "common" : `${place.kind}-${place.project_id}`);

/**
 * 始める行の並び: 前回の置き場所 → ツールバーのプロジェクトのノート → ほか（共通のノート・プロジェクトの並びの順に、ノート・AI に見せないノート）。
 * ほかの順は ⌘K が使い方の点数で並べ直す。キーは前回の置き場所の行の右にだけ出す（キーはそこに録り始めるため。AI に見せないノートにはキーで録らないので出さない）。
 * common は共通のノートが使えるときだけ true、hidden は AI に見せないノートの欄が使えるときだけ true
 */
export function startRows(input: {
  projects: readonly PlaceProject[];
  common: boolean;
  hidden: boolean;
  last: MeetingRecordingPlace | null;
  viewing: number | null;
  hotkey: string;
}): StartRow[] {
  const names = new Map(input.projects.map((p) => [p.id, p.name]));
  const all: MeetingRecordingPlace[] = [
    ...(input.common ? [{ kind: "common" as const }] : []),
    ...input.projects.flatMap((p): MeetingRecordingPlace[] => [{ kind: "notes", project_id: p.id }, ...(input.hidden ? [{ kind: "hidden" as const, project_id: p.id }] : [])]),
  ];
  const viewing: MeetingRecordingPlace | null = input.viewing !== null && names.has(input.viewing) ? { kind: "notes", project_id: input.viewing } : null;
  const rank = (p: MeetingRecordingPlace) => (samePlace(p, input.last) ? 0 : samePlace(p, viewing) ? 1 : 2);
  // sort は同じ順位なら元の順を保つ
  const ordered = [...all].sort((a, b) => rank(a) - rank(b));
  return ordered.map((place) => {
    const projectName = place.kind === "common" ? null : (names.get(place.project_id) ?? "");
    const keyed = samePlace(place, input.last) && place.kind !== "hidden";
    return { key: keyOf(place), place, detail: placeLabel(place, projectName ?? ""), projectName, keys: keyed ? input.hotkey : null };
  });
}
