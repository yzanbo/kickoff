// childChats のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）。
// 流れのカードを開くキーは、一覧の物と同じ itemKeys を読む（名前を変えられない物なので、名前を変えるキーでも開く）
import { fixedKey, localKey } from "@/foundation/ui/commands";

export const childChatsKeys = {
  /** 親の流れの中の子チャットのカードの上の 2 行にピントがあるとき（畳んだカードは広げるだけ。⌘ を押しながら押すのと同じ） */
  openCardInWindow: localKey({ id: "childChats.openCardInWindow", title: "子チャットを別ウィンドウで開く", keys: "mod+Enter", where: "子チャットのカード", typing: false }),
  /** タブの名前の後ろの子チャットの印にピントがあるとき（押すのと同じ。タブを選ぶ・名前を変えるには渡さない） */
  toggleTabList: localKey({ id: "childChats.toggleTabList", title: "タブの子チャットの一覧を開く・閉じる", keys: ["Enter", " "], where: "タブの子チャットの印", typing: false }),
  /** 親の流れの中の子チャットのカードを押すとき（openCardInWindow のキーと同じ）。クリックと一緒の操作で、見るだけ */
  openCardInWindowByClick: fixedKey({ id: "childChats.openCardInWindowByClick", title: "子チャットを別ウィンドウで開く", keys: "mod+click", where: "子チャットのカード" }),
};
