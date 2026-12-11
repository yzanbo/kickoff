// notes がアプリの根に置く物: 別ウィンドウから頼まれたノートを開く受け手・資料のウィンドウへの頼みの送り直し・動かした・ゴミ箱に入れた・消したプロジェクトのノートの付け替えと片付け
import { useEffect } from "react";
import type { AppHost } from "@/foundation/ui/shell/points";
import { onWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { openNoteFromChat } from "./openNote";
import { forgetNoteDrafts } from "./chat/noteChatStartDraft";
import { followMovedNote } from "./tree/useNoteActions";
import { onMainServerEvent, projectDraftCleanup } from "@/foundation/ui/shell/draftCleanup";
import { storage } from "./storage";
import { docsRequestsHost } from "./docsWindow";
import { areaOrNotes } from "@shared/notes/areas";

/** 別ウィンドウ（チャット・ノートの「ノートで開く」）から頼まれたノートを、このウィンドウで開く */
function useNoteWindowMessages() {
  useEffect(() => onWindowMessage("openNote", (m) => openNoteFromChat(m)), []);
}

export const notesHosts: AppHost[] = [
  { id: "notes.windowMessages", windows: "main", useEffect: useNoteWindowMessages },
  // 資料のウィンドウへの頼みを、受け取ったと返るまで持って送り直す（どのウィンドウのタスクの画面からも頼む）
  docsRequestsHost,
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
