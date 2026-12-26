// タスクの置き場のものを作る・名前を変える・消す（番号を付けてフォルダを作る・タスク候補をフォルダへ移す）と、ノートの移動・ゴミ箱への追従。
// フォルダとファイルの操作はノートの操作の道を通す（ノートのチャットが付いていき、知らせの notes も出る）
import path from "node:path";
import { taskNumberLabel } from "@shared/chat/chatTask";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import type { NewCandidateBody } from "@shared/tasks/candidateBodies";
import type { Actor, CandidateEvent, CandidateItem, NewTaskBody } from "@shared/tasks/types";
import { SPEC_DIR, TASK_ROOT, candidateItemName, candidateNotePath, candidateRelOf, parseTaskFolder, safeTaskName, specFilePath, taskFolderItself, taskFolderName, taskFolderPath, taskNameOf } from "@shared/tasks/names";
import { isUnder, joinPath } from "@shared/foundation/path";
import { Conflict, Invalid } from "@/foundation/core/errors";
import { takenByOther } from "@/foundation/core/files/folderFiles";
import type { Log } from "@/foundation/core/kernel";
import type { TaskRow } from "./db/tasks";
import { hasSpecNamed, moveTaskFolder } from "./folderRename";
import { createCandidateFollow } from "./candidateFollow";
import { createCandidateFolders } from "./candidateFolders";
import { createNumbered } from "./candidateNumbering";
import type { ReservedRequests } from "./reservedRequests";
import type { TaskNotes, TaskService } from "./service";

/**
 * ほかのプロジェクト（共通のノートを含む）へ動かせない理由。番号はプロジェクトごとなので、番号付きのタスクのフォルダ（取り込み待ちも）は移さない
 * （タスクの置き場そのものは、守るフォルダとして notes が断る）。タスク候補と、タスクのフォルダの中のファイルは動かせる（動かせるなら null）。
 * 移す先で作ったタスクの参考資料に、元のタスクを足せる（ほかのプロジェクトのタスクは番号の前に元のプロジェクトの名前）と案内する
 */
export function transferRefusalOf(from: string, source: Pick<Project, "name">, target: Pick<Project, "kind">): string | null {
  // 利用者には共通はプロジェクトに見えないので、行き先の呼び方を分ける
  const common = isCommonProject(target);
  const where = common ? "共通のノート" : "ほかのプロジェクト";
  const folder = taskFolderItself(from);
  const parsed = folder === null ? null : parseTaskFolder(folder);
  if (folder === null || parsed === null) return null;
  return `番号付きのタスクのフォルダ「${folder}」は、${where}へ移せません（番号はプロジェクトごとです）。要るときは${common ? "共通" : "移す先"}で新しくタスクを作り、参考資料にタスク「${taskNumberLabel(parsed.number, source.name)}」を足してください`;
}

export interface TaskStructureDeps {
  service: TaskService;
  notes: TaskNotes;
  /** 作業場所を移してから始める予約（タスクを消す前に取りやめる） */
  reserved: Pick<ReservedRequests, "cancelOf">;
  log: Log;
  /** プロジェクトを引く（ノートの知らせから。消したプロジェクトは undefined） */
  project(id: number): Project | undefined;
  /** タスクのチャットの ID（消す前に、知らせ直すチャットを覚える） */
  chatIdsOf(project: Project, task: TaskRow): number[];
  republishChats(chatIds: readonly number[]): void;
  /** タスクのチャットの作業場所のブランチを記録する（つなぐ操作を通らずに、タスクのチャットが増えたとき） */
  recordBranches(project: Project, task: TaskRow): void;
}

export type TaskStructure = ReturnType<typeof createTaskStructure>;

export function createTaskStructure(d: TaskStructureDeps) {
  const s = d.service;
  const { notes } = d;

  /** 参考資料のノートを付け替えた・ノートがなくなったタスクの 1 件の画面に取り直させる（パスと、見つからないかを読み直す） */
  const refsChanged = (project: Project, taskIds: readonly number[]): void => {
    for (const id of taskIds) {
      const t = s.tasks.byId(id);
      if (t) s.changed(project, t.number);
    }
  };
  const candidates = createCandidateFollow(s);
  const folders = createCandidateFolders(s, notes);

  /** 足す候補のパス（入れるフォルダは、いまあるものならその名前） */
  const newCandidatePath = async (project: Project, to: Pick<NewCandidateBody, "title" | "heading">): Promise<string> => {
    const title = safeTaskName(to.title);
    if (!title) throw new Invalid("タイトルを入れてください");
    return joinPath(to.heading ? await folders.target(project, to.heading) : null, `${title}.md`);
  };

  /** 候補 rel を動かしたあとのパス（title を省けば同じ名前・heading を省けば同じフォルダ、null は直下。候補がなければ 404） */
  const movedCandidatePath = async (project: Project, rel: string, to: { title?: string; heading?: string | null }): Promise<string> => {
    const item = await s.candidateItem(project, rel);
    const title = to.title === undefined ? item.name : safeTaskName(to.title);
    if (!title) throw new Invalid("タイトルを入れてください");
    const heading = to.heading === undefined ? item.heading : to.heading === null ? null : await folders.target(project, to.heading);
    return joinPath(heading, `${title}.md`);
  };

  return {
    /** タスク候補の中のフォルダを作る・名前を変える・ゴミ箱へ入れる */
    folders,

    newCandidatePath,
    movedCandidatePath,

    /** タスク候補のフォルダの中の at に、動かす元 from（新しく作るなら null）とは別のものがあれば 409（AI の承認を聞く前に確かめる。どれもタスク候補のフォルダからの相対） */
    async refuseTaken(project: Project, from: string | null, at: string): Promise<void> {
      const dir = s.candidateDirOf(project);
      if (await takenByOther(from === null ? null : path.join(dir, from), path.join(dir, at))) throw new Conflict(`タスク候補のフォルダに「${at}」はもうあります`);
    },

    /**
     * タスク候補を入れる（_candidates/見出し/タイトル.md）。ノートを作る道なので、入れたのが人か AI かの記録と、同じパスの前の候補（外で消された・動かされたもの）の
     * 状態・記録・確かめを消すのは、作った知らせ（noteCreated）がする。numbered なら、フォルダの中を読んでから作るまでを続けて行う（2 回続けて頼まれても同じ番号を選ばないように）
     */
    async addCandidate(project: Project, body: NewCandidateBody, actor: Actor): Promise<CandidateItem> {
      // 名前が使えないなら、置き場を作り直すかを聞く前に断る
      if (!safeTaskName(body.title)) throw new Invalid("タイトルを入れてください");
      await notes.ensureFolder(project, TASK_ROOT, body.create_folder ?? false);
      const make = async (rel: string): Promise<string> => {
        await notes.create(project, candidateNotePath(rel), { dir: false, content: body.content ?? "" }, actor);
        return rel;
      };
      const makeNumbered = async (): Promise<string> => {
        const title = candidateItemName(await newCandidatePath(project, { title: body.title }));
        const heading = body.heading ? await folders.existing(project, body.heading) : null;
        const dir = path.join(s.candidateDirOf(project), heading ?? "");
        return joinPath(heading, await createNumbered(dir, title, ".md", (file) => make(joinPath(heading, file))));
      };
      const rel = body.numbered ? await s.serial(project.id, makeNumbered) : await make(await newCandidatePath(project, body));
      s.changed(project, null);
      return s.candidateItem(project, rel);
    },

    /**
     * タスク候補のタイトル・見出しを変える（heading: null は直下・省けば同じ）。ノートの移動の道なので、状態・記録・確かめ・ノートのチャットは noteMoved で付いていき、
     * 変えたのが人か AI かの記録も noteMoved が足す（ノートの一覧で変えたときと同じ）
     */
    async moveCandidate(project: Project, rel: string, to: { title?: string; heading?: string | null }, actor: Actor): Promise<CandidateItem> {
      const next = await movedCandidatePath(project, rel, to);
      if (next === rel) return s.candidateItem(project, rel);
      await notes.move(project, candidateNotePath(rel), candidateNotePath(next), actor);
      s.changed(project, null);
      return s.candidateItem(project, next);
    },

    /** タスク候補を Kickoff のゴミ箱へ入れる（状態の行と確かめは noteTrashed が外す） */
    async trashCandidate(project: Project, rel: string): Promise<void> {
      await s.candidateItem(project, rel);
      await notes.trash(project, candidateNotePath(rel));
    },

    /** タスクを作る（次の番号のフォルダと仕様書のフォルダを作って仕様作成に。タスク候補からなら .md を仕様書にし、候補のノートのチャットも付いてくる） */
    create(project: Project, body: NewTaskBody, actor: Actor): Promise<TaskRow> {
      return s.serial(project.id, async () => {
        let fromRel: string | null = null;
        let name: string | null;
        // 候補の記録（.md を移すと noteMoved がタスク候補から外して消すので、先に読んでおく）
        let candidateEvents: readonly CandidateEvent[] = [];
        if (body.from_candidate !== undefined) {
          fromRel = body.from_candidate;
          const item = await s.candidateItem(project, fromRel);
          if (item.state !== "open") throw new Conflict("完了・取消の候補は、戻してからタスク化してください");
          name = safeTaskName(item.name);
          candidateEvents = item.events;
        } else name = safeTaskName(body.name);
        if (!name) throw new Invalid("名前を入れてください");
        await notes.ensureFolder(project, TASK_ROOT, body.create_folder ?? false);
        const number = await s.nextNumber(project);
        const folder = taskFolderName(number, name);
        await notes.create(project, taskFolderPath(folder), { dir: true });
        try {
          await notes.create(project, taskFolderPath(folder, SPEC_DIR), { dir: true });
          if (fromRel !== null) await notes.move(project, candidateNotePath(fromRel), taskFolderPath(folder, specFilePath(name)));
          else await notes.create(project, taskFolderPath(folder, specFilePath(name)), { dir: false, content: "" });
        } catch (err) {
          // 作りかけのフォルダは残さない（番号付きのフォルダが取り込み待ちに出ないように）
          await notes.trash(project, taskFolderPath(folder)).catch(() => undefined);
          throw err;
        }
        const row = s.tasks.insert({ project_id: project.id, number, folder, state: "spec_writing" });
        // タスク候補にあったときの記録を元の人と時刻のまま先に写す（記録が時刻の順に並ぶように）
        s.records.events.fromCandidate(row.id, candidateEvents);
        s.records.events.add(row.id, actor, { kind: "created", from_candidate: fromRel });
        await s.afterTaskChange(project, row, { chats: true });
        // 候補のノートのチャットは、.md を移した知らせ（noteMoved）の時点ではまだタスクの行がない
        d.recordBranches(project, row);
        return row;
      });
    },

    /** 名前を変える（フォルダと、タスクと同じ名前の仕様書。番号は変えない） */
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
        try {
          return await s.selfMoves.run(project, async (move) => {
            move.own(current);
            await moveTaskFolder(notes, project, { dir: s.folderPathOf(project, current), from: current, to: folder, fromName: oldName, toName: name });
            const row = s.tasks.update(t.id, { folder });
            s.records.events.add(t.id, actor, { kind: "renamed", from: oldName, to: name });
            return row;
          });
        } finally {
          // 動かしている間の noteMoved は行を覚え直すだけなので、フォルダが変わっていれば（途中で止まっても）控えとチャットの知らせはここで 1 回だけ出す
          const now = s.tasks.byId(t.id);
          if (now && now.folder !== current) await s.afterTaskChange(project, now, { chats: true });
        }
      });
    },

    /** タスクを消す（フォルダを Kickoff のゴミ箱へ。中のファイルのノートのチャットも一緒に入る。管理の情報を消し、つないだチャットはつながりだけ外す。番号は空けたまま） */
    remove(project: Project, number: number): Promise<void> {
      return s.serial(project.id, async () => {
        const { row, summary } = await s.summaryOf(project, number);
        // 片付けの途中で消すと、結果の行き先がなくなる
        s.closing.refuse(row.id);
        // 作業場所を移してから始める予約は、行を消す前に取りやめる（消したあとでは、頼む前の状態へ戻せない）。始める前の空のチャットはゴミ箱へ入るので、つないだチャットはあとで数える
        await d.reserved.cancelOf(row.id);
        const chatIds = d.chatIdsOf(project, row);
        if (!summary.folder_missing) {
          // ゴミ箱から戻して取り込めるように、DB の行を消す前のいまの中身で控えを書き終えてから移す（待たずに移すと、書く先のフォルダがなくなる。書けなくても消すのは止めない）
          await s.backupTask(project, row.id);
          await notes.trash(project, taskFolderPath(row.folder), "user");
        }
        s.tasks.remove(row.id);
        s.deleted(project, number);
        d.republishChats(chatIds);
        s.announceWaiters(project, [number]);
      });
    },

    /** ノート・フォルダを作った・外から入れたあと（タスク候補の中なら、そのパスにあった前の候補の残りを消し、入れた記録を足す。ノートの操作の中から同期で呼ばれる） */
    noteCreated(e: { project_id: number; path: string; by: Actor | null }): void {
      const project = d.project(e.project_id);
      const rel = candidateRelOf(e.path);
      if (project && rel !== null) candidates.appeared(project, rel, e.by);
    },

    /**
     * ノートを動かしたあと（タスク候補・タスクのフォルダ・参考資料のノートを付け替える。ノートの操作の中から同期で呼ばれる）。
     * Kickoff が自分で動かしているフォルダ（selfMoves）なら行を覚え直すだけにし、控えと知らせは動かした操作に任せる（ノートの一覧で変えたときはここで出す）
     */
    noteMoved(e: { project_id: number; from: string; to: string; by: Actor | null }): void {
      const project = d.project(e.project_id);
      if (!project) return;
      const self = s.selfMoves.claim(project.id, e.from);
      const fromRel = candidateRelOf(e.from);
      const toRel = candidateRelOf(e.to);
      // タスク候補そのもの（""）も見出しのフォルダと同じに扱う（外へ出れば中の候補はタスク候補のフォルダから出て、外から来れば現れる）
      if (fromRel !== null && toRel !== null) candidates.movedWithin(project, fromRel, toRel, e.by);
      else if (fromRel !== null) candidates.left(project, fromRel);
      else if (toRel !== null) candidates.appeared(project, toRel, e.by);
      const fromFolder = taskFolderItself(e.from);
      const task = fromFolder ? s.tasks.byFolder(project.id, fromFolder) : undefined;
      const toFolder = taskFolderItself(e.to);
      if (task && toFolder && toFolder !== task.folder) {
        const row = s.tasks.update(task.id, { folder: toFolder });
        // 名前を変える操作・取り込みは中のファイルを先に変え、控えと知らせも自分で出すので、ここでは行を覚え直すだけ
        if (!self) {
          void s.afterTaskChange(project, row, { chats: true });
          // ノートの一覧で名前を変えたときも、タスクと同じ名前の仕様書を合わせる（名前を変える操作と同じ）。ノートの操作の中なので、終わってから 1 つずつ流す。
          // 同じ名前のファイルがもうあれば上書きせずに残す
          const [fromName, toName] = [taskNameOf(task.folder), taskNameOf(toFolder)];
          if (fromName !== toName && hasSpecNamed(s.folderPathOf(project, toFolder), fromName))
            void s
              .serial(project.id, () => moveTaskFolder(notes, project, { dir: s.folderPathOf(project, toFolder), from: toFolder, to: toFolder, fromName, toName }))
              .catch((err) => d.log.warn("タスクと同じ名前の仕様書の名前を変えられませんでした", err));
        }
      }
      // ノートのチャットは、タスクのフォルダに入るだけでつながる（候補・ほかのタスクのフォルダからも）。タスクのフォルダそのものの名前を変えたときは、つながりは変わらない
      const entered = !task && isUnder(e.to, TASK_ROOT) ? s.tasks.list(project.id).find((t) => isUnder(e.to, taskFolderPath(t.folder)) && !isUnder(e.from, taskFolderPath(t.folder))) : undefined;
      if (entered) d.recordBranches(project, entered);
      const pointing = s.tasks.refs.moveNote(project.id, e.from, e.to);
      for (const taskId of pointing) void s.backupTask(project, taskId);
      // Kickoff が動かしている間の一覧の知らせは、claim で預かり、動かした操作が終わりに 1 回だけ出す
      if (self) return;
      if (isUnder(e.from, TASK_ROOT) || isUnder(e.to, TASK_ROOT)) s.changed(project, null);
      else refsChanged(project, pointing);
    },

    /** ノートをほかのプロジェクトへ動かしたあと（タスク候補は、行き先のタスク候補へ入れたなら状態の行を運び、元のタスク候補からは外す） */
    noteMovedAcross(e: { project_id: number; from: string; to_project_id: number; to: string; by: Actor | null }): void {
      const source = d.project(e.project_id);
      const target = d.project(e.to_project_id);
      const fromRel = candidateRelOf(e.from);
      const toRel = candidateRelOf(e.to);
      if (target && toRel !== null) candidates.carried(e.project_id, fromRel, target, toRel, e.by);
      if (source && fromRel !== null) candidates.left(source, fromRel);
      if (source && isUnder(e.from, TASK_ROOT)) s.changed(source, null);
      else if (source) refsChanged(source, s.tasks.refs.taskIdsPointingAt(source.id, e.from));
      if (target && isUnder(e.to, TASK_ROOT)) s.changed(target, null);
    },

    /** ノートをゴミ箱へ入れたあと（タスク候補なら外す。タスクのフォルダなら「フォルダが見つからない」になる） */
    noteTrashed(e: { project_id: number; path: string }): void {
      const project = d.project(e.project_id);
      if (!project) return;
      const rel = candidateRelOf(e.path);
      if (rel !== null) candidates.left(project, rel);
      if (isUnder(e.path, TASK_ROOT)) s.changed(project, null);
      else refsChanged(project, s.tasks.refs.taskIdsPointingAt(project.id, e.path));
    },
  };
}
