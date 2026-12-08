// 失敗の扱い（chats.failure_handling）の書き方のうち、状態（status）を変えないもの。chats の表の店（chats.ts）の中で使う。
// 状態を変える更新（作業が始まる・終わる）での書き方は chats.ts の update（渡さなければ消す）
import type { DatabaseSync } from "node:sqlite";
import type { Chat } from "@shared/chat/types";
import type { Notify } from "@/foundation/core/db/common";

/** 失敗が残っている行の条件（@shared/chat/state の failureRemains と同じ。変えたら両方） */
const FAILURE_REMAINS_SQL = "status = 'failed' AND failure_handling IS NULL";

export function createChatFailure(db: DatabaseSync, onChange: Notify, get: (id: number) => Chat | undefined) {
  const changed = (id: number, changes: number | bigint): Chat => {
    const chat = get(id)!;
    if (Number(changes) > 0) onChange({ type: "chat", chat });
    return chat;
  };
  return {
    /**
     * 既読にする。acknowledge は手で「既読にする」を選んだとき（右クリック・既読ボタンなど）で、失敗が残っていれば確認したにして消す
     * （一番下まで見て自動で既読にしたときは未読の印だけを消し、失敗は手当てまで残す）。最後に動いた時刻は進めない。変わったときだけ知らせる
     */
    markSeen(id: number, acknowledge: boolean): Chat {
      const ack = acknowledge ? `, failure_handling = CASE WHEN ${FAILURE_REMAINS_SQL} THEN 'acknowledged' ELSE failure_handling END` : "";
      const where = acknowledge ? `unread = 1 OR (${FAILURE_REMAINS_SQL})` : "unread = 1";
      return changed(id, db.prepare(`UPDATE chats SET unread = 0${ack} WHERE id = ? AND (${where})`).run(id).changes);
    },
    /** 失敗が残っていれば確認したにする（未読の印は変えない。起動したときの再開の確かめで「止めておく」を選んだとき） */
    acknowledgeFailure(id: number): Chat {
      return changed(id, db.prepare(`UPDATE chats SET failure_handling = 'acknowledged' WHERE id = ? AND ${FAILURE_REMAINS_SQL}`).run(id).changes);
    },
    /**
     * 自動の再開を待っているかを書く（待つ = 再開を待っている・待たない = なし（失敗と見せる））。失敗していない・確認した失敗は変えない
     * （確認したあとで待つのをやめても、もう一度失敗として出さない）。最後に動いた時刻は進めない
     */
    setAwaitingResume(id: number, awaiting: boolean): Chat {
      const [to, from] = awaiting ? ["'awaiting_resume'", "failure_handling IS NULL"] : ["NULL", "failure_handling = 'awaiting_resume'"];
      return changed(id, db.prepare(`UPDATE chats SET failure_handling = ${to} WHERE id = ? AND status = 'failed' AND ${from}`).run(id).changes);
    },
  };
}
