import "./NoteSheet.css";
import { Plus } from "lucide-react";
import { useCommandKeys, withKey } from "@/foundation/ui/commands";
import { useProgressivePage } from "@/foundation/ui/hooks/useProgressiveRows";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { cx } from "@/foundation/ui/lib/cx";
import { progressiveSlice } from "@/foundation/ui/lib/progressive";
import { notesKeys } from "@/features/notes/ui/keys";
import { columnName } from "./xlsxCellModel";
import type { XlsxSheetView } from "./xlsxSheetModel";
import { tableCutNote } from "./tableLimits";
import { useXlsxGrid } from "./useXlsxGrid";

/** Excel の列の幅（標準の文字の数）を画面の幅に（Excel と同じく 1 文字 7px ＋余白 5px） */
const widthOf = (width: number | null) => (width === null ? undefined : `${Math.round(width * 7 + 5)}px`);

/**
 * Excel のシートの表（中身は React の文字だけ。ファイルの HTML は使わない）。上に列の名前（A, B, …）、左に行の番号を留め、結合したセルは広げる。
 * 式のセルは最後に計算した答えを出し、乗せると式を見せる（書けない）。書ける表（editable）はセルをダブルクリック・Enter で書き換え、下のボタンで行を足す。
 * 下にシートのタブ（隠したシートは出さない）。開いた直後は画面に入る行だけを描き、残りは最初の描画のあとに描く。表を開いたときだけ読み込む（default export）
 */
export default function NoteXlsxTable({
  view,
  sheets,
  sheet,
  editable,
  progressKey,
  onSelectSheet,
  editTextAt,
  onCommit,
  onAddRow,
  onSave,
  onContextMenu,
}: {
  view: XlsxSheetView;
  sheets: { index: number; name: string }[];
  sheet: number;
  editable: boolean;
  /** 段階に分けて描く見え方の見分け（ファイルとシートが替われば初めから） */
  progressKey: string;
  onSelectSheet: (index: number) => void;
  editTextAt: (r: number, c: number) => string;
  onCommit: (r: number, c: number, text: string) => void;
  /** 足した行の番号（足せなければ null） */
  onAddRow: () => number | null;
  onSave: () => void;
  onContextMenu: (at: { x: number; y: number }, selected: string) => void;
}) {
  // hook が返した ref は分けて受ける（まとめた物から描く中で読むと、React Compiler が ref を読んだとみなして外す）
  const { grid, ...g } = useXlsxGrid({ view, editable, editTextAt, onCommit, onSave });
  const budget = useProgressivePage(progressKey);
  const { shown } = progressiveSlice(view.rows, budget);
  const cut = view.rowsCut || view.columnsCut;
  // 書ける表の読み上げに添える、いまのキー（動く・書き換える。キーのないものは省く）
  const up = useCommandKeys(notesKeys.sheetUp);
  const down = useCommandKeys(notesKeys.sheetDown);
  const left = useCommandKeys(notesKeys.sheetLeft);
  const right = useCommandKeys(notesKeys.sheetRight);
  const editKey = useCommandKeys(notesKeys.sheetEdit);
  const moveKeys = [up, down, left, right].filter(Boolean).join("");
  const keyHint = [moveKeys && `${moveKeys} で動き`, editKey && `${editKey} で書き換え`].filter(Boolean).join("、");
  return (
    <div className="note-sheet-book">
      <div
        ref={grid}
        className="note-sheet"
        role="region"
        aria-label={withKey("シート", editable ? keyHint : null)}
        // カーソルはピントを表に置いたまま動かす（セルにはピントを置かない）
        tabIndex={0}
        onKeyDown={g.onGridKeyDown}
        onContextMenu={(e) => {
          e.preventDefault();
          onContextMenu({ x: e.clientX, y: e.clientY }, window.getSelection()?.toString() ?? "");
        }}
      >
        <table>
          <colgroup>
            <col />
            {view.widths.map((width, i) => (
              <col key={i} style={{ width: widthOf(width) }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="note-sheet-index note-sheet-corner" aria-label="行" />
              {view.widths.map((_, i) => (
                <th key={i} className="note-sheet-column" data-current={g.cursor.c === i + 1 || undefined}>
                  {columnName(i + 1)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.number}>
                <td className="note-sheet-index note-sheet-row" data-current={g.cursor.r === row.number || undefined}>
                  {row.number}
                </td>
                {row.cells.map((cell, i) => {
                  if (!cell) return null;
                  const at = { r: row.number, c: i + 1 };
                  const isCursor = g.cursor.r === at.r && g.cursor.c === at.c;
                  const edit = isCursor && g.editing ? g.editing : null;
                  return (
                    <td
                      key={i}
                      rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                      colSpan={cell.colSpan > 1 ? cell.colSpan : undefined}
                      className={cx("note-sheet-cell", cell.uncalculated && "muted")}
                      style={cell.style ?? undefined}
                      data-cursor={isCursor || undefined}
                      data-tip={cell.formula ?? undefined}
                      onMouseDown={() => g.pick(at)}
                      onDoubleClick={() => g.startEdit(at)}
                    >
                      {edit ? (
                        <textarea
                          className="note-sheet-input"
                          aria-label={`${columnName(at.c)}${at.r} の値`}
                          value={edit.text}
                          rows={1}
                          ref={(el) => {
                            // 書き始めたときだけピントを入れ、キャレットを終わりに置く（描き直しのたびに動かさない）
                            if (!el || document.activeElement === el) return;
                            el.focus();
                            el.setSelectionRange(el.value.length, el.value.length);
                          }}
                          onChange={(e) => g.editor.onChange(e.target.value)}
                          onKeyDown={g.editor.onKeyDown}
                          onBlur={g.editor.onBlur}
                        />
                      ) : (
                        cell.text
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {cut && <p className="muted small note-sheet-cut">{tableCutNote(view.rows.length, view, "続きは Excel で見てください（ここで行は足せません）。")}</p>}
        {editable && !view.rowsCut && (
          <button
            type="button"
            className="btn note-sheet-add"
            data-size="sm"
            onClick={() => {
              const added = onAddRow();
              if (added !== null) g.moveTo({ r: added, c: g.cursor.c });
            }}
          >
            <Plus size={14} aria-hidden /> 行を足す
          </button>
        )}
      </div>
      {sheets.length > 1 && (
        <Segmented
          className="note-sheet-tabs"
          size="sm"
          label="シート"
          value={String(sheet)}
          options={sheets.map((s) => ({ value: String(s.index), label: s.name }))}
          onChange={(value) => {
            onSelectSheet(Number(value));
            g.moveTo({ r: 1, c: 1 });
          }}
        />
      )}
    </div>
  );
}
