// browser のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf で読む）。
// ブラウザのタブの中では、ふつうのブラウザと同じキー（⌘L・⌘[ ⌘]・⌘T）が、同じキーのどこでも効く操作（チャット欄へ・前の画面・次の画面・新しいチャット）より先に動く。
// ⌘R（いま見ているものを取り直す）・⌥⌘I（開発者ツール）は殻のどこでも効くキーで、ブラウザのタブにピントがあれば、このタブが受ける（useBrowserKeys.ts）
import { localKey } from "@/foundation/ui/commands";

/** どれも、ブラウザのタブ（ページ・URL の欄・ツールバー）にピントがあるとき。ページの中で押したキーは、ページが使わなければアプリのメニューから戻ってくる */
export const browserKeys = {
  focusAddress: localKey({ id: "browser.focusAddress", title: "URL の欄にピントを移す", keys: "mod+l", where: "ブラウザのタブ" }),
  back: localKey({ id: "browser.back", title: "前のページ", keys: "mod+[", where: "ブラウザのタブ" }),
  forward: localKey({ id: "browser.forward", title: "次のページ", keys: "mod+]", where: "ブラウザのタブ" }),
  newTab: localKey({ id: "browser.newTab", title: "新しいブラウザのタブを開く", keys: "mod+t", where: "ブラウザのタブ" }),
  hardReload: localKey({ id: "browser.hardReload", title: "キャッシュを使わずにページを読み込み直す", keys: "shift+mod+r", where: "ブラウザのタブ" }),
};
