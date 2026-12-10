// 受け箱の候補が Kickoff の操作で受け箱に現れた・中で動いた・ほかのプロジェクトから運ばれた・出ていったときの、状態の行・記録・まだ押されていない確かめの扱い
// （ノートの操作の中から同期で呼ばれる）。候補が来たパスにある、外で消えた前の候補の残りは引き継がない。外での変更（Finder など）では消さない
// （読むたびに消すと、iCloud がファイルを落としただけで状態が消えるため）。人か AI か（by）が分かる操作なら、中の候補ごとに記録を足す
import fs from "node:fs";
import path from "node:path";
import type { Actor } from "@shared/foundation/actors";
import { isUnder } from "@shared/foundation/path";
import type { Project } from "@shared/projects/types";
import { INBOX_FOLDER, isInboxCandidate } from "@shared/tasks/names";
import type { InboxEventDetail } from "@shared/tasks/types";
import { rebasedPath } from "./db/inbox";
import type { TaskService } from "./service";

export function createInboxFollow(s: TaskService) {
  /** 候補（rel。フォルダならその中のもの。"" は受け箱ごと）の状態の行・記録を消し、まだ押されていない確かめを合わなくなった扱いにする（keep の中のものは残す） */
  const forget = (project: Project, rel: string, keep: string | null = null): void => {
    s.inbox.removeUnder(project.id, rel, keep);
    for (const p of s.records.proposals.pendingOf(project.id)) {
      if (p.inbox_path !== null && isUnder(p.inbox_path, rel) && (keep === null || !isUnder(p.inbox_path, keep))) s.records.proposals.resolve(p.id, "stale");
    }
  };
  /**
   * rel（フォルダならその中。"" は受け箱ごと）にある受け箱の候補（受け箱からの相対。置き場の読み方 scanTaskRoot と同じく「.」で始まるものとリンクは除く）。
   * ノートの操作の中から呼ばれるので同期で読む（読むのは操作したばかりのものだけ）
   */
  const candidatesAt = (project: Project, rel: string): string[] => {
    const inbox = s.folderPathOf(project, INBOX_FOLDER);
    const stat = fs.lstatSync(path.join(inbox, rel), { throwIfNoEntry: false });
    if (stat?.isFile()) return isInboxCandidate(rel) ? [rel] : [];
    if (!stat?.isDirectory()) return [];
    const found: string[] = [];
    const walk = (dir: string): void => {
      for (const e of fs.readdirSync(path.join(inbox, dir), { withFileTypes: true })) {
        if (e.name.startsWith(".")) continue;
        const child = dir ? `${dir}/${e.name}` : e.name;
        if (e.isDirectory()) walk(child);
        else if (e.isFile() && isInboxCandidate(child)) found.push(child);
      }
    };
    walk(rel);
    return found;
  };
  /** rel の中の候補ごとに記録を足す（detail は候補のいまのパスから作る。null なら足さない。人か AI か分からない操作では何も足さない） */
  const record = (project: Project, rel: string, by: Actor | null, detail: (path: string) => InboxEventDetail | null): void => {
    if (by === null) return;
    for (const candidate of candidatesAt(project, rel)) {
      const d = detail(candidate);
      if (d) s.inbox.addEvent(project.id, candidate, by, d);
    }
  };

  return {
    /** 受け箱から出た（ゴミ箱へ入れた・受け箱の外やほかのプロジェクトへ動かした・タスクにした） */
    left(project: Project, rel: string): void {
      forget(project, rel);
      void s.backupInbox(project);
    },
    /** 受け箱の中に作った・受け箱の外から入れた（そのパスにあった前の候補の残りを消し、中の候補ごとに入れた記録を足す） */
    appeared(project: Project, rel: string, by: Actor | null): void {
      forget(project, rel);
      record(project, rel, by, (p) => ({ kind: "added", path: p }));
      void s.backupInbox(project);
    },
    /** 受け箱の中で動かした（行き先にあった前の候補の残りを消してから、動いた候補自身の状態・記録・確かめを付け替え、名前か見出しを変えた記録を足す） */
    movedWithin(project: Project, from: string, to: string, by: Actor | null): void {
      forget(project, to, from);
      s.inbox.move(project.id, from, to);
      s.records.proposals.moveInbox(project.id, from, to);
      record(project, to, by, (p) => ({ kind: "moved", from: rebasedPath(p, to, from), to: p }));
      void s.backupInbox(project);
    },
    /**
     * ほかのプロジェクト（sourceId）から target の受け箱の to へ運ばれた（元の受け箱の from から来たなら状態と記録を写し、名前か見出しが変わった候補にだけ
     * 変えた記録を足す。受け箱の外から来たら from は null で、入れた記録を足す）
     */
    carried(sourceId: number, from: string | null, target: Project, to: string, by: Actor | null): void {
      forget(target, to);
      if (from !== null) s.inbox.transfer(sourceId, from, target.id, to);
      record(target, to, by, (p) => {
        if (from === null) return { kind: "added", path: p };
        const before = rebasedPath(p, to, from);
        return before === p ? null : { kind: "moved", from: before, to: p };
      });
      void s.backupInbox(target);
    },
  };
}
