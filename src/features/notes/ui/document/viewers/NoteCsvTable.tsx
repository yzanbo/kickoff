import "./NoteSheet.css";
import { useProgressivePage } from "@/foundation/ui/hooks/useProgressiveRows";
import { isKey } from "@/foundation/ui/lib/keys";
import { progressiveSlice } from "@/foundation/ui/lib/progressive";
import { csvDelimiterOf, csvTableOf } from "./csvTableModel";
import { TABLE_MAX_COLUMNS } from "./tableLimits";

/** 上限で切ったときの案内（どこまで出したか） */
function cutNote(rows: number, rowsCut: boolean, columnsCut: boolean): string {
  const parts = [rowsCut && `最初の ${rows.toLocaleString()} 行`, columnsCut && `最初の ${TABLE_MAX_COLUMNS} 列`].filter(Boolean);
  return `表には${parts.join("と")}だけを出しています。続きは元の文字で見てください。`;
}

/**
 * CSV・TSV の表（見るだけ。直すのは元の文字で）。1 行目を見出しにして上に留め、左に行の番号。セルの中の改行はそのまま見せる。
 * text はいま書いてある文（元の文字で書いたあと表に戻すと、書きかけから作り直す）。行・列・セルの数に上限があり（csvTableOf）、超えた分は下に案内を添える。
 * 開いた直後は画面に入る行だけを描き、残りは最初の描画のあとに描く（useProgressivePage）。
 * 表にピントがあるときの ⌘S は保存（元の文字で書いて表に戻したときも保存できるように）、右クリックはノートの本文のメニュー（選んだ文を渡す）。
 * 表を開いたときだけ読み込む（default export）
 */
export default function NoteCsvTable({
  text,
  path,
  onSave,
  onContextMenu,
}: {
  text: string;
  /** ファイルのパス（区切りを拡張子で決める） */
  path: string;
  onSave: () => void;
  onContextMenu: (at: { x: number; y: number }, selected: string) => void;
}) {
  const table = csvTableOf(text, csvDelimiterOf(path));
  const budget = useProgressivePage(path);
  if (!table.header) return <p className="muted small note-message">中身がありません。</p>;
  const { shown } = progressiveSlice(table.rows, budget);
  return (
    <div
      className="note-sheet"
      role="region"
      aria-label="表"
      // 横・縦にスクロールする表を、キーでも動かせるように
      tabIndex={0}
      onKeyDown={(e) => {
        if (isKey(e, "s", { meta: true }) || isKey(e, "s", { ctrl: true })) {
          e.preventDefault();
          onSave();
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onContextMenu({ x: e.clientX, y: e.clientY }, window.getSelection()?.toString() ?? "");
      }}
    >
      <table>
        <thead>
          <tr>
            <th className="note-sheet-index" aria-label="行" />
            {table.header.map((cell, i) => (
              <th key={i}>{cell}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((row, r) => (
            <tr key={r}>
              <td className="note-sheet-index">{r + 1}</td>
              {row.map((cell, i) => (
                <td key={i}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {(table.rowsCut || table.columnsCut) && <p className="muted small note-sheet-cut">{cutNote(table.rows.length, table.rowsCut, table.columnsCut)}</p>}
    </div>
  );
}
