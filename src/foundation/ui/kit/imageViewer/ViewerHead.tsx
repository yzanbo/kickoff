import type { ReactNode } from "react";
import { useCommandKeys } from "@/foundation/ui/commands";
import { CloseButton } from "@/foundation/ui/kit/IconButton";
import { dialogKeys } from "@/foundation/ui/kit/keys";

/** 画像を大きく見るときの見出し（名前・操作のまとまり・閉じる。まとまりの間は区切り線） */
export function ViewerHead({ name, children, onClose }: { name: string; children?: ReactNode; onClose: () => void }) {
  // 画像を大きく見る <dialog> は、ブラウザがダイアログを閉じるキーで閉じる
  const closeKey = useCommandKeys(dialogKeys.close);
  return (
    <div className="image-viewer-head">
      <span className="image-viewer-name" title={name}>
        {name}
      </span>
      {children}
      <span className="image-viewer-close">
        <CloseButton title={closeKey ? `閉じる（${closeKey}）` : "閉じる"} iconSize={16} onClick={onClose} />
      </span>
    </div>
  );
}
