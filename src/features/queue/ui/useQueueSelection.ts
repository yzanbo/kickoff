import type { QueuedMessage } from "@shared/chat/types";
import { useMultiSelect } from "@/foundation/ui/hooks/useMultiSelect";
import { matchKeyOf } from "@/foundation/ui/commands";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { overlayOpen } from "@/foundation/ui/lib/overlays";
import { queueKeys } from "./keys";

/**
 * 送信待ちの行の複数選択（決まりは useMultiSelect: ⌘ / Ctrl ＋クリックで 1 件ずつ、Shift ＋クリックで範囲を足す。範囲は列の順）。
 * 選んだものだけ、まとめて送る・消す・移す。列から消えた指示は外す。選ぶのをやめるキー（queue.clearSelection。既定 Esc）でやめる（パネルを閉じるキーより先に受け取る）
 */
export function useQueueSelection(queue: QueuedMessage[]) {
  const ids = queue.map((m) => m.id);
  const select = useMultiSelect(ids, () => ids);
  const { selected } = select;
  // 選ぶのをやめるキーでやめる（パネルを閉じるキーより先に受け取る）
  useWindowEvent(
    "keydown",
    (e) => {
      // メニュー・ダイアログが開いているときは、そちらを閉じるキーに任せる
      if (!matchKeyOf(e, queueKeys.clearSelection) || overlayOpen()) return;
      e.stopPropagation();
      select.clear();
    },
    selected.length > 0,
    true,
  );
  return {
    selected,
    /** 行のクリック（修飾キーがなければ、選んでいるものをやめるだけ） */
    selectRow: (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }, id: string) => void select.click(e, id),
    clearSelection: select.clear,
  };
}
