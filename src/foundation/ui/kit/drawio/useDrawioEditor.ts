import { useEffect, useEffectEvent, useRef, useState } from "react";
import { DRAWIO_SAVED_MESSAGE, drawioEditorEvent, drawioLoadMessage, drawioReplaceMessage } from "@shared/foundation/drawioEditor";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";

export interface DrawioEditorOptions {
  /** いまの中身（起動したとき・読み直したときに読む。描き直しの合図にはしない） */
  source: () => string;
  /** 文書が中身を読み直した番号（変わったら、枠を作り直さずに source() へ差し替える） */
  revision: number;
  dark: boolean;
  /** 編集画面で開く（false = 帯のない見るだけの図。直した知らせを受けない） */
  editing: boolean;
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
 * draw.io の閉じた枠（@shared/foundation/drawioEditor.ts）とのやり取り。起動の知らせ（init）で中身を読み込ませ、初めて読み込めた（load）まで loading。
 * 直した（autosave）・⌘S（save）は文書へ渡す。知らせは、この枠のウィンドウから届いたものだけを読む。
 * 文書が読み直したら（revision）、枠を作り直さずに差し替える（見ているページ・拡大・位置を保つ。読み込み中の表示も出さない）。
 * ただし、この枠で直したものが文書から消えた（書きかけを捨てて読み直した）ときは、違いを当てる元が合わないので読み込み直す。
 * 枠へ送る先は "*"（枠は不透明な出どころで、名前で指せない。枠がほかのページへ移ることはメインの守りが止める）
 */
export function useDrawioEditor({ source, revision, dark, editing, dirty, onChange, onSave }: DrawioEditorOptions) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [loading, setLoading] = useState(true);
  // 図を読み込んだ（それまでの読み直しは、読み込むときの source() に入る）・枠に出している中身の番号・文書の最新の番号
  const ready = useRef(false);
  const shown = useRef(revision);
  const latest = useRef(revision);
  // 差し替えの答えを待っている（その間に届く autosave は差し替えで書き出したもので、直したものではないので受けない。答えより先に届く）
  const replacing = useRef(false);
  // 読み込み・差し替えのあとでこの枠で直した（保存したら下ろす）と、最後に文書へ渡した中身
  const edited = useRef(false);
  const lastXml = useRef<string | null>(null);
  const post = (message: string) => frameRef.current?.contentWindow?.postMessage(message, "*");
  const load = () => {
    shown.current = latest.current;
    replacing.current = false;
    edited.current = false;
    post(drawioLoadMessage({ xml: source(), dark, readOnly: !editing }));
  };
  /** 文書が読み直していれば、枠の中身を合わせる（読み込み中・差し替え中は、終わってから） */
  const sync = () => {
    if (!ready.current || replacing.current || shown.current === latest.current) return;
    if (edited.current) return load();
    shown.current = latest.current;
    replacing.current = true;
    post(drawioReplaceMessage(source()));
  };
  useWindowEvent("message", (e) => {
    const frame = frameRef.current?.contentWindow;
    if (!frame || e.source !== frame) return;
    const event = drawioEditorEvent(e.data);
    if (event === null) return;
    if (event.type === "init") return load();
    if (event.type === "load") {
      setLoading(false);
      ready.current = true;
      return sync();
    }
    if (event.type === "replaced") {
      replacing.current = false;
      return event.ok ? sync() : load();
    }
    if (!editing || replacing.current) return;
    edited.current = true;
    lastXml.current = event.xml;
    onChange(event.xml);
    if (event.type === "save") onSave();
  });
  const wasDirty = useRef(dirty);
  const documentChanged = useEffectEvent(() => {
    const was = wasDirty.current;
    wasDirty.current = dirty;
    latest.current = revision;
    if (!ready.current) return;
    if (shown.current !== revision) return sync();
    if (!was || dirty) return;
    // 書きかけがなくなった: 直したものを保存した（文書の中身 = 最後に渡した中身）なら draw.io の「変更あり」を下ろし、
    // 書きかけを捨てた（文書が保存した中身に戻った）なら、枠に残っている直したものを読み込み直して消す
    if (edited.current && source() !== lastXml.current) return load();
    edited.current = false;
    post(DRAWIO_SAVED_MESSAGE);
  });
  useEffect(() => documentChanged(), [revision, dirty]);
  return { frameRef, loading };
}
