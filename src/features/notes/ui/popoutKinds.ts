// notes の別ウィンドウの種類（URL の項目・中身・戻し方。ui/contributes.ts が popoutKinds に入れる）
import type { PopoutKind } from "@/foundation/ui/navigation/popout";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { closeSelfWhenTaken } from "@/foundation/ui/navigation/popoutDock";
import { knownChat, openInRootSide, rootChatOf, shownChatIds } from "@/features/chat/ui";
import { openTab, panelStateOf } from "@/features/panel/ui";
import { openToolView } from "@/features/projects/ui";
import { focusedNote, noteTabOf } from "./notePanel";
import { flushDrafts } from "@/foundation/ui/document/unsaved";
import { NotePopoutPage } from "./NotePopoutPage";
import { DocsWindowPage } from "./DocsWindowPage";
import { docsPanelKey } from "./docsWindow";
import { readNoteArea } from "@shared/notes/areas";

declare module "@/foundation/ui/navigation/popout" {
  interface PopoutParamsMap {
    /**
     * プロジェクトのノート（path はノートのフォルダからの相対）。chatId は開いたチャット（ノートをそのチャットの入力欄に添付する先。
     * チャットごとに別のウィンドウ）。ノートのタブなど、チャットの外から開いたものはなし。area は置き場（省けば notes。URL の値が置き場でなければ notes と読む）
     */
    note: { projectId: number; area?: string; path: string; chatId?: number };
    /** 資料のウィンドウ（タスクの資料のノートをタブで並べる。プロジェクトごとに 1 つ。docsWindow.ts） */
    docs: { projectId: number };
  }
}

export const notePopout: PopoutKind<"note"> = {
  kind: "note",
  fields: { projectId: { kind: "number", param: "project" }, area: "string?", path: "string", chatId: { kind: "number?", param: "chat" } },
  label: "ノート",
  Page: NotePopoutPage,
  // 書きかけは残してから閉じる（右の欄で未保存のまま続きを書ける）
  beforeDock: flushDrafts,
  dock: (route) => {
    // 開いたチャット（なければ、いま見えているチャットのうち、そのプロジェクトのもの。子チャットなら、いちばん上の親）の右の欄。チャットが見えていなければノートのタブ
    const shown =
      (route.chatId !== undefined ? knownChat(route.chatId) : undefined) ??
      shownChatIds()
        .map((id) => knownChat(id))
        .find((c) => c?.project_id === route.projectId);
    const root = shown && rootChatOf(shown, knownChat);
    const area = readNoteArea(route.area);
    if (!root || !openInRootSide(root.id, (rootId, side) => openTab(side, noteTabOf({ chatId: rootId, projectId: route.projectId, area, path: route.path })))) openTarget({ kind: "note", projectId: route.projectId, area, path: route.path });
  },
};

export const docsPopout: PopoutKind<"docs"> = {
  kind: "docs",
  fields: { projectId: { kind: "number", param: "project" } },
  label: "資料",
  tabs: true,
  Page: DocsWindowPage,
  dockLabel: () => ({ label: "ノートの画面で開く", tip: "表示しているノートを、メインのウィンドウのツールパネルのノートの画面で開いて、このウィンドウを閉じる" }),
  // タブの欄はこのウィンドウの店にしかないので、表示しているノートをこのウィンドウから頼む（ツールパネルへの頼みは 1 つずつなので、ほかのタブは移さない）
  returnSelf: (route) => {
    flushDrafts();
    const shown = focusedNote(panelStateOf(docsPanelKey(route.projectId)));
    openToolView(route.projectId, "notes", shown && { kind: "note", projectId: shown.projectId, area: shown.area, path: shown.path });
    closeSelfWhenTaken();
  },
  dock: (route) => void openToolView(route.projectId, "notes"),
};
