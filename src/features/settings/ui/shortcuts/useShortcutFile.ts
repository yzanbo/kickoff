// 「ショートカット」の欄の書き出し・読み込み（状態と操作）。書き出すは変えたキーだけの JSON をアプリの中で保存し（置き場は Mac の保存のダイアログで選ぶ）、
// 読み込むは選んだファイルから変わるキーと読み込めない行を決め、確かめてから 1 回の保存で置き換える。
// 置き換えた結果と「元に戻す」は、次にキーが変わるまで欄に出す（そのあとに戻すと、あとで変えたキーまで戻してしまうため）
import { useRef, useState } from "react";
import { commands, readKeyOverrides, setKeysOf, type KeyChange, type KeyOverrides } from "@/foundation/ui/commands";
import { confirm } from "@/foundation/ui/kit/ask";
import { downloadText } from "@/foundation/ui/lib/download";
import { askShortcutImport } from "./ShortcutImportDialog";
import { importPlanOf, readShortcutsFile, SHORTCUTS_FILE_MAX_BYTES, SHORTCUTS_FILE_NAME, shortcutsFileText } from "./shortcutFileModel";

/** 置き換えた結果（undo は置き換える前のキー。after は置き換えた直後の変えたキーで、ここから変わったら結果を出さない） */
interface ImportResult {
  message: string;
  undo: KeyChange[];
  after: string;
}

/** overrides はいまの変えたキー（useKeyOverrides。結果を出し続けるかを見る）。onReplaced は置き換えたあと（行の下の前の知らせを消す） */
export function useShortcutFile(overrides: KeyOverrides, onReplaced: () => void) {
  const input = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const exportFile = () => downloadText(SHORTCUTS_FILE_NAME, shortcutsFileText(commands.items(), readKeyOverrides(), new Date().toISOString()), "application/json");

  const importFile = async (file: File | undefined) => {
    // 同じファイルを続けて選んでも選んだ知らせが届くように、すぐ欄を空にする
    if (input.current) input.current.value = "";
    if (!file) return;
    const read = file.size > SHORTCUTS_FILE_MAX_BYTES ? ({ ok: false, error: `${SHORTCUTS_FILE_MAX_BYTES / 1024 / 1024} MB より大きいファイルは読み込めません（書き出したファイルは数 KB です）。` } as const) : readShortcutsFile(await file.text());
    if (!read.ok) {
      await confirm({ title: `「${file.name}」は読み込めません`, message: read.error, hideCancel: true });
      return;
    }
    const plan = importPlanOf(read.rows, commands.items(), readKeyOverrides());
    if (!(await askShortcutImport(file.name, plan))) return;
    setKeysOf(plan.changes.map((change) => ({ entry: change.entry, keys: change.after })));
    onReplaced();
    const skipped = plan.skipped.length > 0 ? `（読み込めない ${plan.skipped.length} 行は飛ばしました）` : "";
    setResult({
      message: `「${file.name}」から ${plan.changes.length} 件のキーを読み込みました${skipped}。`,
      undo: plan.changes.map((change) => ({ entry: change.entry, keys: change.before })),
      after: JSON.stringify(readKeyOverrides()),
    });
  };

  const undo = () => {
    if (result) setKeysOf(result.undo);
    setResult(null);
  };

  return {
    input,
    exportFile,
    openPicker: () => input.current?.click(),
    importFile,
    /** 置き換えた結果（キーがそこから変わったら null） */
    result: result && JSON.stringify(overrides) === result.after ? result.message : null,
    undo,
  };
}
