// 実装の作業場所の記録。頼むボタンは実装・直しの状態だけ記録し（recordImplWorkplace）、人は状態を問わず書き換える（setImplWorkplace）
import type { Project } from "@shared/projects/types";
import { implWorkplacePatch, type TaskWorkplace } from "@shared/tasks/workplace";
import { requireWorktree } from "@/foundation/core/workplace/worktrees";
import type { TaskService } from "./service";
import type { TaskStateMoves } from "./stateMoves";

export function createImplWorkplaceEdits(s: TaskService, moves: TaskStateMoves) {
  /**
   * 実装の作業場所を、頼んだチャットの作業場所で記録・更新する（実装・直しのステップ作成と作業中だけ。［実行する］・［実装後レビュー指摘を直す］・
   * 実装中と実装後レビュー修正中の［続ける］で頼んだとき。silent 時は控えと通知を出さない）
   */
  async function recordImplWorkplace(project: Project, number: number, workplace: TaskWorkplace, opts: { silent?: boolean } = {}): Promise<void> {
    const t = s.require(project, number);
    const row = moves.recordInTx(t, workplace);
    if (row !== t && !opts.silent) await s.afterTaskChange(project, row);
  }

  /**
   * 人が実装の作業場所の記録を書き換える（実装後レビューの頼む先の［実装の作業場所をここにする］と、記録を確かめられないときに新しいチャットで選んだ作業場所）。
   * 記録と実際の作業場所がずれたのを人が直すので、状態を問わず書き換える（頼むボタンの recordImplWorkplace は実装・直しの状態だけ）。
   * ワークツリーは、このプロジェクトのいまあって使えるものだけ（ほかは 400、フォルダがなければ 404。requireWorktree）。本体のパスは本体として記録する
   */
  async function setImplWorkplace(project: Project, number: number, workplace: TaskWorkplace): Promise<void> {
    s.require(project, number);
    const found = workplace.kind === "worktree" ? await requireWorktree(project.repo_path, workplace.worktree_path ?? undefined) : null;
    const patch = implWorkplacePatch(found && !found.main ? { kind: "worktree", worktree_path: found.path } : { kind: "main", worktree_path: null });
    // ワークツリーの一覧を読んでいる間に変わっていることがあるので、読み直してから比べる
    const t = s.require(project, number);
    if (t.impl_workplace_kind === patch.impl_workplace_kind && t.impl_worktree_path === patch.impl_worktree_path) return;
    await s.afterTaskChange(project, s.tasks.update(t.id, patch));
  }

  return { recordImplWorkplace, setImplWorkplace };
}
