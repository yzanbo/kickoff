// notes がアプリの根に置く物: 別ウィンドウから頼まれたノートを開く受け手・動かした・ゴミ箱に入れた・消したプロジェクトのノートの付け替えと片付け
import { useEffect } from "react";
import type { AppHost } from "@/foundation/ui/shell/points";
import { onWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { onServerEvent } from "@/foundation/ui/api/events";
import { openNoteFromChat } from "./openNote";
import { forgetNoteChatStartDrafts } from "./chat/noteChatStartDraft";
import { followMovedNote } from "./tree/useNoteActions";
import { projectDraftCleanup } from "@/foundation/ui/shell/draftCleanup";
import { storage } from "./storage";

/** 別ウィンドウ（チャット・ノートの「ノートで開く」）から頼まれたノートを、このウィンドウで開く */
function useNoteWindowMessages() {
  useEffect(() => onWindowMessage("openNote", (m) => openNoteFromChat(m)), []);
}

/**
 * ノートを動かした・ゴミ箱に入れた知らせ（画面の操作でも AI の move_note・kickoff-trash でも、コアの notes に付く）で、
 * 覚えている選んだノート・開いているフォルダ・タブ・書きかけを付け替える・片付ける。プロジェクトを消したら、そのプロジェクトの書きかけを消す。
 * 保存は全ウィンドウで共有で、ほかのウィンドウへは followMovedNote が知らせるので、メインのウィンドウだけで受ける
 */
function useNoteChangeFollow() {
  useEffect(() => {
    const offNotes = onServerEvent("notes", (e) => {
      if (e.moved) followMovedNote(e.project_id, e.moved.from, e.moved.to, e.moved.to_project_id);
      if (e.trashed) forgetNoteChatStartDrafts(e.project_id, e.trashed);
    });
    const offDeleted = onServerEvent("project_deleted", (e) => forgetNoteChatStartDrafts(e.id));
    return () => {
      offNotes();
      offDeleted();
    };
  }, []);
}

export const notesHosts: AppHost[] = [
  { id: "notes.windowMessages", windows: "main", useEffect: useNoteWindowMessages },
  { id: "notes.changeFollow", windows: "main", useEffect: useNoteChangeFollow },
  projectDraftCleanup("notes.draftCleanup", [storage.settings.planInstruction]),
];
