// browser のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf で読む）。
// ⌘R（いま見ているものを取り直す）・⌥⌘I（開発者ツール）は殻のどこでも効くキーで、ブラウザのタブにピントがあれば、このタブが受ける（useBrowserKeys.ts）
import { localKey } from "@/foundation/ui/commands";

export const browserKeys = {
  /** ブラウザのタブ（ページ・URL の欄・ツールバー）にピントがあるとき。ページの中で押したキーはアプリのメニューから届く */
  hardReload: localKey({ id: "browser.hardReload", title: "キャッシュを使わずにページを読み込み直す", keys: "shift+mod+r", where: "ブラウザのタブ" }),
};
