// notes がアプリの根に置く物: 別ウィンドウから頼まれたノートを開く受け手・動かした・ゴミ箱に入れた・消したプロジェクトのノートの付け替えと片付け
import { useEffect } from "react";
import { onServerEvent } from "@/foundation/ui/api/events";
import type { AppHost } from "@/foundation/ui/shell/points";
import { focusWindow } from "@/foundation/ui/navigation/openPopouts";
import { MAIN_WINDOW_ID } from "@/foundation/ui/navigation/windowId";
import { onWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { revealPage } from "@/foundation/ui/lib/overlays";
import { openNoteFromChat, showNote } from "./openNote";
import { forgetNoteDrafts } from "./chat/noteChatStartDraft";
import { followMovedNote } from "./tree/useNoteActions";
import { onMainServerEvent, projectDraftCleanup } from "@/foundation/ui/shell/draftCleanup";
import { storage } from "./storage";
import { closeTrashedNoteTabs } from "./trashedNoteTabs";
import { areaOrNotes } from "@shared/notes/areas";

/**
 * 別ウィンドウ（チャット・ノートの「ノートで開く」・⌘K）から頼まれたノートを、このウィンドウで開く。見せるノートは、メインのウィンドウの画面・欄に開いたら
 * メインのウィンドウを前に出す（ツールパネルの別ウィンドウに開いたら、そちらが前に出る。どこに見せたかは showNote が返す。projects の toolViewShow の受け手と同じ）
 */
function useNoteWindowMessages() {
  useEffect(() => {
    const offs = [
      onWindowMessage("openNote", (m) => openNoteFromChat(m)),
      onWindowMessage("showNote", ({ projectId, area, path, line }) => {
        if (!showNote(projectId, path, { area, ...(line ? { line } : {}) })) return;
        revealPage();
        focusWindow(MAIN_WINDOW_ID);
      }),
    ];
    return () => offs.forEach((off) => off());
  }, []);
}

// ゴミ箱に入れた知らせはコアから全部のウィンドウに届くので、どのウィンドウも自分のタブだけを閉じる
function useTrashedNoteTabs() {
  useEffect(() => onServerEvent("notes", (e) => void (e.trashed && closeTrashedNoteTabs(e.project_id, areaOrNotes(e.area), e.trashed))), []);
}

export const notesHosts: AppHost[] = [
  { id: "notes.windowMessages", windows: "main", useEffect: useNoteWindowMessages },
  { id: "notes.trashedTabs", windows: "both", useEffect: useTrashedNoteTabs },
  // ノートを動かした・ゴミ箱に入れた知らせ（画面の操作でも AI の move_note・kickoff-trash でも、コアの notes に付く）で、
  // 覚えている選んだノート・開いているフォルダ・タブ・書きかけを付け替える・片付ける（ほかのウィンドウへは followMovedNote が知らせる）
  // パスは知らせの置き場のフォルダからの相対（置き場をまたいで動かしたら行き先の置き場 to_area が付く）
  onMainServerEvent("notes.changeFollow", "notes", (e) => {
    const area = areaOrNotes(e.area);
    if (e.moved) followMovedNote({ projectId: e.project_id, area, from: e.moved.from, to: e.moved.to, toProjectId: e.moved.to_project_id, toArea: e.moved.to_area ?? area });
    if (e.trashed) forgetNoteDrafts(e.project_id, { area, path: e.trashed });
  }),
  // プロジェクトを消したら、そのプロジェクトのノート（最初の指示・本文）と整理の頼みの書きかけを消す
  onMainServerEvent("notes.projectDrafts", "project_deleted", (e) => forgetNoteDrafts(e.id)),
  projectDraftCleanup("notes.draftCleanup", [storage.settings.planInstruction]),
];
