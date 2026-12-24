import { commandHandler } from "@/foundation/ui/commands";

/** Esc で選ぶのをやめる（コマンド chatList.clearSelection が呼ぶ。SelectionBar が選んでいる間だけ置く。選んでいる欄すべて） */
export const selectionClears = commandHandler();

/**
 * 行・カードのキーでまとめて操作したとき、済んだもの（ids）を選んだものから外す（chatItemProps が呼ぶ。行・カードが受け取るのは選んだ ID だけで、選択そのものは
 * 持たないため。SelectionBar が出ている間だけ置く。選んでいる欄すべて）
 */
export const selectionSettles = commandHandler<[ids: readonly number[]]>();
