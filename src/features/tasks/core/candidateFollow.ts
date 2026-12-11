// タスク候補が Kickoff の操作でタスク候補に現れた・中で動いた・ほかのプロジェクトから運ばれた・出ていったときの、状態の行・記録・まだ押されていない確かめの扱い
// （ノートの操作の中から同期で呼ばれる）。候補が来たパスにある、外で消えた前の候補の残りは引き継がない。外での変更（Finder など）では消さない
// （読むたびに消すと、iCloud がファイルを落としただけで状態が消えるため）。人か AI か（by）が分かる操作なら、中の候補ごとに記録を足す
import fs from "node:fs";
import path from "node:path";
import type { Actor } from "@shared/foundation/actors";
import { isUnder, joinPath } from "@shared/foundation/path";
import type { Project } from "@shared/projects/types";
import { isCandidateFile } from "@shared/tasks/names";
import type { CandidateEventDetail } from "@shared/tasks/types";
import { rebasedPath } from "./db/candidates";
import type { TaskService } from "./service";

export function createCandidateFollow(s: TaskService) {
  /** 候補（rel。フォルダならその中のもの。"" はタスク候補のフォルダごと）の状態の行・記録を消し、まだ押されていない確かめを合わなくなった扱いにする（keep の中のものは残す） */
  const forget = (project: Project, rel: string, keep: string | null = null): void => {
    s.candidates.removeUnder(project.id, rel, keep);
    s.records.proposals.staleWhere({ projectId: project.id }, (p) => p.candidate_path !== null && isUnder(p.candidate_path, rel) && (keep === null || !isUnder(p.candidate_path, keep)));
  };
  /**
   * rel（フォルダならその中。"" はタスク候補のフォルダごと）にあるタスク候補（タスク候補のフォルダからの相対。置き場の読み方 scanTaskRoot と同じく「.」で始まるものとリンクは除く）。
   * ノートの操作の中から呼ばれるので同期で読む（読むのは操作したばかりのものだけ）
   */
  const candidatesAt = (project: Project, rel: string): string[] => {
    const dir = s.candidateDirOf(project);
    const stat = fs.lstatSync(path.join(dir, rel), { throwIfNoEntry: false });
    if (stat?.isFile()) return isCandidateFile(rel) ? [rel] : [];
    if (!stat?.isDirectory()) return [];
    const found: string[] = [];
    const walk = (sub: string): void => {
      for (const e of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
        if (e.name.startsWith(".")) continue;
        const child = joinPath(sub, e.name);
        if (e.isDirectory()) walk(child);
        else if (e.isFile() && isCandidateFile(child)) found.push(child);
      }
    };
    walk(rel);
    return found;
  };
  /** rel の中の候補ごとに記録を足す（detail は候補のいまのパスから作る。null なら足さない。人か AI か分からない操作では何も足さない） */
  const record = (project: Project, rel: string, by: Actor | null, detail: (path: string) => CandidateEventDetail | null): void => {
    if (by === null) return;
    for (const candidate of candidatesAt(project, rel)) {
      const d = detail(candidate);
      if (d) s.candidates.addEvent(project.id, candidate, by, d);
    }
  };

  return {
    /** タスク候補のフォルダから出た（ゴミ箱へ入れた・タスク候補のフォルダの外やほかのプロジェクトへ動かした・タスクにした） */
    left(project: Project, rel: string): void {
      forget(project, rel);
      void s.backupCandidate(project);
    },
    /** タスク候補の中に作った・タスク候補のフォルダの外から入れた（そのパスにあった前の候補の残りを消し、中の候補ごとに入れた記録を足す） */
    appeared(project: Project, rel: string, by: Actor | null): void {
      forget(project, rel);
      record(project, rel, by, (p) => ({ kind: "added", path: p }));
      void s.backupCandidate(project);
    },
    /** タスク候補の中で動かした（行き先にあった前の候補の残りを消してから、動いた候補自身の状態・記録・確かめを付け替え、名前か見出しを変えた記録を足す） */
    movedWithin(project: Project, from: string, to: string, by: Actor | null): void {
      forget(project, to, from);
      s.candidates.move(project.id, from, to);
      s.records.proposals.moveCandidate(project.id, from, to);
      record(project, to, by, (p) => ({ kind: "moved", from: rebasedPath(p, to, from), to: p }));
      void s.backupCandidate(project);
    },
    /**
     * ほかのプロジェクト（sourceId）から target のタスク候補の to へ運ばれた（元のタスク候補の from から来たなら状態と記録を写し、名前か見出しが変わった候補にだけ
     * 変えた記録を足す。タスク候補のフォルダの外から来たら from は null で、入れた記録を足す）
     */
    carried(sourceId: number, from: string | null, target: Project, to: string, by: Actor | null): void {
      forget(target, to);
      if (from !== null) s.candidates.transfer(sourceId, from, target.id, to);
      record(target, to, by, (p) => {
        if (from === null) return { kind: "added", path: p };
        const before = rebasedPath(p, to, from);
        return before === p ? null : { kind: "moved", from: before, to: p };
      });
      void s.backupCandidate(target);
    },
  };
}
