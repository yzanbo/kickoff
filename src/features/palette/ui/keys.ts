// palette のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。⌘K の入力欄が matchKeyOf で読む）。
// 候補を移る・決めるキー（↑↓・Enter）は土台の pickerKeys、ピルを回すキーは paletteFilterKeys
import { localKey } from "@/foundation/ui/commands";

export const paletteKeys = {
  /** ⌘K の入力欄で: 選んでいる行を別ウィンドウで開く（⌘クリックと同じ意味。別ウィンドウで開けない行では Enter と同じ） */
  openInWindow: localKey({ id: "palette.openInWindow", title: "選んでいる行を別ウィンドウで開く", keys: "mod+Enter", where: "探すダイアログ" }),
};
