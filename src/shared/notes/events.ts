// ノートの SSE の種類
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";
import type { NoteArea } from "./areas";

/** ノートを動かした（from・to は置き場のフォルダからの相対。to_project_id は行き先のプロジェクトで、同じプロジェクトの中なら元と同じ。to_area は行き先の置き場（省けば元と同じ）） */
export interface NoteMovedEvent {
  from: string;
  to: string;
  to_project_id: number;
  to_area?: NoteArea;
}

export const noteEvents = {
  /**
   * プロジェクトのノートを作った・書いた・動かした・ゴミ箱へ移した（一覧と開いているノートを取り直す）。
   * moved: 動かした（名前の変更・ほかのフォルダ・ほかのプロジェクトへ。フォルダなら中のノートも。画面の操作でも AI の move_note でも付く）。
   * trashed: ゴミ箱に入れたノート・フォルダのパス。どちらもその操作の知らせだけに付く（画面が開いているノート・書きかけを付け替える・片付ける）。
   * area: どの置き場か（省けば notes。path・moved・trashed はその置き場のフォルダからの相対）
   */
  notes: event<{ project_id: number; path: string | null; moved?: NoteMovedEvent; trashed?: string; area?: NoteArea }>({ access: "device" }),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof noteEvents> {}
}
