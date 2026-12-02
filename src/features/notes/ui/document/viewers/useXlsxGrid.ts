import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { consumeKey, isComposing, isKey } from "@/foundation/ui/lib/keys";
import { xlsxMaster, xlsxMove, type XlsxPos } from "./xlsxGridModel";
import type { XlsxSheetView } from "./xlsxSheetModel";

/** 書いている途中のセル */
interface Editing extends XlsxPos {
  text: string;
}

/** 矢印のキーで動く向き（行・列） */
const ARROWS: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

const isSaveKey = (e: KeyboardEvent) => isKey(e, "s", { meta: true }) || isKey(e, "s", { ctrl: true });

/**
 * Excel の表のカーソルとセルの書き換えの様子と、キーの受け口。カーソルは表（grid）にピントを置いたまま動かし（矢印・Tab）、
 * Enter・F2・ダブルクリックで書き始める（式のセルと、書けない表では書かない）。書いている欄は Enter・Tab・外へ出ると書き戻し、Esc でやめる
 * （変換中の Enter・Esc は使わない。⌥Enter・⇧Enter はセルの中の改行）。Delete・Backspace はセルを空にする。⌘S は書き戻してから保存
 */
export function useXlsxGrid({
  view,
  editable,
  editTextAt,
  onCommit,
  onSave,
}: {
  view: XlsxSheetView;
  editable: boolean;
  editTextAt: (r: number, c: number) => string;
  onCommit: (r: number, c: number, text: string) => void;
  onSave: () => void;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const [cursorAt, setCursorAt] = useState<XlsxPos>({ r: 1, c: 1 });
  const [editing, setEditing] = useState<Editing | null>(null);
  // 書き戻した・やめた欄（外れるときの blur でもう一度書き戻さない）
  const open = useRef<Editing | null>(null);
  const cursor = xlsxMaster(view, cursorAt);
  const cellAt = (at: XlsxPos) => view.rows[at.r - 1]?.cells[at.c - 1] ?? null;

  // カーソルのセルを欄の中に見せる（端のセルへ動いたとき）
  useEffect(() => {
    grid.current?.querySelector("[data-cursor]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [cursor.r, cursor.c]);

  const startEdit = (at: XlsxPos) => {
    if (!editable || !cellAt(at)?.editable) return;
    const next = { ...at, text: editTextAt(at.r, at.c) };
    open.current = next;
    setEditing(next);
  };
  /** 書いている欄を閉じる（commit なら書き戻す）。キーで閉じたらピントを表に戻す（外を押して閉じたときは、押した所に任せる） */
  const close = (commit: boolean, refocus = true) => {
    const now = open.current;
    open.current = null;
    setEditing(null);
    if (now && commit) onCommit(now.r, now.c, now.text);
    if (refocus) grid.current?.focus({ preventScroll: true });
  };
  const move = (dr: number, dc: number) => setCursorAt(xlsxMove(view, cursor, dr, dc));

  const onGridKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // 書いている欄の中のキーは欄の受け口が受ける
    if (e.target !== e.currentTarget || isComposing(e)) return;
    const arrow = ARROWS[e.key];
    if (isSaveKey(e)) onSave();
    else if (arrow && !e.metaKey && !e.ctrlKey && !e.altKey) move(arrow[0], arrow[1]);
    else if (isKey(e, "Tab") || isKey(e, "Tab", { shift: true })) move(0, e.shiftKey ? -1 : 1);
    else if (isKey(e, "Enter") || isKey(e, "F2")) {
      if (editable && cellAt(cursor)?.editable) startEdit(cursor);
      else move(1, 0);
    } else if ((isKey(e, "Delete") || isKey(e, "Backspace")) && editable && cellAt(cursor)?.editable) onCommit(cursor.r, cursor.c, "");
    else return;
    consumeKey(e);
  };

  const onEditorKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isComposing(e)) return;
    if (isSaveKey(e)) {
      close(true);
      onSave();
    } else if (isKey(e, "Enter")) {
      close(true);
      move(1, 0);
    } else if (isKey(e, "Tab") || isKey(e, "Tab", { shift: true })) {
      close(true);
      move(0, e.shiftKey ? -1 : 1);
    } else if (isKey(e, "Escape")) close(false);
    else return;
    consumeKey(e, { immediate: true });
  };

  return {
    grid,
    cursor,
    editing,
    onGridKeyDown,
    /** セルを押した（書いている途中なら、そのセルを書き戻してから動く） */
    pick: (at: XlsxPos) => {
      if (open.current) close(true);
      setCursorAt(at);
    },
    startEdit,
    /** 表の外へ動いた・行を足した（その位置を選ぶ） */
    moveTo: (at: XlsxPos) => setCursorAt(at),
    editor: {
      onKeyDown: onEditorKeyDown,
      onChange: (text: string) => {
        if (!open.current) return;
        open.current = { ...open.current, text };
        setEditing(open.current);
      },
      onBlur: () => {
        if (open.current) close(true, false);
      },
    },
  };
}
