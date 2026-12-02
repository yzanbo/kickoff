// プロジェクトごとのノートの一覧（フォルダとファイル。置き場ごと・隠しファイルを入れるかごとに別の店）。ノートのタブ・「ノートに追加」の追記先で共通に読む。
// 変わったら知らせ（notes。その置き場のもの）で取り直す（Finder・ほかのアプリでの変更も、コアがフォルダを見張って知らせる）。見張れなかったときのために、ウィンドウに戻ったとき・30 秒たって使ったときにも取り直す
import type { NoteList } from "@shared/notes/types";
import { areaField, areaOrNotes, type NoteArea } from "@shared/notes/areas";
import { notesApi } from "@/features/notes/ui/api";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import { useKeyedStore } from "@/foundation/ui/store/useStore";

/** 取り直すまでの間隔（見張りで拾えなかった、Kickoff の外での変更を拾う） */
const MAX_AGE_MS = 30_000;

/**
 * withHidden: 隠しファイル（「.」で始まる名前）も入れた一覧（欄の木だけが読む）。見張りは隠しファイルの変更を知らせないので、
 * 使い始めるたび（切り替えた・欄を開いた・ウィンドウに戻った）に取り直す
 */
const listStore = (area: NoteArea, withHidden: boolean) =>
  createKeyedStore<number, NoteList>({
    load: (projectId) => notesApi("GET /api/projects/:projectId/notes", { params: { projectId }, query: { ...areaField(area), ...(withHidden ? { hidden: "1" as const } : {}) } }),
    maxAge: withHidden ? 0 : MAX_AGE_MS,
    refreshOnFocus: true,
    // その置き場のノートを変えた・プロジェクトのノートの場所を変えた・親フォルダ（設定）を変えた（AI に見せないノートを使えるかも設定とプロジェクトで変わる）
    reloadOn: { notes: (e, projectId) => e.project_id === projectId && areaOrNotes(e.area) === area, project: (e, projectId) => e.project.id === projectId, settings: true },
    dropOn: { project_deleted: (e) => e.id },
  });

/** 置き場ごとの、隠しファイルのない一覧と隠しファイルも入れた一覧（AI に見せないノートは使えないとき読みに行かない。欄を出さないため） */
const stores = {
  notes: { plain: listStore("notes", false), withHidden: listStore("notes", true) },
  ai_hidden: { plain: listStore("ai_hidden", false), withHidden: listStore("ai_hidden", true) },
};

/** 置き場の一覧の店（withHidden: 隠しファイルも入れた一覧） */
export const noteListStore = (area: NoteArea, withHidden = false) => stores[area][withHidden ? "withHidden" : "plain"];

/** その置き場の一覧を取り直す（操作のあと知らせを待たずに。隠しファイルも入れた一覧も） */
export function invalidateNoteList(projectId: number, area: NoteArea = "notes") {
  stores[area].plain.invalidate(projectId);
  stores[area].withHidden.invalidate(projectId);
}

/** そのプロジェクトのノートの一覧（active が false なら読みに行かない。area を省けばふつうのノート。withHidden は隠しファイルも入れた一覧） */
export const useNoteList = (projectId: number, active = true, area: NoteArea = "notes", withHidden = false) => useKeyedStore(noteListStore(area, withHidden), projectId, { active });
