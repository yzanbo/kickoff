// プロジェクトの「ノート」の画面の右の欄（パネルの notes。開いたノートをタブで並べ、ドラッグで上下・左右に分けられる）の操作
import { isUnder, remapPrefix } from "@shared/foundation/path";
import { focusedPane, noteTab, openInFocusedPane, panelKey, type PanelScope, type PanelTab, type ViewScope } from "@/features/panel/ui";
import { areaField, areaOrNotes, type NoteArea } from "@shared/notes/areas";
import { confirmLeaveNote } from "./noteLeave";

/** ツールパネルのノートの右のタブの欄の範囲（真ん中のノートのタブとは別に覚える） */
export const sideNoteScope = (projectId: number): ViewScope => `view-side-${projectId}`;

/** ノートのタブの右の欄の覚える名前（プロジェクトごと。scope を渡せばその範囲 = ツールパネルのノート） */
export const notePanelKey = (projectId: number, scope?: PanelScope) => panelKey("notes", scope ?? projectId);

/** 全ノートの画面の右のタブの欄（どのプロジェクトのノートも 1 つの欄に開く。範囲はプロジェクトによらない "all"） */
export const ALL_NOTES_PANEL_KEY = panelKey("notes", "all");

type NoteTab = Extract<PanelTab, { kind: "note" }>;

declare module "@/features/panel/ui/panelTypes" {
  interface PanelTabValues {
    /** ノートのタブの置き場（ふつうのノートは省く。noteTabOf が入れる） */
    noteArea: NoteArea;
  }
}

/** 右の欄に開くノートのタブ（置き場は省かずに受け、ふつうのノートならタブに入れない = 前からの覚えと同じ形・同じキー） */
export const noteTabOf = ({ chatId, projectId, area, path }: { chatId: number | null; projectId: number; area: NoteArea; path: string }): NoteTab => noteTab({ chatId, projectId, ...areaField(area), path });

/** ピントのあるペインで表示中のノート（一覧で選んでいる行。ノートでなければ null） */
export function focusedNote(panel: { tabs: readonly PanelTab[]; layout: Parameters<typeof focusedPane>[0] }): { projectId: number; area: NoteArea; path: string } | null {
  const active = focusedPane(panel.layout).active;
  const tab = panel.tabs.find((t) => t.key === active);
  return tab?.kind === "note" ? { projectId: tab.projectId, area: areaOrNotes(tab.area), path: tab.path } : null;
}

/** 表示中のノート（focusedNote）がその欄（プロジェクトと置き場）のものならそのパス（ほかの欄なら ""。欄の選んでいる行に使う） */
export const shownNotePath = (shown: ReturnType<typeof focusedNote>, projectId: number, area: NoteArea): string => (shown?.projectId === projectId && shown.area === area ? shown.path : "");

/** そのタブがその欄（プロジェクトと置き場）のノートか */
const inSection = (t: NoteTab, projectId: number, area: NoteArea) => t.projectId === projectId && areaOrNotes(t.area) === area;

/** 動かしたノートの元と行き先（欄 = プロジェクトと置き場。行き先を省けば同じ欄の中） */
export interface NoteMove {
  projectId: number;
  area: NoteArea;
  from: string;
  to: string;
  toProjectId?: number;
  toArea?: NoteArea;
}

/**
 * 名前を変えた・動かしたノート（フォルダならその中のノート）のタブの付け替え（パネルの mapTabs に渡す。ノートのタブの右・ツールパネル・チャットの右の欄のどれでも。
 * チャットの右の欄のタブはそのチャットに付けたまま）。行き先が別の欄（プロジェクト・置き場）なら、タブのキーが変わるので新しいタブに置き換わる
 */
export const movedNoteTab = ({ projectId, area, from, to, toProjectId = projectId, toArea = area }: NoteMove) => (t: NoteTab): NoteTab =>
  inSection(t, projectId, area) && isUnder(t.path, from) ? noteTabOf({ chatId: t.chatId, projectId: toProjectId, area: toArea, path: remapPrefix(t.path, from, to) }) : t;

/** ゴミ箱に入れたノート（フォルダならその中のノート）のタブを閉じる（パネルの mapTabs に渡す。どの欄でも） */
export const trashedNoteTab = (projectId: number, area: NoteArea, path: string) => (t: NoteTab): NoteTab | null => (inSection(t, projectId, area) && isUnder(t.path, path) ? null : t);

/**
 * ノートを開く（パネルの openInFocusedPane）。開いていればそのタブを表示する。newTab（一覧の ⌘クリック・新しく作ったとき・チャットなどから来たとき）なら新しいタブ、
 * ふだんのクリックはピントのあるペインで表示中のノートを入れ替える（書きかけがあれば保存するかを聞く。ノートのタブがなければ新しいタブ）
 */
export function openNoteInPanel(projectId: number, area: NoteArea, path: string, newTab: boolean, key = notePanelKey(projectId)): Promise<void> {
  // タブの中身（チャットなし = 開いたチャットへの添付はない）
  // 入れ替えるタブは別の欄（共通のノート・ほかの置き場）のノートのこともあるので、そのタブのプロジェクトと置き場で聞く
  return openInFocusedPane(key, noteTabOf({ chatId: null, projectId, area, path }), { newTab, confirmReplace: (current) => confirmLeaveNote(current.projectId, areaOrNotes(current.area), current.path) });
}
