// 読み込んだ行の「書き出す」（CSV / TSV / JSON のファイル）と「コピー」（同じ形でクリップボードへ）。SQL のタブの結果とテーブルのタブの結果の情報の行で共通
import { Copy, Download } from "lucide-react";
import type { DbColumnInfo, DbValue } from "@shared/database/types";
import { downloadText } from "@/foundation/ui/lib/download";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { useCopied } from "@/foundation/ui/kit/useCopied";
import { DB_EXPORT_FORMATS, DB_EXPORT_TYPES, exportRows, type DbExportFormat } from "./dbRowTools";

/**
 * 2 つのボタンと形を選ぶメニュー。read は押したときに読む列と行（テーブルのタブは、頭だけの長い文字があれば全体を読み直す。
 * 読めなければ null で、何も作らない）。fileName は書き出すファイルの名前（拡張子なし）。disabled は読んでいる間など
 */
export function RowsExport({ fileName, count, disabled = false, read }: { fileName: string; count: number; disabled?: boolean; read: () => Promise<{ columns: DbColumnInfo[]; rows: DbValue[][] } | null> }) {
  const menu = useContextMenu<"download" | "copy">();
  const { copied, copy } = useCopied();
  const run = async (how: "download" | "copy", format: DbExportFormat) => {
    const got = await read();
    if (!got) return;
    const text = exportRows(got.columns, got.rows, format);
    if (how === "download") downloadText(`${fileName}.${format}`, text, DB_EXPORT_TYPES[format]);
    else copy(() => navigator.clipboard.writeText(text));
  };
  const open = menu.menu;
  return (
    <>
      <button type="button" className="btn" data-size="sm" disabled={disabled || count === 0} onClick={(e) => menu.toggle(e, "download")} aria-haspopup="menu" data-tip="読み込んだ行をファイルに書き出す">
        <Download size={12} aria-hidden /> 書き出す
      </button>
      <button type="button" className="btn" data-size="sm" disabled={disabled || count === 0} onClick={(e) => menu.toggle(e, "copy")} aria-haspopup="menu" data-tip="読み込んだ行をクリップボードに写す（TSV なら表計算に貼れる）">
        <Copy size={12} aria-hidden /> {copied ? "コピーしました" : "コピー"}
      </button>
      {open && (
        <PopupMenu at={open.at} label={open.value === "download" ? "書き出す形" : "コピーする形"} onClose={menu.close}>
          {DB_EXPORT_FORMATS.map((f) => (
            <MenuItem key={f} onSelect={() => void run(open.value, f)}>
              {f.toUpperCase()}（読み込んだ {count.toLocaleString()} 行）
            </MenuItem>
          ))}
        </PopupMenu>
      )}
    </>
  );
}
