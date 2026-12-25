import type { SettingValue } from "@/foundation/ui/storage";
import { storage } from "./storage";

/** サイドバーのチャット一覧のまとめ方（none = まとめない / group = グループ別 / worktree = 作業場所別 / taskState = タスクの状態別） */
export type SidebarGrouping = SettingValue<typeof storage.settings.sections>;
export const SIDEBAR_GROUPINGS = storage.settings.sections.choices;

/**
 * チャットのまとめ方（サイドバーのものと、右のパネルのタブの列だけの task = タスク別）。名前は 1 つの表で、選べるものは画面ごと
 * （サイドバーは SIDEBAR_GROUPINGS、タブは chatPanel の TAB_GROUPINGS。覚えるのも別々）
 */
export type ChatGrouping = SidebarGrouping | "task";
export const CHAT_GROUPING_LABELS: Record<ChatGrouping, string> = { none: "まとめない", group: "グループ別", worktree: "作業場所別", task: "タスク別", taskState: "タスクの状態別" };

/** まとまりの見出し（タブの列ならまとまりのチップ）が見せる、チャットの項目（グループ・作業場所（ブランチ）・タスクの番号と状態） */
export type HeadShownField<G extends ChatGrouping = ChatGrouping> = Exclude<G, "none" | "taskState">;

/**
 * まとめ方 → まとまりの見出しが見せる項目（ないなら null。タスクの状態別の見出しは大きな分けだけなので、番号と状態は行に残す）。サイドバーの行とタブは、
 * まとまりの中ではこれを重ねて出さない（どの行・タブに当てるかは使う側: まとまりの外の行には当てない）
 */
export const headShownField = <G extends ChatGrouping>(grouping: G): HeadShownField<G> | null => (grouping === "none" || grouping === "taskState" ? null : (grouping as HeadShownField<G>));
