import type { DatabaseSync } from "node:sqlite";
import { localRef } from "@shared/foundation/worktreeBase";
import type { RowOf } from "@/foundation/core/db/table";
import { tx } from "@/foundation/core/db/tx";
import { worktreeBasesTable, type MergedBase } from "@/features/worktrees/core/schema";

/** 新しいブランチの元の記録（1 つのブランチの行） */
export type WorktreeBaseRow = RowOf<(typeof worktreeBasesTable)["columns"]>;

const AT = "repo = ? AND branch = ?";

/** 新しいブランチの元の記録（worktree_bases の表。repo は共通の .git のフォルダ）。知らせは出さない（一覧の API の応答で画面に返す） */
export function createWorktreeBaseStore(db: DatabaseSync) {
  const rows = worktreeBasesTable.on(db);
  const remove = (repo: string, branch: string): void => void db.prepare(`DELETE FROM worktree_bases WHERE ${AT}`).run(repo, branch);
  return {
    get: (repo: string, branch: string): WorktreeBaseRow | undefined => rows.one(AT, [repo, branch]),
    /** そのリポジトリの全部のブランチの記録 */
    list: (repo: string): WorktreeBaseRow[] => rows.list("repo = ?", [repo]),
    /** 書く（同じ名前のブランチの前の記録は、見つけた PR も含めて置き換える = 名前を使い回した別のブランチ） */
    put: (row: Omit<WorktreeBaseRow, "created_at" | "merged">): void =>
      tx(db, () => {
        remove(row.repo, row.branch);
        rows.insert(row);
      }),
    remove,
    /** 見つけた PR を覚える（確かめている間に、名前が変わった・作り直した行には書かない）。書いたら true */
    setMerged: ({ repo, branch, base_ref, created_at }: WorktreeBaseRow, merged: MergedBase): boolean =>
      db.prepare(`UPDATE worktree_bases SET merged = ? WHERE ${AT} AND base_ref = ? AND created_at = ?`).run(JSON.stringify(merged), repo, branch, base_ref, created_at).changes > 0,
    /** ブランチの名前が変わった: 自分の記録と、それを元にしたブランチの記録の両方を書き直す（新しい名前の古い記録は、別のブランチのものなので先に消す） */
    rename: (repo: string, from: string, to: string): void => {
      if (from === to) return;
      tx(db, () => {
        remove(repo, to);
        db.prepare(`UPDATE worktree_bases SET branch = ? WHERE ${AT}`).run(to, repo, from);
        db.prepare("UPDATE worktree_bases SET base_ref = ? WHERE repo = ? AND base_ref = ?").run(localRef(to), repo, localRef(from));
      });
    },
  };
}

export type WorktreeBaseStore = ReturnType<typeof createWorktreeBaseStore>;
