// ファイルのエディタ（Monaco）の既定のキーを、ショートカットの一覧の下に載せる行にする（settings の拡張点 editorKeyLists に contributes.ts が入れ、節を開いたときに読み込む）。
// Monaco は既定のキーの一覧を配らないので、読み込んだ Monaco の中の登録簿から読む（Monaco を上げたら、monacoInternals.d.ts の型と合うか見る）
// 日本語の名前を引くため、Monaco の日本語の文言を先に読む入口（monacoEditor.ts）を通す
import "./monacoEditor";
import { KeybindingsRegistry } from "monaco-editor/esm/vs/platform/keybinding/common/keybindingsRegistry.js";
import { EditorExtensionsRegistry } from "monaco-editor/esm/vs/editor/browser/editorExtensions.js";
import { CommandsRegistry } from "monaco-editor/esm/vs/platform/commands/common/commands.js";
import { KeyCodeUtils } from "monaco-editor/esm/vs/base/common/keyCodes.js";
import type { EditorKeyRow } from "@/features/settings/ui";
import { MONACO_COMMAND_NAMES } from "./monacoKeyNames";
import { comboOfMonacoChords } from "./monacoKeys";

/** コマンドの名前（エディタの操作の名前 → 名前の表 → コマンドの説明 → id の順。操作の名前は日本語の文言から引かれ、説明は英語のままのものがあるので表を先に見る） */
function titleOf(id: string, labels: ReadonlyMap<string, string>): string {
  const description = CommandsRegistry.getCommand(id)?.metadata?.description;
  const text = typeof description === "string" ? description : description?.value;
  return labels.get(id) ?? MONACO_COMMAND_NAMES[id] ?? (text || null) ?? id;
}

/** Monaco の既定のキーを、コマンドごとの行にする（ほかのキーを外す指定（"-" で始まる）・書き方に直せないキーは省く。並びは Monaco の登録の順） */
export function monacoKeyRows(): EditorKeyRow[] {
  const labels = new Map(EditorExtensionsRegistry.getEditorActions().map((action) => [action.id, action.label]));
  const keysById = new Map<string, string[]>();
  for (const item of KeybindingsRegistry.getDefaultKeybindings()) {
    if (!item.command || item.command.startsWith("-") || !item.keybinding) continue;
    const combo = comboOfMonacoChords(item.keybinding.chords.map((chord) => ({ ...chord, name: KeyCodeUtils.toString(chord.keyCode) })));
    if (combo === null) continue;
    const keys = keysById.get(item.command) ?? [];
    if (!keys.includes(combo)) keys.push(combo);
    keysById.set(item.command, keys);
  }
  return [...keysById].map(([id, keys]) => ({ id, title: titleOf(id, labels), keys }));
}
