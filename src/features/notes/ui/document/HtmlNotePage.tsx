import "./HtmlNotePage.css";
import { useImperativeHandle, useRef, type KeyboardEvent, type MutableRefObject } from "react";
import { useServerEvent } from "@/foundation/ui/api/events";
import { matchKeyOf } from "@/foundation/ui/commands";
import { documentKeys } from "@/foundation/ui/kit/keys";
import { HtmlFrame } from "@/foundation/ui/document/HtmlFrame";
import { useLinkOpener } from "@/foundation/ui/external/LinkOpenerProvider";
import { noteAssetBase, noteLinkPath, pageMayRead } from "./htmlPage";
import { parentOf } from "@/features/notes/ui/notePaths";
import { areaOrNotes, type NoteArea } from "@shared/notes/areas";

/** 外からページを読む API */
export interface HtmlNotePageHandle {
  /** ページの中で選んでいる文と、その画面の位置（選んでいなければ null） */
  selected: () => { text: string; rect: { left: number; top: number; width: number } } | null;
}

/**
 * HTML のノートをページとして描く（土台の HtmlFrame。ここでは書けない。書くのはソースの表示）。相対パスの CSS・画像はノートのフォルダから読む（<base> をコアのファイルのルートへ向ける）。
 * リンクは中で開かない（ページ内の # は飛ぶ、ノートのフォルダの中は onOpenLink（開く側がノートを開く）、外のサイトは確認してから設定の開き先で開く）。外のサイトへのリンクの右クリックはリンクのメニュー、ほかの右クリックは選んだ文を添えてノートのメニューを開き、保存のキー（documentKeys.save）は保存。⌘F（ページの中を探す）などのどこでも効くキーは殻が受ける（中で押したキーは HtmlFrame が渡し直す）。
 * 選んだ文とその位置は handleRef の selected で読む。ページが読む CSS・画像などのファイルがノートのフォルダで変わったときも描き直す（いつも最新の見た目）。画面の CSP をそのまま受け継ぐので、インターネット上の画像・フォントは読まない
 */
export function HtmlNotePage({
  projectId,
  area,
  path,
  html,
  onContextMenu,
  onSave,
  onOpenLink,
  handleRef,
}: {
  projectId: number;
  area: NoteArea;
  path: string;
  html: string;
  onContextMenu: (at: { x: number; y: number }, selected: string) => void;
  onSave: () => void;
  /** ノートのフォルダの中へのリンクを押した（ノートのフォルダからの相対パス） */
  onOpenLink: (path: string) => void;
  handleRef?: MutableRefObject<HtmlNotePageHandle | null>;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const link = useLinkOpener();

  // ノートのフォルダのほかのファイル（ページが読む CSS・画像など）が変わったら、描き直して読み直す（ファイルのルートは no-cache なので、変わったものを取り直す）。
  // ほかの Markdown のノートの保存では読み直さない。このノート自体の変更は、読み直した中身が html で届いて描き直す
  useServerEvent("notes", (e) => {
    if (e.project_id === projectId && areaOrNotes(e.area) === area && e.path !== path && pageMayRead(e.path)) frame.current?.contentWindow?.location.reload();
  });

  const openLink = (url: string, e: { metaKey: boolean; ctrlKey: boolean }) => {
    // ノートのフォルダの中（相対パスのリンク。<base> でコアのファイルのルートに解決される）は、開く側に渡す
    const inNotes = noteLinkPath(url, noteAssetBase(location.origin, projectId, area, ""));
    if (inNotes) onOpenLink(inNotes);
    // 外のサイト（http・https）は、本文のリンクと同じ確認を通して設定の開き先で開く。この画面のほかの URL・mailto: などは開かない
    else link.openPage(url, e);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!matchKeyOf(e, documentKeys.save)) return;
    e.preventDefault();
    onSave();
  };

  // 外から読む API（描く中で ref に書かない）
  useImperativeHandle(handleRef, () => ({
    selected: () => {
      const el = frame.current;
      const selection = el?.contentWindow?.getSelection();
      const text = selection?.toString().trim();
      // ページにピントがあるときだけ（ほかの所で選び直したあとに、ページに残った選択で出さない）
      if (!el || document.activeElement !== el || !selection || !text || selection.rangeCount === 0) return null;
      const box = selection.getRangeAt(0).getBoundingClientRect();
      const offset = el.getBoundingClientRect();
      return { text, rect: { left: offset.left + box.left, top: offset.top + box.top, width: box.width } };
    },
  }));

  return (
    <HtmlFrame
      frameRef={frame}
      className="note-html-page"
      title="ノートのページ"
      html={html}
      base={noteAssetBase(location.origin, projectId, area, parentOf(path))}
      onLink={openLink}
      onLinkMenu={link.pageMenu}
      interactive={{ onContextMenu }}
      onKeyDown={onKeyDown}
    />
  );
}
