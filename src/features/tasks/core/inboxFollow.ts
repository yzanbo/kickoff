// 受け箱の候補が Kickoff の操作で受け箱に現れた・中で動いた・ほかのプロジェクトから運ばれた・出ていったときの、状態の行・記録・まだ押されていない確かめの扱い
// （ノートの操作の中から同期で呼ばれる）。候補が来たパスにある、外で消えた前の候補の残りは引き継がない。外での変更（Finder など）では消さない
// （読むたびに消すと、iCloud がファイルを落としただけで状態が消えるため）
import { isUnder } from "@shared/foundation/path";
import type { Project } from "@shared/projects/types";
import type { TaskService } from "./service";

export function createInboxFollow(s: TaskService) {
  /** 候補（rel。フォルダならその中のもの。"" は受け箱ごと）の状態の行・記録を消し、まだ押されていない確かめを合わなくなった扱いにする（keep の中のものは残す） */
  const forget = (project: Project, rel: string, keep: string | null = null): void => {
    s.inbox.removeUnder(project.id, rel, keep);
    for (const p of s.records.proposals.pendingOf(project.id)) {
      if (p.inbox_path !== null && isUnder(p.inbox_path, rel) && (keep === null || !isUnder(p.inbox_path, keep))) s.records.proposals.resolve(p.id, "stale");
    }
  };

  return {
    /** 受け箱から出た（ゴミ箱へ入れた・受け箱の外やほかのプロジェクトへ動かした・タスクにした） */
    left(project: Project, rel: string): void {
      forget(project, rel);
      void s.backupInbox(project);
    },
    /** 受け箱の中に作った・受け箱の外から入れた（そのパスにあった前の候補の残りを消す） */
    appeared(project: Project, rel: string): void {
      forget(project, rel);
      void s.backupInbox(project);
    },
    /** 受け箱の中で動かした（行き先にあった前の候補の残りを消してから、動いた候補自身の状態・記録・確かめを付け替える） */
    movedWithin(project: Project, from: string, to: string): void {
      forget(project, to, from);
      s.inbox.move(project.id, from, to);
      s.records.proposals.moveInbox(project.id, from, to);
      void s.backupInbox(project);
    },
    /** ほかのプロジェクト（sourceId）から target の受け箱の to へ運ばれた（元の受け箱の from から来たなら状態と記録を写す。受け箱の外から来たら from は null） */
    carried(sourceId: number, from: string | null, target: Project, to: string): void {
      forget(target, to);
      if (from !== null) s.inbox.transfer(sourceId, from, target.id, to);
      void s.backupInbox(target);
    },
  };
}
