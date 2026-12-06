// git のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）。
// 変更の一覧の行にピントがあるときの名前の変更は、一覧の物の名前を変えるキー（itemKeys.rename）を読む。Git の操作のポップオーバーは候補の一覧のキー（pickerKeys）
import { localKey } from "@/foundation/ui/commands";

export const gitKeys = {
  /** 「変更」の上のコミットのメッセージの欄で（Enter は改行。見出しの ✓ と同じで、ステージしたものがなければ、すべてステージしてコミットするか確かめる） */
  commit: localKey({ id: "git.commit", title: "コミットする", keys: "mod+Enter", where: "コミットのメッセージ" }),
  /** 「変更」の一覧で、⌘ / Shift ＋クリックで行をいくつか選んでいるとき（ピントが一覧の中にあるとき） */
  clearSelection: localKey({ id: "git.clearSelection", title: "変更の行を選ぶのをやめる", keys: "Escape", where: "変更の一覧", typing: false }),
};
