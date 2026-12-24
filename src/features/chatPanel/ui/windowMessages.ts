// チャットのパネルのウィンドウ間の知らせ（WindowMessageMap に足す。受けるのはメインのウィンドウの ./appHosts.ts。visibleChildChats だけは別ウィンドウが受ける）
import type { Attachment, GitHubLink } from "@shared/chat/types";
import type { WorkplaceChoice } from "@/foundation/ui/workplace/workplace";
import type { DraftTask } from "@/features/composer/ui";
import type { SplitDir } from "@/features/panel/ui";
import type { DraftRef } from "./drafts/panelDrafts";

/** 別ウィンドウ（サイドバーなど）から頼む、メインのウィンドウのパネルを変える操作 */
export type PanelOp =
  | { op: "openDraft"; draft: DraftRef }
  | { op: "openDraftSplit"; draft: DraftRef; dir: SplitDir }
  | { op: "setDraftTitle"; draft: DraftRef; title: string }
  | { op: "moveDraftToProject"; draft: DraftRef; projectId: number }
  | { op: "setDraftGroup"; draft: DraftRef; group: number | undefined; groupName: string | undefined }
  | { op: "togglePinDraft"; draft: DraftRef; pinned: boolean }
  | { op: "discardDraft"; draft: DraftRef }
  | { op: "openChatSplit"; chat: { id: number; project_id: number }; dir: SplitDir };

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** メインのウィンドウのプロジェクトのチャットのパネルに、文と添付を入れた新しいチャットのタブを開く（別ウィンドウの「AI に渡す」の「新しいチャットで始める」。openSeededChat） */
    openSeededChat: { projectId: number; place: WorkplaceChoice; text: string; attachments: Attachment[]; link: GitHubLink | null; task: DraftTask | null; group: number | null };
    /** サイドバーの別ウィンドウからの、メインのウィンドウのパネルを変える操作（下書き・チャットを分けて開く。@/features/panel/ui/state/panelMirror.ts の forwardPanelOp） */
    panelOp: PanelOp;
    /**
     * メインのウィンドウの右の欄で見えている子チャット（いちばん上のチャットの ID → 子チャットの ID の並び）。
     * ツールパネルの別ウィンドウ・画面だけの別ウィンドウが受ける（./childChatsRelay.ts。送るのはメインのウィンドウの sidebar の popoutHosts.ts）
     */
    visibleChildChats: { children: Record<number, number[]> };
  }
}
