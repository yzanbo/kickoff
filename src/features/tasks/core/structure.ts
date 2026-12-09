// タスクの置き場のものを作る・名前を変える・消す（番号を付けてフォルダを作る・受け箱の候補をフォルダへ移す）と、ノートの移動・ゴミ箱への追従。
// フォルダとファイルの操作はノートの操作の道を通す（ノートのチャットが付いていき、知らせの notes も出る）
import fs from "node:fs/promises";
import type { Project } from "@shared/projects/types";
import type { Actor, InboxItem, NewInboxBody, NewTaskBody } from "@shared/tasks/types";
import { TASK_ROOT, inboxNotePath, inboxRelOf, safeTaskName, taskFolderItself, taskFolderName, taskFolderPath } from "@shared/tasks/names";
import { isUnder } from "@shared/foundation/path";
import { Conflict, Invalid } from "@/foundation/core/errors";
import type { TaskRow } from "./db/tasks";
import { taskNameOf, type TaskNotes, type TaskService } from "./service";

/** 見出し（受け箱の中のフォルダ）の形をそろえる（「/」で区切った名前ごとに使えない文字を置き換え、空の名前は除く） */
function normalizeHeading(heading: string): string | null {
  const parts = heading
    .split("/")
    .map((p) => safeTaskName(p))
    .filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join("/") : null;
}

export interface TaskStructureDeps {
  service: TaskService;
  notes: TaskNotes;
  /** プロジェクトを引く（ノートの知らせから。消したプロジェクトは undefined） */
  project(id: number): Project | undefined;
  /** タスクのチャットの ID（消す前に、知らせ直すチャットを覚える） */
  chatIdsOf(project: Project, task: TaskRow): number[];
  republishChats(chatIds: readonly number[]): void;
}

export type TaskStructure = ReturnType<typeof createTaskStructure>;

export function createTaskStructure(d: TaskStructureDeps) {
  const s = d.service;
  const { notes } = d;

  /** 受け箱の候補（rel。フォルダならその中のもの）を受け箱から外したあと（状態の行を消し、まだ押されていない確かめを合わなくなった扱いにする） */
  const leftInbox = (project: Project, rel: string): void => {
    s.inbox.removeUnder(project.id, rel);
    for (const p of s.records.proposals.pendingOf(project.id)) if (p.inbox_path !== null && isUnder(p.inbox_path, rel)) s.records.proposals.resolve(p.id, "stale");
    void s.backupInbox(project);
  };

  return {
    /** 受け箱に候補を入れる（受け箱/見出し/タイトル.md） */
    async addInbox(project: Project, body: NewInboxBody): Promise<InboxItem> {
      const title = safeTaskName(body.title);
      if (!title) throw new Invalid("タイトルを入れてください");
      const heading = body.heading ? normalizeHeading(body.heading) : null;
      const rel = heading ? `${heading}/${title}.md` : `${title}.md`;
      await notes.create(project, inboxNotePath(rel), { dir: false, content: body.content ?? "" });
      // 同じパスの前の候補（外で消された・動かされたもの）の状態と確かめは引き継がない
      if (s.inbox.get(project.id, rel) || s.records.proposals.pendingOf(project.id).some((p) => p.inbox_path === rel)) leftInbox(project, rel);
      s.changed(project, null);
      return s.inboxItem(project, rel);
    },

    /** 受け箱の候補のタイトル・見出しを変える（heading: null は直下・省けば同じ）。ノートの移動の道なので、状態・確かめ・ノートのチャットは noteMoved で付いていく */
    async moveInbox(project: Project, rel: string, to: { title?: string; heading?: string | null }): Promise<InboxItem> {
      const item = await s.inboxItem(project, rel);
      const title = to.title === undefined ? item.name : safeTaskName(to.title);
      if (!title) throw new Invalid("タイトルを入れてください");
      const heading = to.heading === undefined ? item.heading : to.heading === null ? null : normalizeHeading(to.heading);
      const next = heading ? `${heading}/${title}.md` : `${title}.md`;
      if (next === rel) return item;
      await notes.move(project, inboxNotePath(rel), inboxNotePath(next));
      s.changed(project, null);
      return s.inboxItem(project, next);
    },

    /** 受け箱の候補を Kickoff のゴミ箱へ入れる（状態の行と確かめは noteTrashed が外す） */
    async trashInbox(project: Project, rel: string): Promise<void> {
      await s.inboxItem(project, rel);
      await notes.trash(project, inboxNotePath(rel));
    },

    /** タスクを作る（次の番号のフォルダを作って検討中に。受け箱の候補からなら .md をフォルダへ移し、候補のノートのチャットも付いてくる） */
    create(project: Project, body: NewTaskBody, actor: Actor): Promise<TaskRow> {
      return s.serial(project.id, async () => {
        let fromRel: string | null = null;
        let name: string | null;
        if (body.from_inbox !== undefined) {
          fromRel = body.from_inbox;
          const item = await s.inboxItem(project, fromRel);
          if (item.state !== "open") throw new Conflict("済・取消の候補は、戻してからタスクにしてください");
          name = safeTaskName(item.name);
        } else name = safeTaskName(body.name);
        if (!name) throw new Invalid("名前を入れてください");
        const number = await s.nextNumber(project);
        const folder = taskFolderName(number, name);
        await notes.create(project, taskFolderPath(folder), { dir: true });
        try {
          if (fromRel !== null) await notes.move(project, inboxNotePath(fromRel), taskFolderPath(folder, `${name}.md`));
          else await notes.create(project, taskFolderPath(folder, `${name}.md`), { dir: false, content: "" });
        } catch (err) {
          // 作りかけのフォルダは残さない（番号付きのフォルダが取り込み待ちに出ないように）
          await notes.trash(project, taskFolderPath(folder)).catch(() => undefined);
          throw err;
        }
        const row = s.tasks.insert({ project_id: project.id, number, folder, state: "considering" });
        s.records.events.add(row.id, actor, { kind: "created", from_inbox: fromRel });
        await s.afterTaskChange(project, row, { chats: true });
        return row;
      });
    },

    /** 名前を変える（フォルダと、中のフォルダと同じ名前のファイル。番号は変えない） */
    rename(project: Project, number: number, newName: string, actor: Actor): Promise<TaskRow> {
      return s.serial(project.id, async () => {
        const t = s.require(project, number);
        const name = safeTaskName(newName);
        if (!name) throw new Invalid("名前を入れてください");
        const oldName = taskNameOf(t.folder);
        const folder = taskFolderName(t.number, name);
        if (folder === t.folder) return t;
        const { summary } = await s.summaryOf(project, number);
        if (summary.folder_missing) throw new Conflict("フォルダが見つからないので、名前を変えられません");
        const current = s.require(project, number).folder;
        // 中のフォルダと同じ名前のファイル（拡張子は問わない）を先に変える
        const entries = await fs.readdir(s.folderPathOf(project, current), { withFileTypes: true });
        for (const e of entries) {
          if (!e.isFile() || e.name.startsWith(".")) continue;
          const dot = e.name.lastIndexOf(".");
          const [stem, ext] = dot > 0 ? [e.name.slice(0, dot), e.name.slice(dot)] : [e.name, ""];
          if (stem === oldName) await notes.move(project, taskFolderPath(current, e.name), taskFolderPath(current, `${name}${ext}`));
        }
        await notes.move(project, taskFolderPath(current), taskFolderPath(folder));
        const row = s.tasks.update(t.id, { folder });
        s.records.events.add(t.id, actor, { kind: "renamed", from: oldName, to: name });
        await s.afterTaskChange(project, row, { chats: true });
        return row;
      });
    },

    /** タスクを消す（フォルダを Kickoff のゴミ箱へ。中のファイルのノートのチャットも一緒に入る。管理の情報を消し、つないだチャットはつながりだけ外す。番号は空けたまま） */
    remove(project: Project, number: number): Promise<void> {
      return s.serial(project.id, async () => {
        const { row, summary } = await s.summaryOf(project, number);
        const chatIds = d.chatIdsOf(project, row);
        if (!summary.folder_missing) await notes.trash(project, taskFolderPath(row.folder));
        s.tasks.remove(row.id);
        s.changed(project, number);
        d.republishChats(chatIds);
      });
    },

    /** ノートを動かしたあと（受け箱の候補・タスクのフォルダ・参考資料のノートを付け替える。ノートの操作の中から同期で呼ばれる） */
    noteMoved(e: { project_id: number; from: string; to: string }): void {
      const project = d.project(e.project_id);
      if (!project) return;
      const fromRel = inboxRelOf(e.from);
      const toRel = inboxRelOf(e.to);
      if (fromRel) {
        if (toRel) {
          s.inbox.move(project.id, fromRel, toRel);
          s.records.proposals.moveInbox(project.id, fromRel, toRel);
          void s.backupInbox(project);
        } else leftInbox(project, fromRel);
      }
      const fromFolder = taskFolderItself(e.from);
      const task = fromFolder ? s.tasks.list(project.id).find((t) => t.folder === fromFolder) : undefined;
      const toFolder = taskFolderItself(e.to);
      if (task && toFolder && toFolder !== task.folder) {
        const row = s.tasks.update(task.id, { folder: toFolder });
        void s.afterTaskChange(project, row, { chats: true });
      }
      for (const taskId of s.tasks.refs.moveNote(project.id, e.from, e.to)) void s.backupTask(project, taskId);
      if (isUnder(e.from, TASK_ROOT) || isUnder(e.to, TASK_ROOT)) s.changed(project, null);
    },

    /** ノートをゴミ箱へ入れたあと（受け箱の候補なら外す。タスクのフォルダなら「フォルダが見つからない」になる） */
    noteTrashed(e: { project_id: number; path: string }): void {
      const project = d.project(e.project_id);
      if (!project) return;
      const rel = inboxRelOf(e.path);
      if (rel) leftInbox(project, rel);
      if (isUnder(e.path, TASK_ROOT)) s.changed(project, null);
    },
  };
}
