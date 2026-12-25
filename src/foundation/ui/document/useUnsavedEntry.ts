// 開いている文書を未保存の登録簿に出す hook（登録簿そのものは ./unsaved.ts）
import { useEffect } from "react";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { notifyUnsavedChange, registerUnsaved, type UnsavedEntry } from "./unsaved";

// 登録し直すかの見分け: 関数は、あるかないかだけを見る（中身は latest がいつも最新を呼ぶ）。項目の名前は並べない（増えても直さずに済むように）
const shapeOf = (entry: UnsavedEntry): string => JSON.stringify(entry, (_, value: unknown) => (typeof value === "function" ? "関数" : value));

// entryOf: 登録するものを作る（null を返す間は登録しない。描くたびに呼ぶので、ref は返す関数の中でだけ読む） / dirty: 書きかけがあるか（変わったら、タブの「●」などに知らせる）
export function useUnsavedEntry(entryOf: () => UnsavedEntry | null, dirty: boolean): void {
  const entry = entryOf();
  const latest = useLatest(entry);
  const shape = entry && shapeOf(entry);
  useEffect(() => {
    const first = latest.current;
    if (shape === null || first === null) return;
    const call = (name: keyof UnsavedEntry) => (...args: unknown[]) => ((latest.current ?? first)[name] as ((...a: unknown[]) => unknown) | undefined)?.(...args);
    const live = Object.entries(first).map(([name, value]) => [name, typeof value === "function" ? call(name as keyof UnsavedEntry) : value]);
    return registerUnsaved(Object.fromEntries(live) as UnsavedEntry);
  }, [shape]);
  useEffect(() => notifyUnsavedChange(), [dirty]);
}
