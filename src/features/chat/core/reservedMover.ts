// 予約した作業場所を用意して移る関数の登録先（chat が宣言し、workplaceMove が登録する。chat は上の機能を読まないので、いつ動かすか・行の保存だけを持つ）
import type { MoveReservation, ReservationFix, ReservedMove, ReserveMoveBody } from "@shared/chat/reservation";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { Invalid } from "@/foundation/core/errors";

/** 用意を途中で止める合図の理由: 取りやめた（作りかけを片付けてから投げる）/ アプリの終了（片付けずに投げる。次の起動で人が答えたときに片付ける） */
export type ReservedStop = "cancel" | "shutdown";

export interface ReservedMoveHooks {
  /** 途中で止める合図（reason は ReservedStop） */
  signal: AbortSignal;
  /** 段階と作りかけの情報を、行にすぐ保存する */
  save(patch: Partial<Pick<MoveReservation, "stage" | "work">>): void;
  /** ここから先は戻せない（会話を写し始める）。もう止める合図が出ていれば投げる */
  lock(): void;
  /** 場所を書くのと同じトランザクションの中で、移り終えた行を書く */
  writeMoved(): void;
  /** 確定した直後（知らせる前）に、メモリの箱を進める */
  movedCommitted(): void;
}

/** 予約するときに決まるもの（移すだけか・新しいチャットかは、予約する側が決める） */
export type PlannedMove = Pick<ReservedMove, "to" | "from" | "carry">;

export interface ReservedMover {
  /** 予約するときの、すぐ済む確かめ（断るなら例外）。chat が null なら新しいチャット。retry = やり直す予約（自分の作りかけとは、ぶつかったと見ない） */
  plan(project: Project, chat: Chat | null, body: ReserveMoveBody, retry?: MoveReservation): Promise<PlannedMove>;
  /** 用意して移す。失敗・取りやめなら、作ったものを片付けてから投げる（直せる所が分かれば ReservedMoveError） */
  run(chat: Chat, move: MoveReservation, hooks: ReservedMoveHooks): Promise<void>;
  /**
   * 作りかけの片付け。note = 残したものを伝える文。done が false なら、調べられなかった（work を残し、あとでもう一度片付ける）。
   * retry = このあと move.to で作り直す（同じ名前の作りかけに手が入っていれば、done: false と、直せる所 fix で止める）
   */
  cleanup(chat: Chat, move: MoveReservation, retry?: boolean): Promise<{ note: string | null; done: boolean; fix?: ReservationFix }>;
  /** 作りかけを片付けずにあきらめる。残っているかもしれないワークツリーと変更の場所を伝える文 */
  leave(chat: Chat, move: MoveReservation): Promise<string>;
}

/** 用意に失敗した（fix = ［やり直す］で直せる所） */
export class ReservedMoveError extends Invalid {
  constructor(
    message: string,
    readonly fix: ReservationFix,
  ) {
    super(message);
  }
}
