// DB クライアントを狭い扱いにする幅の決め方（純粋な関数。テストは narrowModel.test.ts）
import type { DbSurface } from "@/features/database/ui/state/surface";

/** 右サイドバー・チャットの右の欄・別ウィンドウで、狭い扱いにする幅（左の一覧を重ねて出し、右にパンくず。テーブルの表示の切り替えはアイコンだけ・行の詳細は下に重ねる） */
const NARROW_WIDTH = 720;

/** 左の一覧の横に、中身（タブ）に残す幅（一覧の幅のつまみもこれを残す） */
export const DB_MAIN_KEEP = 320;

/**
 * 狭い扱いにする幅（DB クライアント全体の横幅がこれより狭いとき）。全 DB の右（kind が "all"）は全 DB の左の接続の一覧のぶんいつも狭いので、
 * 左の一覧（listWidth = いまの幅）の横に中身の幅（DB_MAIN_KEEP）が残らないときだけにする（ふつうの幅では一覧と中身を並べる）
 */
export const dbNarrowWidth = (surface: DbSurface, listWidth: number): number => (surface.kind === "all" ? listWidth + DB_MAIN_KEEP : NARROW_WIDTH);
