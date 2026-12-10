import type { SettingValue } from "@/foundation/ui/storage";
import { storage } from "./storage";

/**
 * チャットのまとめ方（none = まとめない / group = グループ別 / worktree = 作業場所別 / task = タスク別）。
 * サイドバーのチャット一覧と右のパネルのタブの列で共通（どちらも「チャットのまとめ方」。覚えるのは別々）
 */
export type ChatGrouping = SettingValue<typeof storage.settings.sections>;
export const CHAT_GROUPINGS = storage.settings.sections.choices;
export const CHAT_GROUPING_LABELS: Record<ChatGrouping, string> = { none: "まとめない", group: "グループ別", worktree: "作業場所別", task: "タスク別" };

/** まとまりの見出し（タブの列ならまとまりのチップ）が見せる、チャットの項目（グループ・作業場所（ブランチ）・タスクの番号と状態） */
export type HeadShownField = Exclude<ChatGrouping, "none">;

/**
 * まとめ方 → まとまりの見出しが見せる項目（まとめないなら null）。サイドバーの行とタブは、まとまりの中ではこれを重ねて出さない
 * （どの行・タブに当てるかは使う側: まとまりの外の行・見出しと違うタスクの子の行には当てない）
 */
export const headShownField = (grouping: ChatGrouping): HeadShownField | null => (grouping === "none" ? null : grouping);
