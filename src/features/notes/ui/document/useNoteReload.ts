import { useEffect, useEffectEvent, type RefObject } from "react";
import type { NoteEditorHandle } from "./NoteEditor";

/**
 * 開いているノートを読み直したとき、編集の部品に新しい中身を入れる。
 * - 書きかけがなく、ほかで変わった（revision が増えた）: 部品はそのままで、変わった所だけを差し替える（読んでいた位置が先頭に戻らない）
 * - 書きかけを捨てた（conflict の案内の読み直し・「保存しない」）: 文書の rebuilt が増えるので、key に入れて作り直す（捨てた書きかけを ⌘Z で戻さない）
 * 部品がまだない・外れているときは何もしない（次に作るとき、いまの中身から始まる）
 */
export function useNoteReload(doc: { revision: number; text(): string | null }, editor: RefObject<NoteEditorHandle | null>): void {
  const show = useEffectEvent(() => {
    const text = doc.text();
    if (text !== null) editor.current?.replaceInPlace(text);
  });
  useEffect(() => show(), [doc.revision]);
}
