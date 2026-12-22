import { useEffect, useEffectEvent, useRef } from "react";
import { onCloseRequested } from "@/foundation/ui/lib/desktopApp";
import { closeSelf } from "@/foundation/ui/navigation/popoutDock";
import { confirmLeave } from "./leaveLocal";
import type { UnsavedEntry } from "./unsaved";

/** 別ウィンドウの ✕（メインプロセスが閉じるのを止めて知らせる種類）: filter に当てはまる書きかけを確かめてから閉じる */
export function useCloseCheck(filter: (entry: UnsavedEntry) => boolean): void {
  const askingRef = useRef(false);
  const check = useEffectEvent(() => {
    // 聞いている間にもう 1 度押しても、同じことを重ねて聞かない
    if (askingRef.current) return;
    askingRef.current = true;
    void confirmLeave(filter, { action: "このウィンドウを閉じます。" })
      .then((ok) => ok && closeSelf())
      .finally(() => (askingRef.current = false));
  });
  useEffect(() => onCloseRequested(() => check()), []);
}
