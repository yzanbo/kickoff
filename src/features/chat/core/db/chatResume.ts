// 止まった作業の続きのための、chats の店の中だけの列（chats.ts の店の中で使う。どれも画面に出さないので知らせない）:
// 前回の終了で作業の途中で止まった印（resume_pending）・いま・最後に動かした作業の一続きの作業（work_chain_*）・
// AI が create_chat で作ったチャットの、作ったほうの一続きの作業（creator_chain_*）
import type { DatabaseSync } from "node:sqlite";
import type { ChatStatus, WorkChain } from "@shared/chat/types";
import { bit } from "@/foundation/core/db/common";

/** ID と時刻の 2 列を一続きの作業にする（どちらかがなければ null） */
const chainOf = (row: { id: string | null; at: string | null } | undefined): WorkChain | null => (row?.id && row.at ? { id: row.id, started_at: row.at } : null);

export function createChatResume(db: DatabaseSync) {
  return {
    /**
     * 起動時の復旧: 前回の終了で作業中のまま残ったチャット（落ちた・強制終了した）を未読の失敗にし（失敗の扱いはなし = 失敗と見せる。最後に動いた時刻は変えない）、
     * 起動したときの再開の確かめの印を付ける。自動の再開を待っていた失敗も失敗と見せる（待つ段取りは保存しないので、もう自動では再開しない）。
     * 印のあるチャット（アプリを終えるときに Runner.shutdown が付けたもの・前回答えなかったものも。アーカイブ・ゴミ箱のものは除く）の ID を返す
     */
    recoverInterrupted(error: string): number[] {
      db.prepare("UPDATE chats SET status = 'failed', error = ?, unread = 1, resume_pending = 1, failure_handling = NULL WHERE status = 'running'").run(error);
      db.prepare("UPDATE chats SET failure_handling = NULL WHERE failure_handling = 'awaiting_resume'").run();
      const rows = db.prepare("SELECT id FROM chats WHERE resume_pending = 1 AND archived_at IS NULL AND trashed_at IS NULL ORDER BY id").all() as { id: number }[];
      return rows.map((r) => r.id);
    },
    /** 終わった作業の結果を、画面に知らせずに書く（続けて次の準備に入るとき。作業中のままのときだけ） */
    noteEnded(id: number, status: ChatStatus): void {
      db.prepare("UPDATE chats SET status = ?, failure_handling = NULL WHERE id = ? AND status = 'running'").run(status, id);
    },
    /** 起動したときの再開の確かめの印を付ける・外す */
    setResumePending(ids: number[], pending: boolean): void {
      const stmt = db.prepare("UPDATE chats SET resume_pending = ? WHERE id = ?");
      for (const id of ids) stmt.run(bit(pending), id);
    },
    /** 控えに戻したあと: 再開の確かめの印を、アーカイブ・ゴミ箱のチャットも含めて全部外す（控えのあとに進んだ作業を、前の時点から続けさせないため） */
    clearResumePending(): void {
      db.prepare("UPDATE chats SET resume_pending = 0 WHERE resume_pending = 1").run();
    },
    /** いま・最後に動かした作業の一続きの作業（まだ動かしていない・ないチャットは null） */
    workChain(id: number): WorkChain | null {
      return chainOf(db.prepare("SELECT work_chain_id AS id, work_chain_at AS at FROM chats WHERE id = ?").get(id) as { id: string | null; at: string | null } | undefined);
    },
    /** 一続きの作業を書く（作業を動かし始めて、新しく始めた・引き継いだものが変わったとき） */
    setWorkChain(id: number, chain: WorkChain | null): void {
      db.prepare("UPDATE chats SET work_chain_id = ?, work_chain_at = ? WHERE id = ?").run(chain?.id ?? null, chain?.started_at ?? null, id);
    },
    /** AI が create_chat で作ったチャットの、作ったほうの一続きの作業（人が作った・ないチャットは null） */
    creatorChain(id: number): WorkChain | null {
      return chainOf(db.prepare("SELECT creator_chain_id AS id, creator_chain_at AS at FROM chats WHERE id = ?").get(id) as { id: string | null; at: string | null } | undefined);
    },
  };
}
