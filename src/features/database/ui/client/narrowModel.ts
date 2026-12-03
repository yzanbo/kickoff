// DB クライアントの狭いときの並べ方の決め方（純粋な関数。テストは narrowModel.test.ts）
import type { DbSurface } from "@/features/database/ui/state/surface";

/** DB クライアント全体の幅がこれより狭いと狭い扱い（テーブルの表示の切り替えはアイコンだけ・行の詳細は下に重ねる。ツールパネルなどでは左の一覧も重ねる） */
const NARROW_WIDTH = 720;

/** 左の一覧の横に、中身（タブ）に残す幅（一覧の幅のつまみもこれを残す） */
export const DB_MAIN_KEEP = 320;

/** 狭いときの並べ方: overlayList = 左の一覧を隠して重ねて出す（タブの上のパンくずから出す）、compact = 中身を狭い形にする */
export interface DbClientLayout {
  overlayList: boolean;
  compact: boolean;
}

/**
 * 置き場所の種類（kind）・DB クライアント全体の幅（width。まだ測れていない・隠れて 0 なら広いとみなす）・左の一覧のいまの幅（listWidth）からの並べ方。
 * ツールパネル・チャットの右の欄・別ウィンドウは NARROW_WIDTH で両方を切り替える。全 DB の右（kind が "all"）は全 DB の左の接続の一覧のぶん
 * いつも狭いので、一覧を重ねるのは一覧の横に中身の幅（DB_MAIN_KEEP）が残らないときだけにする（中身の狭い形はほかと同じ幅で）
 */
export function dbClientLayout(kind: DbSurface["kind"], width: number, listWidth: number): DbClientLayout {
  if (width <= 0) return { overlayList: false, compact: false };
  const compact = width < NARROW_WIDTH;
  return { overlayList: kind === "all" ? width < listWidth + DB_MAIN_KEEP : compact, compact };
}
