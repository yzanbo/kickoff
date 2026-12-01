// プロジェクトごとのノートの一覧（フォルダとファイル。置き場ごとに別の店）。ノートのタブ・「ノートに追加」の追記先で共通に読む。
// 変わったら知らせ（notes。その置き場のもの）で取り直す（Finder・ほかのアプリでの変更も、コアがフォルダを見張って知らせる）。見張れなかったときのために、ウィンドウに戻ったとき・30 秒たって使ったときにも取り直す
import type { NoteList } from "@shared/notes/types";
import { areaField, areaOrNotes, type NoteArea } from "@shared/notes/areas";
import { notesApi } from "@/features/notes/ui/api";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import { useKeyedStore } from "@/foundation/ui/store/useStore";

/** 取り直すまでの間隔（見張りで拾えなかった、Kickoff の外での変更を拾う） */
const MAX_AGE_MS = 30_000;

const listStore = (area: NoteArea) =>
  createKeyedStore<number, NoteList>({
    load: (projectId) => notesApi("GET /api/projects/:projectId/notes", { params: { projectId }, query: areaField(area) }),
    maxAge: MAX_AGE_MS,
    refreshOnFocus: true,
    // その置き場のノートを変えた・プロジェクトのノートの場所を変えた・親フォルダ（設定）を変えた（AI に見せないノートを使えるかも設定とプロジェクトで変わる）
    reloadOn: { notes: (e, projectId) => e.project_id === projectId && areaOrNotes(e.area) === area, project: (e, projectId) => e.project.id === projectId, settings: true },
    dropOn: { project_deleted: (e) => e.id },
  });

/** ふつうのノートの一覧 */
export const notesStore = listStore("notes");
/** AI に見せないノートの一覧（使えないときは読みに行かない。欄を出さないため） */
const aiHiddenNotesStore = listStore("ai_hidden");

/** 置き場の一覧の店 */
export const noteListStore = (area: NoteArea) => (area === "notes" ? notesStore : aiHiddenNotesStore);

/** そのプロジェクトのノートの一覧（active が false なら読みに行かない。area を省けばふつうのノート） */
export const useNoteList = (projectId: number, active = true, area: NoteArea = "notes") => useKeyedStore(noteListStore(area), projectId, { active });
