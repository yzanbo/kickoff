import { useEffect, useRef, useState } from "react";
import { DRAWIO_SAVED_MESSAGE, drawioEditorEvent, drawioLoadMessage } from "@shared/foundation/drawioEditor";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";

export interface DrawioEditorOptions {
  /** いまの中身（編集画面が起動したときに読む。描き直しの合図にはしない） */
  source: () => string;
  dark: boolean;
  /** 見るだけ（直した知らせを受けない） */
  readOnly: boolean;
  /** 枠の名前（読み上げ） */
  title: string;
  /** 文書に保存していない書きかけがあるか（あり → なしに変わったら、draw.io の「変更あり」を下ろす） */
  dirty: boolean;
  /** 直した（中身は draw.io が書き出した、縮めない XML） */
  onChange(xml: string): void;
  /** 枠の中の ⌘S（直した中身を onChange で渡してから呼ぶ） */
  onSave(): void;
}

/**
 * draw.io の編集画面の閉じた枠（@shared/foundation/drawioEditor.ts）とのやり取り。起動の知らせ（init）で中身を読み込ませ、
 * 読み込めた（load）まで loading。直した（autosave）・⌘S（save）は文書へ渡す。知らせは、この枠のウィンドウから届いたものだけを読む。
 * 枠へ送る先は "*"（枠は不透明な出どころで、名前で指せない。枠がほかのページへ移ることはメインの守りが止める）
 */
export function useDrawioEditor({ source, dark, readOnly, dirty, onChange, onSave }: DrawioEditorOptions) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [loading, setLoading] = useState(true);
  const post = (message: string) => frameRef.current?.contentWindow?.postMessage(message, "*");
  useWindowEvent("message", (e) => {
    const frame = frameRef.current?.contentWindow;
    if (!frame || e.source !== frame) return;
    const event = drawioEditorEvent(e.data);
    if (event === null) return;
    if (event.type === "init") post(drawioLoadMessage({ xml: source(), dark, readOnly }));
    else if (event.type === "load") setLoading(false);
    else if (readOnly) return;
    else if (event.type === "change") onChange(event.xml);
    else {
      onChange(event.xml);
      onSave();
    }
  });
  // 保存した・書きかけを捨てた（どこからでも）ら、draw.io の「変更あり」を下ろす
  const wasDirty = useRef(dirty);
  useEffect(() => {
    if (wasDirty.current && !dirty) post(DRAWIO_SAVED_MESSAGE);
    wasDirty.current = dirty;
  }, [dirty]);
  return { frameRef, loading };
}
