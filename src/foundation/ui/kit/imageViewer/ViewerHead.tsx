import type { ReactNode } from "react";
import { CloseButton } from "@/foundation/ui/kit/IconButton";
import { dialogKeys } from "@/foundation/ui/kit/keys";

/** 画像を大きく見るときの見出し（名前・操作のまとまり・閉じる。まとまりの間は区切り線） */
export function ViewerHead({ name, children, onClose }: { name: string; children?: ReactNode; onClose: () => void }) {
  return (
    <div className="image-viewer-head">
      <span className="image-viewer-name" title={name}>
        {name}
      </span>
      {children}
      <span className="image-viewer-close">
        {/* 画像を大きく見る <dialog> は、ブラウザがダイアログを閉じるキーで閉じる（説明と読み上げに、そのキーを添える） */}
        <CloseButton command={dialogKeys.close} iconSize={16} onClick={onClose} />
      </span>
    </div>
  );
}
