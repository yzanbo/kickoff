import type { EditorView, KeyBinding } from "@codemirror/view";
import { matchKeyOf, type KeyEntry } from "@/foundation/ui/commands";

/**
 * キーの登録の一覧の項目を、CodeMirror の keymap の項目にする（キーの名前で登録せず、押すたびにいまのキーで判定する）。
 * CodeMirror は any の項目を、同じ keymap の並びの位置で、キーの名前で登録した項目と同じ順に呼ぶ。
 * run が false なら次の項目へ渡す（preventDefault なら、run が false でもキーを使い切る。キーの名前の preventDefault と同じ）
 */
export function entryBinding(entry: KeyEntry, run: (view: EditorView) => boolean, { preventDefault = false }: { preventDefault?: boolean } = {}): KeyBinding {
  return { any: (view, e) => matchKeyOf(e, entry) && (run(view) || preventDefault) };
}
