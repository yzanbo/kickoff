// プロジェクトの「ファイル」「検索」「変更」の画面の右のタブの欄の決まり（開いたファイル・差分をタブで並べる。左の一覧から開く）。ui/contributes.ts が panelSurfaces に入れる
import { defineSurface } from "@/features/panel/ui";

export const fileSurface = defineSurface({
  id: "files",
  label: "ファイルの画面",
  accepts: ["file"],
  closeOnEsc: false,
  whenEmpty: "keep",
  alwaysOpen: true,
  emptyHint: "左の一覧でファイルを押すと、ここに開きます（新しいタブは、右クリックの「新しいタブで開く」）。タブをドラッグすると、上下・左右に分けて並べられます。",
  kindBadges: false,
  className: "file-panel",
});
