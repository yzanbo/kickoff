// 録音の置き場所（プロジェクトのノート・AI に見せないノート・共通のノート）を、ノートの欄とプロジェクトに引き当てる。録音のノートの名前もここで決める
import type { MeetingRecordingPlace } from "@shared/meetingRecording/types";
import type { NoteArea } from "@shared/notes/areas";
import type { Project } from "@shared/projects/types";
import { RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/transcript";
import { Conflict, NotFound } from "@/foundation/core/errors";

export interface ResolvedPlace {
  project: Project;
  area: NoteArea;
  /** メニューバーに出す名前（どこに録っているかを録音中ずっと出す） */
  label: string;
}

/** 置き場所をプロジェクトと欄にする（ない・アーカイブした・共通のノートを使えなければ投げる） */
export function resolvePlace(place: MeetingRecordingPlace, d: { project(id: number): Project | undefined; commonProject(): Project | null }): ResolvedPlace {
  if (place.kind === "common") {
    const project = d.commonProject();
    if (!project) throw new Conflict("共通のノートを使えません");
    return { project, area: "notes", label: "共通のノート" };
  }
  const project = d.project(place.project_id);
  if (!project) throw new NotFound("プロジェクトが見つかりません");
  if (project.archived_at) throw new Conflict("アーカイブしたプロジェクトには録音できません");
  return place.kind === "hidden" ? { project, area: "ai_hidden", label: `${project.name} の AI に見せないノート` } : { project, area: "notes", label: `${project.name} のノート` };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 録音を始めた日時の名前（2026-12-13 10-00。ノートの名前に「:」は使えないので、時と分は「-」でつなぐ。時刻は Mac の時刻） */
export const recordingStamp = (at: Date) => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}-${pad(at.getMinutes())}`;

/** 題に出す日時（2026-12-13 10:00） */
export const recordingTitle = (at: Date) => `会議の録音 ${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;

/**
 * 新しい録音のノートの名前（録音/2026-12-13 10-00.md）。同じ分に 2 つ目を始めたら「-2」を付ける。.md と .m4a の両方の名前を見て空きを探す
 * （続きの音声「-続き2.m4a」と取り違えないよう、番号は名前の末尾に付ける）
 */
export async function recordingNotePath(at: Date, exists: (file: string) => Promise<boolean>): Promise<string> {
  const stem = `${RECORDING_NOTE_FOLDER}/${recordingStamp(at)}`;
  for (let n = 1; ; n++) {
    const name = n === 1 ? stem : `${stem}-${n}`;
    if (!(await exists(`${name}.md`)) && !(await exists(`${name}.m4a`))) return `${name}.md`;
  }
}

/** ノートの隣に置く音声の名前（ノートからの相対。1 本目はノートと同じ名前、続きは「-続き2」） */
export function audioNameFor(notePath: string, index: number): string {
  const base = notePath.split("/").at(-1)!.replace(/\.md$/i, "");
  return index === 0 ? `${base}.m4a` : `${base}-続き${index + 1}.m4a`;
}

/** ノートのフォルダからの音声のパス（ノートと同じフォルダ） */
export function audioPathFor(notePath: string, audioName: string): string {
  const dir = notePath.includes("/") ? notePath.slice(0, notePath.lastIndexOf("/") + 1) : "";
  return `${dir}${audioName}`;
}
