// chatList の画面の保存（キーは kickoff:chatList:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）。
// まとめ方・並び順は、サイドバーとタブの列が読み、並びの計算（bucketOrderModel.ts）が読むので chatList が持つ。
// サイドバーしか読まない設定（行とプロジェクトの詰め方・アーカイブ済み・まとまりの色）は sidebar が持つ（キーは前のまま。設定の持ち主の決まりは AGENTS.md）
import { choice, defineSettings } from "@/foundation/ui/storage";
import { ACTIVE_CHATS_GROUPINGS } from "@shared/chatList/activeChats";

export const storage = defineSettings("chatList", {
  /** サイドバーのチャットのまとめ方（none = まとめない / group = グループ別 / worktree = 作業場所別 / taskState = タスクの状態別。初めはまとめない）。前の値 task（タスク別）は taskState と読む */
  sections: choice(["none", "group", "worktree", "taskState"], "none", { renamed: { task: "taskState" } }),
  /** チャットの並び順（recent = 最近動いた順 / status = 状態順 / manual = 手動） */
  order: choice(["recent", "status", "manual"], "recent"),
  /** 状態ごとの一覧（⌘⇧A と見出しの組の下の一覧）のまとめ方（none = まとめない / project = プロジェクト別 / task = タスク別。初めはまとめない） */
  activeChatsGrouping: choice(ACTIVE_CHATS_GROUPINGS, "none"),
});
