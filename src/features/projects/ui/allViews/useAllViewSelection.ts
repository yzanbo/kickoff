// 「全」の画面で開いているもの（右の中身）を、画面ごとの保存の文に覚える（全 GitHub・全変更・全 DB で同じ決まり）
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import type { Setting } from "@/foundation/ui/storage";

/** 開いているものと保存の文の行き来（読めない文は null） */
export interface AllViewSelectionCodec<T> {
  parse(text: string): T | null;
  format(selection: T): string;
}

/**
 * 覚えた文を読み、live で今も開けるか（しまった・消したプロジェクトのもの・もうないものでないか）を確かめてから返す。
 * 開けないものは覚えた文を残したまま null（読み込みの途中に消さない）。select(null) で閉じる（覚えた文を消す）
 */
export function useAllViewSelection<T>(setting: Setting<string>, codec: AllViewSelectionCodec<T>, live: (selection: T) => boolean) {
  const [text, setText] = useSetting(setting);
  const parsed = codec.parse(text);
  const selected = parsed !== null && live(parsed) ? parsed : null;
  const select = (selection: T | null) => setText(selection === null ? "" : codec.format(selection));
  return [selected, select] as const;
}
