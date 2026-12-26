import { useState } from "react";
import { useTimeout } from "@/foundation/ui/hooks/useTimeout";
import { reportFailure } from "./ask";

/** コピーしたことを見せておく時間 */
const COPIED_MS = 1500;

/**
 * コピーして、しばらく「コピーしました」を見せる（copied が true の間）。copy にはクリップボードに書く処理を渡す。
 * 失敗はお知らせで出す。見せている間に外した・またコピーしたら、前のタイマーは消す
 */
export function useCopied(): { copied: boolean; copy: (write: () => Promise<void>) => void } {
  // 見せている回（0 は見せていない）。続けてコピーしたら、初めから数え直す
  const [shown, setShown] = useState(0);
  useTimeout(() => setShown(0), shown > 0 ? COPIED_MS : null, shown);
  return { copied: shown > 0, copy: (write) => void write().then(() => setShown((n) => n + 1), reportFailure("コピーできませんでした")) };
}
