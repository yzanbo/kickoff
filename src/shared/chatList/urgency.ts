import { inStateOrder, STATE_ORDER } from "@shared/chat/stateOrder";
import type { BoardColumn } from "@shared/chat/types";

// チャットの急ぐ順（ボードの列と並び順「状態」・状態ごとの一覧の状態の絞り込み・スマホの一覧が同じ表を読む）

/** 急ぐ順 = ボードの列の順（作業中 → 回答待ち → 未読 → 既読 → 失敗。全体の並び STATE_ORDER から引く）。スマホもこれに合わせる */
export const URGENCY_ORDER = inStateOrder<BoardColumn>(["running", "needs_input", "unread", "read", "failed"]);

/** 数を出す状態の急ぐ順（既読を除く。状態ごとの一覧の状態の絞り込み） */
export const ACTIVE_URGENCY = URGENCY_ORDER.filter((c): c is Exclude<BoardColumn, "read"> => c !== "read");

/** 急ぐ順の順位（小さいほど前。全体の並び STATE_ORDER の位置）。状態を足して並びに入れ忘れると、型の検査で落ちる */
export const urgencyRank = (column: BoardColumn): number => STATE_ORDER.indexOf(column);

/** 急ぐ順に並べる比べ方（急ぐものが前） */
export const byUrgency = (a: BoardColumn, b: BoardColumn): number => urgencyRank(a) - urgencyRank(b);
