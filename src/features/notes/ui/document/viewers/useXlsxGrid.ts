import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { matchKeyOf, type KeyEntry } from "@/foundation/ui/commands";
import { documentKeys } from "@/foundation/ui/kit/keys";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { notesKeys } from "@/features/notes/ui/keys";
import { xlsxMaster, xlsxMove, type XlsxPos } from "./xlsxGridModel";
import type { XlsxSheetView } from "./xlsxSheetModel";

/** 書いている途中のセル */
interface Editing extends XlsxPos {
  text: string;
}

/** 動くキーと向き（行・列。DB の DataGrid と同じ形） */
type MoveKey = { readonly entry: KeyEntry; readonly row: number; readonly col: number };

/** 表にピントがあるときにカーソルを動かすキー */
const GRID_MOVES: readonly MoveKey[] = [
  { entry: notesKeys.sheetUp, row: -1, col: 0 },
  { entry: notesKeys.sheetDown, row: 1, col: 0 },
  { entry: notesKeys.sheetLeft, row: 0, col: -1 },
  { entry: notesKeys.sheetRight, row: 0, col: 1 },
];

/** 書いている欄で、書き戻してから動くキー */
const COMMIT_MOVES: readonly MoveKey[] = [
  { entry: notesKeys.sheetCommitDown, row: 1, col: 0 },
  { entry: notesKeys.sheetCommitLeft, row: 0, col: -1 },
  { entry: notesKeys.sheetCommitRight, row: 0, col: 1 },
];

/**
 * Excel の表のカーソルとセルの書き換えの様子と、キーを受ける関数（キーは notesKeys の sheet… と保存の documentKeys.save。変換中のキーは使わない）。
 * カーソルは表（grid）にピントを置いたまま動かし（既定は矢印・Tab）、Enter・F2・ダブルクリックで書き始める（式のセルと、書けない表では書かない）。
 * 書いている欄は Enter・Tab・外へ出ると書き戻し、Esc でやめる（⌥Enter・⇧Enter はセルの中の改行）。Delete・Backspace はセルを空にする。⌘S は書き戻してから保存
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
    // 書いている欄の中のキーは欄のキーの処理が受ける
    if (e.target !== e.currentTarget) return;
    const step = GRID_MOVES.find((m) => matchKeyOf(e, m.entry));
    if (matchKeyOf(e, documentKeys.save)) onSave();
    else if (step) move(step.row, step.col);
    else if (matchKeyOf(e, notesKeys.sheetEdit)) {
      if (editable && cellAt(cursor)?.editable) startEdit(cursor);
      else move(1, 0);
    } else if (matchKeyOf(e, notesKeys.sheetClear) && editable && cellAt(cursor)?.editable) onCommit(cursor.r, cursor.c, "");
    else return;
    consumeKey(e);
  };

  const onEditorKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const step = COMMIT_MOVES.find((m) => matchKeyOf(e, m.entry));
    if (matchKeyOf(e, documentKeys.save)) {
      close(true);
      onSave();
    } else if (step) {
      close(true);
      move(step.row, step.col);
    } else if (matchKeyOf(e, notesKeys.sheetCancelEdit)) close(false);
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
