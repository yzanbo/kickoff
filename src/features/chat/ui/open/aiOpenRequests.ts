import type { Chat } from "@shared/chat/types";
import type { OpenViewRequest } from "@shared/chat/openView";
import { useServerEvent } from "@/foundation/ui/api/events";
import { readSetting } from "@/foundation/ui/storage";
import { addChats, knownChat } from "@/features/chat/ui/store/knownChats";
import { storage } from "@/features/chat/ui/storage";
import { rootChatOf } from "@/features/chat/ui/state/descendants";
import { canPopout, openPopout } from "@/foundation/ui/navigation/popout";
import { open } from "@/foundation/ui/navigation/open";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import { changeRequest, commitRequest, isCommonProjectId, openToolView } from "@/features/projects/ui";
import { recordAiOpened } from "./aiOpenRecents";
import { openAiSettings, openAiToolView } from "./aiToolViewItems";

declare module "@/foundation/ui/navigation/open" {
  interface OpenTargetMap {
    /** そのプロジェクトのツールパネルの DB クライアント（共通のチャットは全 DB）の新しい SQL のタブに sql を入れて開く（受け手は database） */
    databaseSql: { chat: Pick<Chat, "id" | "project_id" | "parent_chat_id" | "worktree_path">; connectionId: number; sql: string };
  }
}

/** 系譜のうち、まだ読み込んでいないチャットを一覧に入れる（親をたどって、いちばん上の親の右の欄に開けるように） */
function learnLineage(lineage: OpenViewRequest["lineage"]) {
  const unknown = lineage.filter((c) => !knownChat(c.id));
  if (unknown.length > 0) addChats(unknown);
}

/** ファイル・差分をツールパネルか別ウィンドウで開く（place を省けば設定「ファイルを開く場所」に従う。共通のチャットは設定によらず別ウィンドウ） */
function openWorkFile(request: Extract<OpenViewRequest, { kind: "file" | "diff" }>) {
  const from = request.lineage.at(-1);
  if (!from) return;
  const root = rootChatOf(from, (id) => knownChat(id));
  const target = { projectId: request.project_id, ...(request.worktree ? { worktree: request.worktree } : {}) };
  const name = (request.path ?? "変更").split("/").pop();
  const common = isCommonProjectId(request.project_id);
  const noDock = common ? { noDock: 1 } : {};
  const openWindow = () => {
    if (request.kind === "file") {
      openPopout({ kind: "file", chatId: root.id, ...target, path: request.path, ...(request.line ? { line: request.line } : {}), ...noDock }, `${name} — ファイル`);
      return;
    }
    openPopout({ kind: "changes", chatId: root.id, ...target, ...noDock, ...(request.path ? { focus: request.path } : {}) }, "変更");
  };
  // 共通のチャットにはファイル・変更の画面がないので、設定・place によらず別ウィンドウ（開けなければ何もしない）
  if (common) {
    if (canPopout()) openWindow();
    return;
  }
  const wantWindow = request.place === "window" || (request.place === null && readSetting(storage.settings.fileOpenIn) === "window");
  if (wantWindow && canPopout()) return openWindow();
  if (request.kind === "file") {
    open({ kind: "file", projectId: request.project_id, path: request.path, line: request.line ?? undefined, worktree: request.worktree });
    return;
  }
  openToolView(
    request.project_id,
    "changes",
    request.path ? changeRequest(request.path, request.worktree) : request.worktree ? { kind: "workplace", worktree: request.worktree } : null,
  );
}

/** AI の頼み（open_view）を、画面のいまの開き方で開く（開く前に、AI が開いた印を付けて最近開いたものに載せる。画面の中のものは開いた作業場所と一緒に） */
function openRequested(request: OpenViewRequest) {
  learnLineage(request.lineage);
  recordAiOpened(request);
  if (request.kind === "note") {
    // 頼んだチャット（子チャットなら、いちばん上の親の右の欄。ノートのチャットならノートのタブ）から開くのと同じ
    const from = request.lineage.at(-1);
    open({ kind: "note", projectId: request.project_id, path: request.path, ...(request.place ? { place: request.place } : {}) }, { fromChatId: from?.id ?? null });
    return;
  }
  if (request.kind === "file" || request.kind === "diff") return openWorkFile(request);
  // コミットは、そのプロジェクトのツールパネルの履歴（チャットの右の欄・別ウィンドウには開かない。作業場所はツールパネルが切り替える）
  if (request.kind === "commit") return openToolView(request.project_id, "history", commitRequest(request.hash, request.path, request.worktree));
  // ツールパネルの画面とその 1 件・設定（palette の open_tool_view・open_settings。ツールバーのアイコン・⌘K と同じ所に開く）
  if (request.kind === "tool_view") return openAiToolView(request);
  if (request.kind === "settings") return openAiSettings(request);
  const target = request.lineage.at(-1);
  if (!target) return;
  // SQL は、そのプロジェクトのツールパネルの DB クライアント（共通のチャットは全 DB）の新しい SQL のタブ（ツールの行の「SQL のタブで開く」と同じ）
  if (request.kind === "sql") return void open({ kind: "databaseSql", chat: target, connectionId: request.connection_id, sql: request.sql });
  // 子チャットは選んだ場所（省けば設定の開き方）、親のないチャットはチャットのパネル
  open({ kind: "chat", projectId: target.project_id, chatId: target.id, place: target.parent_chat_id !== null ? (request.place ?? "auto") : "tab" });
}

/**
 * チャットの AI がノート・家系のチャット・ファイル・差分・コミット・SQL・ツールパネルの画面・設定を開く（コアの SSE `open_view`）よう頼んだら、
 * 頼まれた場所（省けば設定の開き方）で開く・入れる。Mac のアプリのメインのウィンドウだけが受ける（別ウィンドウ・ほかのブラウザでは開かない。
 * 開いているウィンドウの数だけ開かないように）
 */
export function useAiOpenRequests() {
  useServerEvent("open_view", (e) => {
    if (inDesktopApp()) openRequested(e.request);
  });
}
