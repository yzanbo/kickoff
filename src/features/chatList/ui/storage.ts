// chatList の画面の保存（キーは kickoff:chatList:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { choice, defineSettings, flag } from "@/foundation/ui/storage";
import { STATE_CHATS_GROUPINGS } from "./stateChatsGrouping";

export const storage = defineSettings("chatList", {
  /** プロジェクトのカードを 1 行で出すか（名前だけにして、チャット数の行を隠す） */
  projectCompact: flag(),
  /** チャットのまとめ方（none = まとめない / group = グループ別 / worktree = 作業場所別 / task = タスク別。初めはまとめない） */
  sections: choice(["none", "group", "worktree", "task"], "none"),
  /** チャットの並び順（recent = 最近動いた順 / status = 状態順 / manual = 手動） */
  order: choice(["recent", "status", "manual"], "recent"),
  /** チャットを 1 行で出すか（2 行目のブランチを隠す） */
  compact: flag(true),
  /** サイドバーにアーカイブ済みのチャットを出すか（パネルのタブは chatPanel:show-archived で別。ボードのアーカイブの絞り込み（board の見え方）とは連動しない。初めは隠す） */
  showArchived: flag(false),
  /** グループ別・作業場所別のまとまりの見出しに色を付けるか（タスク別は付けない）（パネルのタブのまとまりと同じ色。初めは付ける。features/chatList/bucketHues.ts） */
  bucketColors: flag(true),
  /** すべてのプロジェクトの状態ごとのチャット（AllStateChats）と ⌘⇧A のまとめ方（state = 状態ごと / project = プロジェクトごと。初めはいまの状態ごと） */
  stateChatsGrouping: choice(STATE_CHATS_GROUPINGS, "state"),
});
