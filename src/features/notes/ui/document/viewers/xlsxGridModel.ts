// Excel の表の中のカーソルの動き（純粋な関数）: 結合で隠れたセルは左上のセルに寄せ、結合したセルからは広がりの外へ動く
import type { XlsxSheetView } from "./xlsxSheetModel";

/** 表の中のセルの位置（行・列の番号。1 から） */
export interface XlsxPos {
  r: number;
  c: number;
}

const clamp = (n: number, max: number) => Math.min(Math.max(n, 1), Math.max(max, 1));

/** その位置を覆う描くセルの位置（結合で隠れていれば左上のセル）。表の外は表の中に寄せる */
export function xlsxMaster(view: XlsxSheetView, at: XlsxPos): XlsxPos {
  const r = clamp(at.r, view.rows.length);
  const c = clamp(at.c, view.columns);
  if (view.rows[r - 1]?.cells[c - 1]) return { r, c };
  // 上・左へたどり、ここまで広がるセルを探す（結合は小さいので近くで見つかる）
  for (let rr = r; rr >= 1; rr--) {
    for (let cc = c; cc >= 1; cc--) {
      const cell = view.rows[rr - 1]?.cells[cc - 1];
      if (cell && rr + cell.rowSpan > r && cc + cell.colSpan > c) return { r: rr, c: cc };
    }
  }
  return { r, c };
}

/** 矢印・Tab・Enter で隣へ動いた先（dr・dc は -1・0・1）。表の端では動かない */
export function xlsxMove(view: XlsxSheetView, from: XlsxPos, dr: number, dc: number): XlsxPos {
  const at = xlsxMaster(view, from);
  const cell = view.rows[at.r - 1]?.cells[at.c - 1];
  const r = dr > 0 ? at.r + (cell?.rowSpan ?? 1) : dr < 0 ? at.r - 1 : at.r;
  const c = dc > 0 ? at.c + (cell?.colSpan ?? 1) : dc < 0 ? at.c - 1 : at.c;
  if (r < 1 || c < 1 || r > view.rows.length || c > view.columns) return at;
  return xlsxMaster(view, { r, c });
}
