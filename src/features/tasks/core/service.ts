// タスクの芯: DB の店・置き場のフォルダ・控え・知らせを合わせる。操作（structure.ts・edits.ts・proposals.ts）・ルート・AI のツールはここを通す。
// 一覧・1 件の画面・探すの組み立ては serviceViews.ts（同じ TaskService に並べる）
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Project } from "@shared/projects/types";
import type { BusEvent } from "@shared/foundation/contract";
import { createSerial } from "@shared/foundation/serial";
import type { Chat } from "@shared/chat/types";
import { CANDIDATE_FOLDER, TASK_ROOT } from "@shared/tasks/names";
import type { TaskChatMove } from "@shared/tasks/startDraft";
import type { Actor } from "@shared/tasks/types";
import type { ImplWorkplaceResolution } from "@shared/tasks/workplace";
import type { Clock } from "@/foundation/core/clock";
import { NotFound } from "@/foundation/core/errors";
import type { Log } from "@/foundation/core/kernel";
import { createTaskBranchSettingsStore } from "./db/branchSettings";
import { createCandidateStore } from "./db/candidates";
import { createGitHubLinkStore } from "./db/githubLinks";
import { createLinkStore } from "./db/links";
import { createTaskRecords } from "./db/records";
import { createReviewStore } from "./db/reviews";
import { createStartDraftStore } from "./db/startDrafts";
import { createStepStore } from "./db/steps";
import { createTaskBranchStore } from "./db/taskBranches";
import { createTaskStore, type TaskRow } from "./db/tasks";
import { createWaitStore } from "./db/waits";
import { backupNumberOf, readTaskBackup, refreshOutdatedBackup, taskBackupOf, writeCandidateBackup, writeTaskBackup, type TaskBackupRead } from "./backup";
import { largestNumber, resolveFolders, scanTaskRoot, type FolderResolution, type TaskRootScan } from "./folders";
import { carryOverLegacyCandidates } from "./candidateCarryOver";
import type { ImportChats } from "./pending";
import { createSelfMoves } from "./selfMoves";
import type { TaskLocks } from "./locks";
import { createServiceViews } from "./serviceViews";
import type { TaskClosingJobs } from "./closing/jobs";

/** ノートの機能から借りるもの（ノートの操作と同じ道で、ノートのチャットの付け替えと notes も出る。by は人か AI か（タスク候補の記録。残さない操作では省く）） */
export interface TaskNotes {
  dirOf(project: Project): string;
  create(project: Project, file: string, kind: { dir: boolean; content?: string }, by?: Actor): Promise<unknown>;
  move(project: Project, from: string, to: string, by?: Actor): Promise<unknown>;
  trash(project: Project, file: string, by?: Actor): Promise<string>;
  /** 外での変更も知らせの notes で知らせるよう、ノートのフォルダを見張る */
  watch(project: Project): void;
}

export interface TaskServiceDeps {
  db: DatabaseSync;
  clock: Clock;
  log: Log;
  publish(event: BusEvent): void;
  notes: TaskNotes;
  /** タスクのチャット（直につないだもの・その子孫・フォルダの中のファイルのノートのチャット。アーカイブしたものも） */
  chatsOf(project: Project, task: TaskRow): Chat[];
  /** タスクの名前・状態・フォルダが変わったとき、タスクのチャットの表示を知らせ直す（previous = 変える前のタスクのチャットの ID。外れたものも知らせる） */
  chatsChanged(project: Project, taskIds: readonly number[], previous?: readonly number[]): void;
  /** 番号ごとの、取り込むときにつなぐチャット（取り込み待ちの一覧に添える） */
  importChats: ImportChats;
  /** タスクの実装作業場所を解決する（記録済みの有効性検証と過去タスクの補完） */
  implWorkplaceOf(project: Project, task: TaskRow): Promise<ImplWorkplaceResolution>;
  /** そのチャットの、まだ移っていない予約の移す先（1 件の画面に出す。なければ null） */
  chatMoveOf(chatId: number): TaskChatMove | null;
  /** ロック（要約に載せる。状態の変更・頼むボタン・AI のツールも、ここから読む） */
  locks: TaskLocks;
  /** 片付けている途中のタスクと前回の結果（途中のタスクを変える操作は、ここで断る） */
  closing: TaskClosingJobs;
}

export type TaskService = ReturnType<typeof createTaskService>;

/** 置き場を読んで DB と合わせた結果（覚えたフォルダでないものの控えはないものも null で入れる。tasks は合わせたあとのタスク） */
export interface TaskSync {
  scan: TaskRootScan;
  resolution: FolderResolution;
  backups: ReadonlyMap<string, TaskBackupRead>;
  backupNumbers: ReadonlyMap<string, number>;
  tasks: readonly TaskRow[];
}

function createServiceCore(deps: TaskServiceDeps) {
  const { db, clock, log } = deps;
  const tasks = createTaskStore(db, clock);
  const steps = createStepStore(db, clock);
  const records = createTaskRecords(db, clock);
  const reviews = createReviewStore(db, clock);
  const githubLinks = createGitHubLinkStore(db, clock);
  const candidates = createCandidateStore(db, clock);
  const links = createLinkStore(db, clock);
  const branchSettings = createTaskBranchSettingsStore(db);
  const branches = createTaskBranchStore(db);
  const waits = createWaitStore(db, clock);
  const startDrafts = createStartDraftStore(db, clock);
  // 番号を付ける・名前を変える・消す・取り込むは、プロジェクトごとに 1 つずつ流す（同じ番号を 2 つのフォルダに付けないため）
  const serial = createSerial<number>();
  // 控えは同じものへの書き込みを順に流す（古い中身があとから書かれないように、前の終わりを待っていまの中身で書く）。書けなくても操作は止めず、残すだけ
  const backups = createSerial<string>();
  const writer = (key: string, write: () => Promise<void>): Promise<void> => backups(key, write).catch((err: unknown) => log.warn("タスクの控えを書けませんでした", err));

  const rootOf = (project: Project): string => path.join(deps.notes.dirOf(project), TASK_ROOT);
  const folderPathOf = (project: Project, folder: string): string => path.join(rootOf(project), folder);
  /** タスク候補の絶対パス */
  const candidateDirOf = (project: Project): string => folderPathOf(project, CANDIDATE_FOLDER);

  const require = (project: Project, number: number): TaskRow => {
    const t = tasks.get(project.id, number);
    if (!t) throw new NotFound(`タスク ${number} が見つかりません`);
    return t;
  };

  const changed = (project: Project, number: number | null): void => deps.publish({ type: "tasks", project_id: project.id, number });
  const deleted = (project: Project, number: number): void => deps.publish({ type: "tasks", project_id: project.id, number, deleted: true });
  /** タスクの行の知らせ（プロジェクトを引かずに出す。ほかのプロジェクトのタスクを一緒に変えたとき） */
  const changedRow = (t: Pick<TaskRow, "project_id" | "number">): void => deps.publish({ type: "tasks", project_id: t.project_id, number: t.number });
  const selfMoves = createSelfMoves((project) => changed(project, null));

  /** タスクの控えの中身（いまの DB の中身） */
  const backupOf = (t: TaskRow) =>
    taskBackupOf(t, steps.lists.list(t.id), steps.list(t.id), tasks.refs.list(t.id), records.events.stateChanges(t.id), {
      reviews: reviews.listReviews(t.id),
      viewpoints: reviews.viewpoints.listViewpoints(t.id),
      findings: reviews.listFindings(t.id),
      githubLinks: githubLinks.list(t.id),
      branches: branches.list(t.id),
      waits: waits.list(t.id),
    });

  /** タスクの控えを書き直す（同じタスクへの書き込みは順に。書く時点の DB の中身で書く） */
  const backupTask = (project: Project, taskId: number): Promise<void> =>
    writer(`task:${taskId}`, async () => {
      const t = tasks.byId(taskId);
      if (t) await writeTaskBackup(folderPathOf(project, t.folder), backupOf(t));
    });

  /** 起動したとき、DB にあるタスクの前の版の控えを、いまの版に書き直す（決まりは refreshOutdatedBackup。控えを書くのと同じ順番待ちに並べる） */
  const refreshBackups = async (project: Project): Promise<void> => {
    for (const { id } of tasks.list(project.id)) {
      await writer(`task:${id}`, async () => {
        const t = tasks.byId(id);
        // 中身は書き直すと決まった時点の行から作る（控えを読むあいだに変わっていても、いまの中身で書く）
        if (t)
          await refreshOutdatedBackup(folderPathOf(project, t.folder), () => {
            const now = tasks.byId(id);
            return now ? backupOf(now) : null;
          });
      });
    }
  };

  /** タスク候補の控えを書き直す（候補の状態と記録） */
  const backupCandidate = (project: Project): Promise<void> =>
    writer(`candidates:${project.id}`, async () => {
      const items = candidates.list(project.id).map(({ path: p, state, cancel_reason, state_changed_at }) => ({ path: p, state, cancel_reason, state_changed_at }));
      const events = candidates.events(project.id).map(({ path: p, actor, created_at, detail }) => ({ path: p, actor, at: created_at, detail }));
      await writeCandidateBackup(candidateDirOf(project), { kind: "kickoff-candidate", version: 1, items, events });
    });

  /**
   * タスクの名前・状態・あるかないかが変わったあと、その完了を待っているタスクとそのチャットを知らせ直す（待つ側の行は変わらないので、控えは書き直さない）。
   * 相手の変わる道を足したら、afterTaskChange の chats を通すか、ここを呼ぶ
   */
  const announceWaiters = (project: Project, numbers: readonly number[]): void => {
    const waiters = waits.waitersOf(project.id, numbers);
    for (const w of waiters) changed(project, w.number);
    if (waiters.length > 0) deps.chatsChanged(project, waiters.map((w) => w.id));
  };

  /** タスクを変えたあと（控え・知らせ。名前・状態が変わったなら、タスクのチャットの表示と、完了を待っているタスクも） */
  const afterTaskChange = async (project: Project, t: TaskRow, opts: { chats?: boolean } = {}): Promise<void> => {
    await backupTask(project, t.id);
    changed(project, t.number);
    if (!opts.chats) return;
    deps.chatsChanged(project, [t.id]);
    announceWaiters(project, [t.number]);
  };

  // 前の呼び名の置き場の引き継ぎ（プロジェクトごとに 1 回。同時に読み直しても 1 つの引き継ぎを待つ。できなければ次の読み直しでもう一度）
  const carrying = new Map<number, Promise<void>>();
  const carryOver = (project: Project): Promise<void> => {
    const running = carrying.get(project.id);
    if (running) return running;
    const work = carryOverLegacyCandidates(deps.notes, project, rootOf(project)).catch((err: unknown) => {
      carrying.delete(project.id);
      log.warn("タスク候補の前の置き場を引き継げませんでした", err);
    });
    carrying.set(project.id, work);
    return work;
  };

  /**
   * 置き場を読み、DB のタスクのフォルダと合わせる（名前の変わったフォルダは覚え直し、控えとチャットの表示も直す）。
   * 覚えたフォルダでないものだけ控えを読む（取り込み待ち・名前の変わったもの。読んだ控えは取り込み待ちの一覧と取り込みが使い回す）
   */
  const sync = async (project: Project): Promise<TaskSync> => {
    deps.notes.watch(project);
    await carryOver(project);
    const root = rootOf(project);
    const scan = await scanTaskRoot(root);
    const known = tasks.list(project.id);
    const names = new Set(known.map((t) => t.folder));
    const unknown = scan.folders.filter((f) => !names.has(f.name));
    const read = await Promise.all(unknown.map((f) => readTaskBackup(path.join(root, f.name))));
    const backups = new Map(unknown.map((f, i): [string, TaskBackupRead] => [f.name, read[i] ?? { kind: "none" }]));
    const backupNumbers = new Map(
      [...backups].flatMap(([name, r]): [string, number][] => {
        const number = backupNumberOf(r);
        return number === null ? [] : [[name, number]];
      }),
    );
    const resolution = resolveFolders(known, scan.folders, backupNumbers);
    const moves = known.flatMap((t) => {
      const folder = resolution.found.get(t.id);
      return folder && folder !== t.folder ? [{ t, folder }] : [];
    });
    if (moves.length === 0) return { scan, resolution, backups, backupNumbers, tasks: known };
    // 外で名前を変えたフォルダの中のノートのチャットは付いてこない（ノートの場所が古いまま）ので、覚え直す前のタスクのチャットも知らせ直す
    const before = moves.flatMap(({ t }) => deps.chatsOf(project, t).map((c) => c.id));
    const renamed = new Map(moves.map(({ t, folder }) => [t.id, tasks.update(t.id, { folder })]));
    for (const id of renamed.keys()) await backupTask(project, id);
    changed(project, null);
    deps.chatsChanged(project, [...renamed.keys()], before);
    announceWaiters(project, moves.map(({ t }) => t.number));
    return { scan, resolution, backups, backupNumbers, tasks: known.map((t) => renamed.get(t.id) ?? t) };
  };

  return {
    db,
    clock,
    log,
    tasks,
    steps,
    records,
    reviews,
    githubLinks,
    candidates,
    links,
    branchSettings,
    branches,
    waits,
    startDrafts,
    locks: deps.locks,
    closing: deps.closing,
    chatsOf: deps.chatsOf,
    rootOf,
    folderPathOf,
    candidateDirOf,
    serial,
    selfMoves,
    require,
    changed,
    deleted,
    changedRow,
    sync,
    carryOver,
    backupTask,
    refreshBackups,
    backupCandidate,
    afterTaskChange,
    announceWaiters,
    /** 次に付ける番号（覚えた次の番号と、置き場のフォルダ・控えのいちばん大きい番号の次の、大きいほう） */
    async nextNumber(project: Project): Promise<number> {
      const { scan, backupNumbers } = await sync(project);
      return tasks.nextNumber(project.id, largestNumber(scan.folders, backupNumbers) + 1);
    },
  };
}

/** 芯（店・置き場・控え・知らせ）。一覧・1 件の画面・探すの組み立ては serviceViews.ts */
export type TaskServiceCore = ReturnType<typeof createServiceCore>;

export function createTaskService(deps: TaskServiceDeps) {
  const core = createServiceCore(deps);
  return { ...core, ...createServiceViews(core, deps) };
}
