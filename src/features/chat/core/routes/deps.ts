// チャットのルートが受ける値（createChat が組む。チャットより上の機能の API は、使う形だけを書く）
import type { Bus } from "@/foundation/core/bus";
import type { ChatStoreDeps } from "@/features/chat/core/stores";
import type { AiApi } from "@/features/ai/core/index";
import type { TrashApi } from "@/features/trash/core/index";
import type { ApprovalCenter } from "@/features/chat/core/approvals";
import type { ChatRunner } from "@/features/chat/core/run/runner";
import type { SessionsUsedElsewhere } from "@/features/chat/core/sessions/siblingSessions";
import type { ChatAttachments, ProviderHandoffPort } from "@/features/chat/core/ports";
import type { FileSnapshots } from "@/features/chat/core/snapshots/fileSnapshots";
import type { StartNewChat } from "@/features/chat/core/newChat";
import type { Caller } from "@/foundation/core/http/caller";
import type { Param } from "@/foundation/core/http/implement";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";

export interface ChatRouteDeps {
  store: Pick<ChatStoreDeps, "chats" | "events" | "agentSessions" | "logRevisions" | "db" | "projects" | "groups" | "trash" | "sessionUse" | "sessionSources" | "restoredSessions" | "returnedDrafts" | "settings">;
  bus: Bus;
  /** いまの書きかけの返答（chat の工程 chatDeltaStage が持つ。チャットの詳細の streaming_text） */
  streamingText(chatId: number): string | null;
  providers: AiApi["providers"];
  runner: ChatRunner;
  approvals: ApprovalCenter;
  /** AI を替えたあとの引き継ぎ（チャットが覚えている離れた AI のセッション） */
  providerHandoff: ProviderHandoffPort;
  /** 添付の API（回答に添付のパスを書き添える） */
  attachments: ChatAttachments;
  /** 送る指示を受けた（本文の user_view と、この Mac の画面から送ったか。上の機能が onUserSend で聞く） */
  userSent(caller: Caller, chatId: number, userView: unknown): void;
  /** ルートの :chatId・:projectId の引き当て（chat.api.chatParam・projects.api.param） */
  chatParam: Param<Chat>;
  projectParam: Param<Project>;
  /** ほかの Kickoff（製品版と開発版）が使っているセッション（どのチャットも使っていない会話記録の一覧から除く。省けば調べない） */
  sessionsElsewhere?: SessionsUsedElsewhere;
  trashBin: TrashApi;
  /** 新しいチャットを作って最初の依頼を送る（newChat.ts。new_worktree_branch なら、ワークツリーの用意ができてから送る） */
  startNewChat: StartNewChat;
  /** ファイルの控え（開いたプロジェクト・チャットの作業場所を前もって控える・巻き戻しでファイルを戻す。取らない設定なら null） */
  fileSnapshots: FileSnapshots | null;
}
