// 消したあとの空きを少しずつ Mac に返せる DB にする（SQLite の auto_vacuum = INCREMENTAL。返すのは reclaim.ts）。
// DB のファイルの中の設定で、前からの DB では一度詰め直さないと変わらない。版の番号では数えず DB に聞いて決める
// （この設定になる前の控えに戻しても、次に開いたときに切り替わるように）
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

const INCREMENTAL = 2;
/** 詰め直すのに求める空き（DB の大きさの何倍か。書き直した DB と、その WAL の分） */
const FREE_RATIO = 2.2;

/** 空きを少しずつ返せる DB か */
export const reclaimsIncrementally = (db: Pick<DatabaseSync, "prepare">): boolean =>
  (db.prepare("PRAGMA auto_vacuum").get() as { auto_vacuum: number }).auto_vacuum === INCREMENTAL;

/** 作ったばかりの空の DB に付ける。WAL にする前だけ効く（WAL にすると最初のページを書くので、空でも変わらなくなる） */
export const startIncremental = (db: Pick<DatabaseSync, "exec">): void => db.exec("PRAGMA auto_vacuum = INCREMENTAL");

/** 切り替えられなかった理由。no_space = ディスクの空きが足りない / failed = 詰め直しに失敗した */
export type NotSwitched = "no_space" | "failed";
const notSwitched = new WeakMap<DatabaseSync, NotSwitched>();
/** この起動で切り替えられなかった理由（切り替えた・試していないなら null） */
export const notSwitchedReason = (db: DatabaseSync): NotSwitched | null => notSwitched.get(db) ?? null;

/**
 * 前からの DB を 1 回だけ詰め直して切り替える（大きな DB では数秒、コアが止まる。始める前に onStart）。
 * ディスクの空きが足りない・失敗したら、そのまま開いて次の起動でまた試す（VACUUM は途中で落ちても元の DB が残る）
 */
export function switchToIncremental(db: DatabaseSync, onStart: () => void, freeBytes: (dir: string) => number = freeBytesOf): void {
  const file = db.location();
  if (file === null || reclaimsIncrementally(db)) return;
  try {
    // kickoff.db は stat だけで調べる（同じプロセスで開いて閉じると、SQLite のロックが外れることがある）
    if (freeBytes(path.dirname(file)) < fs.statSync(file).size * FREE_RATIO) {
      console.warn("[core] ディスクの空きが足りないので、データベースの詰め直しを次の起動に回します");
      notSwitched.set(db, "no_space");
      return;
    }
    onStart();
    db.exec("PRAGMA auto_vacuum = INCREMENTAL; VACUUM; PRAGMA wal_checkpoint(TRUNCATE);");
  } catch (e) {
    console.warn("[core] データベースを詰め直せませんでした（次の起動でまた試します）", e);
    notSwitched.set(db, "failed");
  }
}

function freeBytesOf(dir: string): number {
  const { bavail, bsize } = fs.statfsSync(dir);
  return bavail * bsize;
}
