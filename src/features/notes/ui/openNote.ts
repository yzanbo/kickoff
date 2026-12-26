// ノートを開く受け手（open({ kind: "note" }) の行き先の中身。チャットから・ツールパネルで・別ウィンドウから頼まれたときの開き方を 1 か所で決める）。
// チャットからは設定の開き方（storage.settings.openIn）で: 別ウィンドウ / 送る前の新しいチャット（draftSide）ならその下書きのタブの右の欄 /
// 別ウィンドウの中ならメインのウィンドウに頼む / ノートのチャットからならツールパネルのノート / そのチャット（子チャットなら、いちばん上の親）の右の欄 / だめならツールパネルのノート
import { canPopout, openPopout, parsePopout } from "@/foundation/ui/navigation/popout";
import { pathTitle } from "@/foundation/ui/pathNames";
import type { OpenScope } from "@/foundation/ui/navigation/openScope";
import { navigate, parse, routeProjectId } from "@/foundation/ui/navigation/router";
import { setFold } from "@/foundation/ui/hooks/useFold";
import { postToMainWindow } from "@/foundation/ui/navigation/mainWindow";
import { storage } from "./storage";
import { readSetting } from "@/foundation/ui/storage";
import { chatSidePanel, knownChat, openInRootSide } from "@/features/chat/ui";
import { isCommonProjectId, openToolView } from "@/features/projects/ui";
import { openTab, type DraftScope } from "@/features/panel/ui";
import { screenProjectFor } from "./commonNotes";
import { ALL_NOTES_PANEL_KEY, noteTabOf, openNoteInPanel } from "./notePanel";
import { ALL_NOTES_FOLD_PLACE, allNotesFoldKey } from "./allNotes/allNotesModel";
import { ALL_NOTES_ROUTE, isAllNotesRoute } from "./allNotes/allNotesView";
import { requestNoteReveal } from "./noteReveal";
import { revealNoteFolders } from "./tree/useNoteFolders";
import { areaField, type NoteArea } from "@shared/notes/areas";

/** チャットからノートを開く先（noteOpenWay が決める。rootSide に置けなければツールパネルのノート） */
export type NoteOpenWay = "window" | "draftSide" | "mainWindow" | "rootSide" | "toolPanel";

/** チャットからノートを開く先を決める（純粋。上から順に当てはまるもの） */
export function noteOpenWay(at: {
  /** 開き方（頼んだ場所。なければ設定） */
  place: "side" | "window";
  canPopout: boolean;
  chatId: number | null;
  hasDraftSide: boolean;
  inPopout: boolean;
  /** 頼んだチャットがノートのチャット（ノートの画面の中で開いたもの。右の欄を持たない） */
  fromNoteChat: boolean;
}): NoteOpenWay {
  if (at.place === "window" && at.canPopout) return "window";
  if (at.chatId === null && at.hasDraftSide) return "draftSide";
  if (at.inPopout) return "mainWindow";
  if (at.chatId === null || at.fromNoteChat) return "toolPanel";
  return "rootSide";
}

/** チャットからでなくノートを開く先（noteShowPlace が決める） */
export type NoteShowPlace = "allNotes" | "project" | "host";

/**
 * チャットからでなくノートを開く先（純粋）: 全ノートの画面を見ていれば、どのノートもその画面の中（画面を移ると、見ていた一覧から離れて迷うため）。
 * ふつうのプロジェクトのノート（AI に見せないノートも）はそのプロジェクトのツールパネル（project）。見えないプロジェクト（共通のノート）はその画面がないので、
 * プロジェクトを見ていればそのツールパネル（host）、見ていなければ（全プロジェクトの画面）全ノートの画面
 */
export function noteShowPlace(viewing: "allNotes" | "project" | "none", hidden: boolean): NoteShowPlace {
  if (viewing === "allNotes") return "allNotes";
  if (!hidden) return "project";
  return viewing === "project" ? "host" : "allNotes";
}

/** いま見ている画面の種類（noteShowPlace に渡す形） */
function viewing(): "allNotes" | "project" | "none" {
  const route = parse(location.hash);
  if (isAllNotesRoute(route)) return "allNotes";
  return routeProjectId(route) === null ? "none" : "project";
}

/**
 * ノートを見せる（チャットからでなく開くとき。⌘K・ノートのリンク・AI の open_note の行へ移る頼みなど）: 全ノートの画面ならその中、
 * そうでなければツールパネルのノート（共通のノート・AI に見せないノートは見ているプロジェクトのツールパネル。noteShowPlace）。line はそのノートで移る行。area を省けばふつうのノート。
 * 返すのは、このウィンドウに見せたか（openToolView と同じ。別ウィンドウから頼まれたメインのウィンドウの受け手が、前に出すかを決める）
 */
export function showNote(projectId: number, path: string, { line, replace, area = "notes" }: { line?: number; replace?: boolean; area?: NoteArea } = {}): boolean {
  // 別ウィンドウ（⌘K など）からは、メインのウィンドウに頼む（見せる所はメインのウィンドウの画面で決まる。前に出すかは受け手が決める）
  if (parsePopout(location.hash)) {
    postToMainWindow("showNote", { projectId, area, path, ...(line ? { line } : {}) }, { show: "receiver" });
    return false;
  }
  const hidden = isCommonProjectId(projectId);
  const place = noteShowPlace(viewing(), hidden);
  if (place === "allNotes") return showInAllNotes(projectId, area, path, hidden, { line, replace });
  // 共通のノートは見えないプロジェクトのものなので、見ているプロジェクトのツールパネルに開く（もうなければ全ノートの画面）
  const screen = place === "project" ? projectId : screenProjectFor(projectId);
  if (screen === undefined) return showInAllNotes(projectId, area, path, true, { line, replace });
  return openToolView(screen, "notes", { kind: "note", projectId, area, path, ...(line ? { line } : {}) }, { replace });
}

/** 全ノートの画面で開く（入った欄を開いてから右のタブの欄に直に開き、まだ見ていなければ画面を移る）。このウィンドウの画面に見せるので、いつも true を返す（showNote の戻り値） */
function showInAllNotes(projectId: number, area: NoteArea, path: string, hidden: boolean, { line, replace }: { line?: number; replace?: boolean }): true {
  if (line) requestNoteReveal(projectId, area, path, line);
  setFold(ALL_NOTES_FOLD_PLACE, allNotesFoldKey(projectId, hidden, area), true);
  void openNoteInPanel(projectId, area, path, true, ALL_NOTES_PANEL_KEY);
  revealNoteFolders(projectId, area, path);
  if (!isAllNotesRoute(parse(location.hash))) navigate(ALL_NOTES_ROUTE, { replace });
  return true;
}

/** ツールパネルのノートでそのノートを開く（DB クライアントの手順ノートのタブの「ツールパネルのノートで開く」。別ウィンドウの中からはメインのウィンドウに頼む） */
export function openNoteInToolPanel(projectId: number, area: NoteArea, path: string) {
  if (parsePopout(location.hash)) return postToMainWindow("openNote", { projectId, area, path, chatId: null });
  showNote(projectId, path, { area });
}

/** チャットからノートを開く（場所を名指ししないノートは、押した所の開く範囲が受けるならその範囲で。範囲の外なら openNoteFromChat） */
export function openNoteIn(scope: OpenScope | null, note: Parameters<typeof openNoteFromChat>[0]) {
  const target = { kind: "note", projectId: note.projectId, ...areaField(note.area ?? "notes"), path: note.path } as const;
  if (note.place === undefined && scope?.accepts(target)) return scope.open(target);
  openNoteFromChat(note);
}

export function openNoteFromChat({
  projectId,
  area = "notes",
  path,
  chatId,
  place,
  draftSide = null,
}: {
  projectId: number;
  /** 置き場（省けばふつうのノート。AI に見せないノートはチャットからは開かないが、別ウィンドウ・メインのウィンドウへの頼みで来る） */
  area?: NoteArea;
  path: string;
  chatId: number | null;
  /** 渡すと設定によらずその場所に（入力欄の上のノートの一覧の行のボタン・AI の open_note） */
  place?: "side" | "window";
  /** 送る前の新しいチャットの右の欄（DraftSideContext。チャットがまだないので、そのタブの右の欄に開く） */
  draftSide?: DraftScope | null;
}) {
  const way = noteOpenWay({
    place: place ?? readSetting(storage.settings.openIn),
    canPopout: canPopout(),
    chatId,
    hasDraftSide: draftSide !== null,
    inPopout: Boolean(parsePopout(location.hash)),
    fromNoteChat: chatId !== null && Boolean(knownChat(chatId)?.note_path),
  });
  if (way === "window") return openPopout({ kind: "note", projectId, ...areaField(area), path, ...(chatId !== null ? { chatId } : {}) }, `${pathTitle(path, area)} — ノート`);
  if (way === "draftSide" && draftSide) return openTab(chatSidePanel(draftSide), noteTabOf({ chatId: null, projectId, area, path }));
  if (way === "mainWindow") return postToMainWindow("openNote", { projectId, area, path, chatId });
  if (way === "rootSide" && chatId !== null && openInRootSide(chatId, (rootId, side) => openTab(side, noteTabOf({ chatId: rootId, projectId, area, path })))) return;
  showNote(projectId, path, { area });
}
