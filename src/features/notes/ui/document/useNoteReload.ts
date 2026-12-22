import { useEffect, useEffectEvent, useState, type RefObject } from "react";
import type { NoteEditorHandle } from "./NoteEditor";

/**
 * 開いているノートを読み直したとき、編集の部品に新しい中身を入れる。
 * - 書きかけがなく、ほかで変わった（revision が増えた）: 部品はそのままで、変わった所だけを差し替える（読んでいた位置が先頭に戻らない）
 * - 書きかけを捨てて読み直す（reload。conflict の案内から）: rebuilt が増えるので、key に入れて作り直す（捨てた書きかけを ⌘Z で戻さない）
 * 部品がまだない・外れているときは何もしない（次に作るとき、いまの中身から始まる）
 */
export function useNoteReload(doc: { revision: number; text(): string | null; reload(): Promise<void> }, editor: RefObject<NoteEditorHandle | null>) {
  const [rebuilt, setRebuilt] = useState(0);
  const show = useEffectEvent(() => {
    const text = doc.text();
    if (text !== null) editor.current?.replaceInPlace(text);
  });
  useEffect(() => show(), [doc.revision]);
  const reload = async () => {
    await doc.reload();
    setRebuilt((n) => n + 1);
  };
  return { rebuilt, reload };
}
