import { useEffect, useEffectEvent, useRef, useState } from "react";
import { DRAWIO_EXPORT_MESSAGE, DRAWIO_SAVED_MESSAGE, drawioEditorEvent, drawioLoadMessage, drawioReplaceMessage } from "@shared/foundation/drawioEditor";
import { sameDrawioContent } from "@shared/foundation/drawioContent";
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
  /** 直した（中身は draw.io が書き出した、縮めない XML。直したものを元に戻したときは、読み込んだときの中身） */
  onChange(xml: string): void;
  /** 枠の中の ⌘S（直した中身を onChange で渡してから呼ぶ） */
  onSave(): void;
}

/**
 * draw.io の閉じた枠（@shared/foundation/drawioEditor.ts）とのやり取り。起動の知らせ（init）で中身を読み込ませ、初めて読み込めた（load）まで loading。
 * 直した（autosave）・⌘S（save）は文書へ渡す。知らせは、この枠のウィンドウから届いたものだけを読む。
 * 文書が読み直したら（revision）、枠を作り直さずに差し替える（見ているページ・拡大・位置を保つ。読み込み中の表示も出さない）。
 * ただし、この枠で直したものが文書から消えた（書きかけを捨てて読み直した）ときは、違いを当てる元が合わないので読み込み直す。
 * 書きかけかは、文字でなく draw.io が書き出した図どうしで比べる（base。AI などが書いた図は、draw.io が書き出すと字下げ・属性の並びが変わり、
 * ページを切り替えただけでも直した知らせが届くため）。
 * 枠へ送る先は "*"（枠は不透明な出どころで、名前で指せない。枠がほかのページへ移ることはメインの守りが止める）
 */
export function useDrawioEditor({ source, revision, dark, editing, dirty, onChange, onSave }: DrawioEditorOptions) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [loading, setLoading] = useState(true);
  // 図を読み込んだ（それまでの読み直しは、読み込むときの source() に入る）・枠に出している中身の番号・文書の最新の番号
  const ready = useRef(false);
  const shown = useRef(revision);
  const latest = useRef(revision);
  // 読み込ませて load の知らせを待っている・差し替えの答えを待っている（その間に届く autosave は差し替えで書き出したもので、直したものではないので受けない。答えより先に届く）
  const loadPending = useRef(false);
  const replacing = useRef(false);
  // 読み込み・差し替えのあとでこの枠で直した（保存したら下ろす）と、最後に文書へ渡した中身
  const edited = useRef(false);
  const lastXml = useRef<string | null>(null);
  // 書きかけかを比べる基準: 読み込み・差し替え・保存の直後の文書の中身（text）と、そのとき draw.io が書き出した XML（xml）。
  // 直した知らせの XML が xml と同じ図なら（ページを切り替えただけ・元に戻した）、書きかけにせず、文書も text のままにする（draw.io の形に書き直さない）
  const base = useRef<{ text: string; xml: string } | null>(null);
  // 枠に最後に読み込ませた・差し替えた文書の中身と、基準の書き出しを頼んで答えを待っているか（答えより先に直した知らせが届いたら、答えは直したあとの中身なので使わない）
  const shownText = useRef("");
  const exporting = useRef(false);
  const post = (message: string) => frameRef.current?.contentWindow?.postMessage(message, "*");
  const forget = (text: string) => {
    shownText.current = text;
    base.current = null;
    exporting.current = false;
  };
  const load = () => {
    shown.current = latest.current;
    loadPending.current = true;
    replacing.current = false;
    edited.current = false;
    forget(source());
    post(drawioLoadMessage({ xml: shownText.current, dark, readOnly: !editing }));
  };
  /** 文書が読み直していれば、枠の中身を合わせる（読み込み中・差し替え中は、終わってから） */
  const sync = () => {
    if (!ready.current || loadPending.current || replacing.current || shown.current === latest.current) return;
    if (edited.current) return load();
    shown.current = latest.current;
    replacing.current = true;
    forget(source());
    post(drawioReplaceMessage(shownText.current));
  };
  const setBase = (xml: string | null) => {
    base.current = editing && xml !== null ? { text: shownText.current, xml } : null;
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
      loadPending.current = false;
      sync();
      // 読み込んだ中身のままなら、基準を書き出させる（差し替え・読み込み直しを始めたら、その答えのあとで）
      if (editing && !replacing.current && !loadPending.current) {
        exporting.current = true;
        post(DRAWIO_EXPORT_MESSAGE);
      }
      return;
    }
    if (event.type === "exported") {
      if (exporting.current) setBase(event.xml);
      exporting.current = false;
      return;
    }
    if (event.type === "replaced") {
      replacing.current = false;
      if (!event.ok) return load();
      setBase(event.xml);
      return sync();
    }
    if (!editing || replacing.current) return;
    exporting.current = false;
    const original = base.current;
    if (original && sameDrawioContent(event.xml, original.xml)) {
      edited.current = false;
      lastXml.current = original.text;
      if (source() !== original.text) onChange(original.text);
    } else {
      edited.current = true;
      lastXml.current = event.xml;
      onChange(event.xml);
    }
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
    // 書きかけがなくなった: 直したものを保存した（文書の中身 = 最後に渡した中身）なら draw.io の「変更あり」を下ろし、保存した中身を基準にする。
    // 書きかけを捨てた（文書が保存した中身に戻った）なら、枠に残っている直したものを読み込み直して消す
    if (edited.current && source() !== lastXml.current) return load();
    if (edited.current && lastXml.current !== null) {
      shownText.current = lastXml.current;
      setBase(lastXml.current);
    }
    edited.current = false;
    post(DRAWIO_SAVED_MESSAGE);
  });
  useEffect(() => documentChanged(), [revision, dirty]);
  return { frameRef, loading };
}
