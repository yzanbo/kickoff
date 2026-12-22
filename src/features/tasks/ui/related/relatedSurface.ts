// タスク関連ウィンドウの右の欄の決まり（ノート・コード・PR・Issue・CI・ブラウザを、種類を分けずにタブで並べる）。ui/contributes.ts が panelSurfaces に入れる
import { defineSurface } from "@/features/panel/ui";
import { canMoveOut, moveOut } from "./tabWindow";

export const relatedSurface = defineSurface({
  id: "task",
  label: "タスク関連ウィンドウ",
  // 新しいタブのボタンは置かない（開くのは左の一覧とタスクの画面から。ブラウザを入れると、空の欄に「ブラウザを開く」が出る）
  accepts: ["file"],
  closeOnEsc: false,
  whenEmpty: "keep",
  alwaysOpen: true,
  emptyHint: "左の一覧から選んでください",
  kindBadges: false,
  // 利用者が資料として見ているページを、AI がほかのページへ動かさないように
  browserNamedOnly: true,
  // タブは 1 つずつ別ウィンドウに出せる。タスクの資料なので、ツールパネルなどのタブの列とは混ぜない
  popOut: { can: canMoveOut, run: (tab, panel, at) => void moveOut(tab, panel, at) },
  dragAcross: false,
  className: "as-sidebar",
});
