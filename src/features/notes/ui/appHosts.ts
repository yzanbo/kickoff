// notes がアプリの根に置く物: 別ウィンドウから頼まれたノートを開く受け手・消したプロジェクトの書きかけの片付け
import { useEffect } from "react";
import type { AppHost } from "@/foundation/ui/shell/points";
import { onWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { onServerEvent } from "@/foundation/ui/api/events";
import { openNoteFromChat } from "./openNote";
import { forgetNoteChatStartDrafts } from "./chat/noteChatStartDraft";

/** 別ウィンドウ（チャット・ノートの「ノートで開く」）から頼まれたノートを、このウィンドウで開く */
function useNoteWindowMessages() {
  useEffect(() => onWindowMessage("openNote", (m) => openNoteFromChat(m)), []);
}

/** プロジェクトを消したら、そのプロジェクトのノートのチャットの最初の指示の書きかけを消す（保存は全ウィンドウで共有なのでメインのウィンドウだけで） */
function useNoteDraftCleanup() {
  useEffect(() => onServerEvent("project_deleted", (e) => forgetNoteChatStartDrafts(e.id)), []);
}

export const notesHosts: AppHost[] = [
  { id: "notes.windowMessages", windows: "main", useEffect: useNoteWindowMessages },
  { id: "notes.draftCleanup", windows: "main", useEffect: useNoteDraftCleanup },
];
