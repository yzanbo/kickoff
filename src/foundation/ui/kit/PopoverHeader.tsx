import type { ReactNode } from "react";
import { useCommandKeys } from "@/foundation/ui/commands";
import { CloseButton, RefreshButton } from "./IconButton";
import { popoverKeys } from "./keys";

/** ポップオーバーの見出し（題名・取り直し・閉じる） */
export function PopoverHeader({
  title,
  refresh,
  onClose,
}: {
  title: ReactNode;
  /** 取り直しのボタン（label は読み上げ、title はマウスを乗せたときの説明） */
  refresh?: { label: string; title: string; busy: boolean; onClick: () => void };
  onClose: () => void;
}) {
  const closeKey = useCommandKeys(popoverKeys.close);
  return (
    <div className="popover-head">
      <span className="popover-title">{title}</span>
      {refresh && <RefreshButton label={refresh.label} title={refresh.title} iconSize={13} busy={refresh.busy} onClick={refresh.onClick} />}
      <CloseButton title={closeKey ? `閉じる（${closeKey}）` : "閉じる"} onClick={onClose} />
    </div>
  );
}
