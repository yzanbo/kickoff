// 録音の置き場所（プロジェクトのノート・AI に見せないノート・共通のノート）を、ノートの欄とプロジェクトに引き当てる。録音のノートの名前もここで決める
import type { MeetingRecordingPlace } from "@shared/meetingRecording/types";
import type { NoteArea } from "@shared/notes/areas";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { baseName } from "@shared/foundation/path";
import { placeLabel } from "@shared/meetingRecording/places";
import { RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/transcript";
import { RECORDING_FOLDER_LABEL } from "@shared/meetingRecording/pathNames";
import { NOTE_AREAS } from "@shared/notes/areas";
import type { FixedFolder } from "@/features/notes/core/index";
import { errorMessage } from "@shared/foundation/errors";
import { Conflict, NotFound } from "@/foundation/core/errors";

/** 動かさせないフォルダ（どの置き場でも、新しい録音をこの名前のフォルダに入れる） */
export const RECORDING_FIXED_FOLDER: FixedFolder = {
  path: RECORDING_NOTE_FOLDER,
  label: RECORDING_FOLDER_LABEL,
  areas: NOTE_AREAS,
  reason: `「${RECORDING_FOLDER_LABEL}」は Kickoff が会議の録音を入れるフォルダなので、名前の変更・移動・削除はできません（中の録音は動かせます）`,
};

export interface ResolvedPlace {
  project: Project;
  area: NoteArea;
  /** メニューバーに出す名前（どこに録っているかを録音中ずっと出す） */
  label: string;
}

/** ノートの欄とプロジェクトから、録音の置き場所の形にする（共通のノートのプロジェクトは common） */
export function placeOfNote(project: Project, area: NoteArea): MeetingRecordingPlace {
  if (area === "ai_hidden") return { kind: "hidden", project_id: project.id };
  return isCommonProject(project) ? { kind: "common" } : { kind: "notes", project_id: project.id };
}

/** 置き場所のプロジェクトの ID（共通のノートは共通のプロジェクト。共通のノートを使えなければ null） */
export const projectIdOfPlace = (place: MeetingRecordingPlace, commonProject: () => Project | null): number | null => (place.kind === "common" ? (commonProject()?.id ?? null) : place.project_id);

/** 置き場所をプロジェクトと欄にする（ない・アーカイブした・共通のノートを使えなければ投げる） */
export function resolvePlace(place: MeetingRecordingPlace, d: { project(id: number): Project | undefined; commonProject(): Project | null }): ResolvedPlace {
  if (place.kind === "common") {
    const project = d.commonProject();
    if (!project) throw new Conflict("共通のノートを使えません");
    return { project, area: "notes", label: placeLabel(place, project.name) };
  }
  const project = d.project(place.project_id);
  if (!project) throw new NotFound("プロジェクトが見つかりません");
  if (project.archived_at) throw new Conflict("アーカイブしたプロジェクトには録音できません");
  return { project, area: place.kind === "hidden" ? "ai_hidden" : "notes", label: placeLabel(place, project.name) };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 録音を始めた日時の名前（2026-12-13 10-00。ノートの名前に「:」は使えないので、時と分は「-」でつなぐ。時刻は Mac の時刻） */
export const recordingStamp = (at: Date) => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}-${pad(at.getMinutes())}`;

/** 題に出す日時（2026-12-13 10:00） */
export const recordingTitle = (at: Date) => `会議の録音 ${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;

/**
 * 新しい録音のノートの場所（_recordings/2026-12-13 10-00/2026-12-13 10-00.md）。1 回の録音ごとにフォルダを分け、音声・続き・まとめも同じフォルダに入れる。
 * 空きはフォルダがあるかだけで見て（exists はフォルダにも効く）、同じ分に 2 つ目を始めたら、フォルダとノートの両方に「-2」を付ける。
 * フォルダを使うのはここで名前を決めるときだけ（あとの名前の変更・移動・ゴミ箱は、ふつうのフォルダとして扱う）
 */
export async function recordingNotePath(at: Date, exists: (target: string) => Promise<boolean>): Promise<string> {
  const stamp = recordingStamp(at);
  for (let n = 1; ; n++) {
    const name = n === 1 ? stamp : `${stamp}-${n}`;
    const folder = `${RECORDING_NOTE_FOLDER}/${name}`;
    if (!(await exists(folder))) return `${folder}/${name}.md`;
  }
}

/** ノートの隣に置く音声の名前（ノートからの相対。1 本目はノートと同じ名前、続きは「-続き2」） */
export function audioNameFor(notePath: string, index: number): string {
  const base = baseName(notePath).replace(/\.md$/i, "");
  return index === 0 ? `${base}.m4a` : `${base}-続き${index + 1}.m4a`;
}

/** キーから始められないときに添える、置き場所の選び方 */
const CHOOSE_PLACE = "メニューバーの Kickoff の「会議の録音を始める」から置き場所を選んでください";

/**
 * キーから始める置き場所（前回の置き場所）。前回がない・AI に見せないノート（キーとメニューバーでは選ばない）・使えない
 * （プロジェクトを消した・アーカイブした・共通のノートを使えない）ときは始めず、その訳と選び方を返す（メニューバーのメニューを開いて選んでもらう）
 */
export function keyStartPlace(place: MeetingRecordingPlace | null, resolve: (place: MeetingRecordingPlace) => unknown): { place: MeetingRecordingPlace } | { reason: string } {
  if (!place) return { reason: `まだ会議を録っていません。${CHOOSE_PLACE}` };
  if (place.kind === "hidden") return { reason: `前回は AI に見せないノートに録りました（キーからは録りません）。${CHOOSE_PLACE}` };
  try {
    resolve(place);
    return { place };
  } catch (e) {
    return { reason: `前回の置き場所を使えません（${errorMessage(e)}）。${CHOOSE_PLACE}` };
  }
}
