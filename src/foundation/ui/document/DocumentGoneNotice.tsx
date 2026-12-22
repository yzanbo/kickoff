import "./DocumentGoneNotice.css";
import type { ReactNode } from "react";
import { copyClipboardText } from "@/foundation/ui/kit/ClipboardItems";

/** 書きかけのまま文書がなくなった（ゴミ箱に入った・外で消された）: もう保存する先がないので、写すか捨てるかを選んでもらう */
export function DocumentGoneNotice({ children, text, onDiscard }: { /** 何がなくなったかの説明 */ children: ReactNode; text(): string; onDiscard(): void }) {
  return (
    <div className="document-gone" role="status">
      <p>{children}</p>
      <div className="document-gone-actions">
        <button className="btn" onClick={() => void copyClipboardText(text())}>
          書いた文をコピー
        </button>
        <button className="btn" onClick={onDiscard}>
          書きかけを捨てる
        </button>
      </div>
    </div>
  );
}
