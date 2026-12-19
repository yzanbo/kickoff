// サイドバーの店: 行の表の登録先・サイドバーの枠・名前を変えている行・メニューを開いた行（どれもウィンドウに 1 つ）。
// 行の表と枠は描いた直後（useLayoutEffect）に置き、キーの操作はキーを押したときにだけ読む（購読して描き直さない）
import type { Chat } from "@shared/chat/types";
import { readFold } from "@/foundation/ui/hooks/useFold";
import type { Placement } from "@/foundation/ui/lib/floating";
import { createCell } from "@/foundation/ui/store/cell";
import { createRegistry } from "@/foundation/ui/store/registry";
import type { RowKey } from "./rowKeyModel";
import { visibleRows, type RegisteredRows, type RowTableId, type VisibleRow } from "./rowOrderModel";
import { NO_FRAME, type SidebarFrame } from "./sidebarFrameModel";

/** ページごとと一覧の上の要対応の行の表（WorkspacePage・WaitingInbox が置く。順は枠の pageIds で決め、登録した順は使わない） */
export const rowTables = createRegistry<RowTableId, RegisteredRows>();

/** サイドバーの枠（useProjectNav が置く） */
export const frameCell = createCell<SidebarFrame>(NO_FRAME);

/**
 * 名前をその場で変えている行（1 つだけ）。同じチャットが何か所にも出るので（要対応とグループ・ほかの親の下など）、押した行のキーで持ち、
 * 行は自分のキーかだけを読む（ほかの行にも入力欄を出すと、後の欄がピントを取って両方すぐ閉じるため）
 */
export const renamingRow = createCell<RowKey | null>(null);

/** 右クリック・「…」で開いた行のメニュー（1 つだけ。描くのは SidebarRowMenu、行は自分のキーかだけを読む） */
export interface RowMenu {
  key: RowKey;
  chat: Chat;
  at: Placement;
}
export const rowMenu = createCell<RowMenu | null>(null);

/** いま見えている行（描く順）。枠・行の表・覚えた開閉・名前を変えている行から、キーを押したときに作る */
export const sidebarRows = (): VisibleRow[] => visibleRows(frameCell.get(), rowTables.get, (key) => readFold("sidebar", key), renamingRow.get());
