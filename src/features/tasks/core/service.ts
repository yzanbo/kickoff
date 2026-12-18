// タスクの芯: DB の店・置き場のフォルダ・控え・知らせを合わせる。操作（structure.ts・edits.ts・proposals.ts）・ルート・AI のツールはここを通す
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Project } from "@shared/projects/types";
import type { BusEvent } from "@shared/foundation/contract";
import { compareTasks } from "@shared/chat/chatTask";
import { EMPTY_FINDING_COUNTS } from "@shared/tasks/findings";
import { createSerial } from "@shared/foundation/serial";
import type { Chat } from "@shared/chat/types";
import { CANDIDATE_FOLDER, TASK_ROOT, candidateItemName, taskNameOf } from "@shared/tasks/names";
import { matchesWords, queryWords, taskNumberTexts } from "@shared/tasks/search";
import type { Actor, CandidateItem, TaskBoard, TaskDetail, TaskIndexEntry, TaskProposal, TaskSearchResult, TaskSummary } from "@shared/tasks/types";
import type { ImplWorkplaceResolution } from "@shared/tasks/workplace";
import type { Clock } from "@/foundation/core/clock";
import { NotFound } from "@/foundation/core/errors";
import type { Log } from "@/foundation/core/kernel";
import { isDirectory } from "@/foundation/core/system/paths";
import { createTaskBranchSettingsStore } from "./db/branchSettings";
import { createCandidateStore } from "./db/candidates";
import { createGitHubLinkStore } from "./db/githubLinks";
import { createLinkStore } from "./db/links";
import { createTaskRecords, type StoredProposal } from "./db/records";
import { createReviewStore } from "./db/reviews";
import { createStepStore } from "./db/steps";
import { createTaskStore, type TaskRow } from "./db/tasks";
import { readTaskBackup, taskBackupOf, writeCandidateBackup, writeTaskBackup, type TaskBackup } from "./backup";
import { candidateExists, largestNumber, resolveFolders, scanTaskRoot, type FolderResolution, type TaskRootScan } from "./folders";
import { carryOverLegacyCandidates } from "./candidateCarryOver";
import { pendingFoldersOf, type ImportChats } from "./pending";
import { refViewOf } from "./refPresence";
import { createSelfMoves } from "./selfMoves";
import type { TaskLocks } from "./locks";
import { cleanupNoticeOf } from "./cleanupModel";
import { candidateItemOf, countBy, eventsByPath, reviewGlanceOf, summarizeTask } from "./summaries";

/** ノートの機能から借りるもの（ノートの操作と同じ道で、ノートのチャットの付け替えと notes も出る。by は人か AI か（タスク候補の記録。残さない操作では省く）） */
export interface TaskNotes {
  dirOf(project: Project): string;
  create(project: Project, file: string, kind: { dir: boolean; content?: string }, by?: Actor): Promise<unknown>;
  move(project: Project, from: string, to: string, by?: Actor): Promise<unknown>;
  trash(project: Project, file: string): Promise<string>;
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
  /** ロック（要約に載せる。状態の変更・頼むボタン・AI のツールも、ここから読む） */
  locks: TaskLocks;
}

export type TaskService = ReturnType<typeof createTaskService>;

/** 置き場を読んで DB と合わせた結果（覚えたフォルダでないものの控えはないものも null で入れる。tasks は合わせたあとのタスク） */
export interface TaskSync {
  scan: TaskRootScan;
  resolution: FolderResolution;
  backups: ReadonlyMap<string, TaskBackup | null>;
  backupNumbers: ReadonlyMap<string, number>;
  tasks: readonly TaskRow[];
}

/** 確かめから店の中だけの項目を外す */
export const publicProposal = ({ task_id: _taskId, ...p }: StoredProposal): TaskProposal => p;

export function createTaskService(deps: TaskServiceDeps) {
  const { db, clock, log } = deps;
  const tasks = createTaskStore(db, clock);
  const steps = createStepStore(db, clock);
  const records = createTaskRecords(db, clock);
  const reviews = createReviewStore(db, clock);
  const githubLinks = createGitHubLinkStore(db, clock);
  const candidates = createCandidateStore(db, clock);
  const links = createLinkStore(db, clock);
  const branchSettings = createTaskBranchSettingsStore(db);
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
  const selfMoves = createSelfMoves((project) => changed(project, null));

  /** タスクの控えを書き直す（同じタスクへの書き込みは順に。書く時点の DB の中身で書く） */
  const backupTask = (project: Project, taskId: number): Promise<void> =>
    writer(`task:${taskId}`, async () => {
      const t = tasks.byId(taskId);
      if (t) {
        await writeTaskBackup(
          folderPathOf(project, t.folder),
          taskBackupOf(t, steps.lists.list(t.id), steps.list(t.id), tasks.refs.list(t.id), records.events.stateChanges(t.id), {
            reviews: reviews.listReviews(t.id),
            viewpoints: reviews.viewpoints.listViewpoints(t.id),
            findings: reviews.listFindings(t.id),
            githubLinks: githubLinks.list(t.id),
          }),
        );
      }
    });

  /** タスク候補の控えを書き直す（候補の状態と記録） */
  const backupCandidate = (project: Project): Promise<void> =>
    writer(`candidates:${project.id}`, async () => {
      const items = candidates.list(project.id).map(({ path: p, state, cancel_reason, state_changed_at }) => ({ path: p, state, cancel_reason, state_changed_at }));
      const events = candidates.events(project.id).map(({ path: p, actor, created_at, detail }) => ({ path: p, actor, at: created_at, detail }));
      await writeCandidateBackup(candidateDirOf(project), { kind: "kickoff-candidate", version: 1, items, events });
    });

  /** タスクを変えたあと（控え・知らせ。名前・状態が変わったならタスクのチャットの表示も） */
  const afterTaskChange = async (project: Project, t: TaskRow, opts: { chats?: boolean } = {}): Promise<void> => {
    await backupTask(project, t.id);
    changed(project, t.number);
    if (opts.chats) deps.chatsChanged(project, [t.id]);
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
    const backups = new Map(unknown.map((f, i) => [f.name, read[i] ?? null]));
    const backupNumbers = new Map([...backups].flatMap(([name, backup]): [string, number][] => (backup ? [[name, backup.number]] : [])));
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
    return { scan, resolution, backups, backupNumbers, tasks: known.map((t) => renamed.get(t.id) ?? t) };
  };

  /** 片付けの知らせ（出ていなければ null。戻す先のロックは完了・取消にした AI のチャットとその子孫、作業中はアーカイブしていないタスクのチャットで見る） */
  const cleanupOf = (project: Project, t: TaskRow) => cleanupNoticeOf(t, { last: () => records.events.stateChanges(t.id).at(-1), lockOn: (back) => deps.locks.chatLockOf(back, t.cleanup_notice_chat_id), chatsWorking: () => deps.chatsOf(project, t).some((c) => c.archived_at === null && deps.locks.busy(c.id)) });

  /** 1 つのタスクの行（フォルダがあるかだけ確かめる。なければ置き場を読んで見つけ直す） */
  const summaryOf = async (project: Project, number: number): Promise<{ row: TaskRow; summary: TaskSummary }> => {
    let row = require(project, number);
    let found = await isDirectory(folderPathOf(project, row.folder));
    if (!found) {
      const { resolution } = await sync(project);
      row = require(project, number);
      found = resolution.found.get(row.id) != null;
    }
    const review = reviewGlanceOf(row, {
      completed: reviews.completedCountOf(row.id),
      startedSides: reviews.startedSides(project.id).get(row.id) ?? [],
      last: () => records.events.stateChanges(row.id).at(-1),
      viewpoints: reviews.viewpoints.countOf(row.id),
    });
    return {
      row,
      summary: summarizeTask(row, found, steps.countOf(row.id), records.proposals.pending({ taskId: row.id }).length, review, reviews.fixRecords.countsOf(row.id, row.state), deps.locks.lockOf(row), cleanupOf(project, row)),
    };
  };

  /** 一覧のうち取り込み待ちの中身を除いたものと、そのとき置き場を読んだ結果（AI の一覧は、取り込み待ちの数と探すのにタスク候補だけを使う） */
  const overview = async (project: Project): Promise<{ board: Omit<TaskBoard, "pending">; sync: TaskSync }> => {
    const found = await sync(project);
    const [counts, reviewCounts, findingCounts] = [steps.counts(project.id), reviews.completedCounts(project.id), reviews.fixRecords.countsIn(project.id, new Map(found.tasks.map((t) => [t.id, t.state])))];
    const [startedSides, viewpointCounts] = [reviews.startedSides(project.id), reviews.viewpoints.counts(project.id)];
    const glance = (t: TaskRow) =>
      reviewGlanceOf(t, { completed: reviewCounts.get(t.id) ?? 0, startedSides: startedSides.get(t.id) ?? [], last: () => records.events.stateChanges(t.id).at(-1), viewpoints: viewpointCounts.get(t.id) });
    const proposals = records.proposals.pending({ projectId: project.id });
    const byTask = countBy(proposals, (p) => p.task_id);
    const byCandidate = countBy(proposals, (p) => p.candidate_path);
    const list = found.tasks
      .map((t) => summarizeTask(t, found.resolution.found.get(t.id) != null, counts.get(t.id), byTask.get(t.id) ?? 0, glance(t), findingCounts.get(t.id) ?? EMPTY_FINDING_COUNTS, deps.locks.lockOf(t), cleanupOf(project, t)))
      .sort(compareTasks);
    const rows = new Map(candidates.list(project.id).map((r) => [r.path, r]));
    const events = eventsByPath(candidates.events(project.id));
    const { scan } = found;
    const items = scan.candidateFiles.map((rel) => candidateItemOf(rel, rows.get(rel), byCandidate.get(rel) ?? 0, events.get(rel) ?? []));
    return { board: { exists: scan.exists, tasks: list, candidates: items, candidate_headings: scan.candidateDirs }, sync: found };
  };

  return {
    db,
    tasks,
    steps,
    records,
    reviews,
    githubLinks,
    candidates,
    links,
    branchSettings,
    locks: deps.locks,
    rootOf,
    folderPathOf,
    candidateDirOf,
    serial,
    selfMoves,
    require,
    changed,
    sync,
    carryOver,
    backupTask,
    backupCandidate,
    afterTaskChange,
    /** 次に付ける番号（覚えた次の番号と、置き場のフォルダ・控えのいちばん大きい番号の次の、大きいほう） */
    async nextNumber(project: Project): Promise<number> {
      const { scan, backupNumbers } = await sync(project);
      return tasks.nextNumber(project.id, largestNumber(scan.folders, backupNumbers) + 1);
    },
    overview,
    async board(project: Project): Promise<TaskBoard> {
      const { board, sync: found } = await overview(project);
      return { ...board, pending: await pendingFoldersOf({ folderPathOf, importChats: deps.importChats }, project, found.resolution.pending, found.backups) };
    },
    summaryOf,
    cleanupOf,
    /** 1 件の画面の中身（参考資料には、ノート・ファイルの先がいまあるかと、ほかのプロジェクトのタスクの名前も添える） */
    async detail(project: Project, number: number): Promise<TaskDetail> {
      const { row, summary } = await summaryOf(project, number);
      const bases = { notesDir: deps.notes.dirOf(project), project };
      return {
        task: summary,
        step_lists: steps.lists.list(row.id),
        steps: steps.list(row.id),
        reviews: reviews.listReviews(row.id),
        viewpoints: reviews.viewpoints.listViewpoints(row.id),
        findings: reviews.listFindings(row.id),
        github_links: githubLinks.list(row.id),
        refs: await Promise.all(tasks.refs.list(row.id).map((r) => refViewOf(bases, r, tasks.get))),
        chats: deps.chatsOf(project, row),
        proposals: records.proposals.ofTask(row.id).map(publicProposal),
        events: records.events.list(row.id),
        impl_workplace: await deps.implWorkplaceOf(project, row),
      };
    },
    /** 一覧を探す（タスク候補はファイルの名前だけ。資料の中身は見ない。candidateFiles = もう読んだ置き場のタスク候補。省けば読む） */
    async search(project: Project, query: string, candidateFiles?: readonly string[]): Promise<TaskSearchResult> {
      const words = queryWords(query);
      const files = candidateFiles ?? (await scanTaskRoot(rootOf(project))).candidateFiles;
      const texts = tasks.searchTexts(project.id);
      const hits = tasks.list(project.id).filter((t) => matchesWords(words, [...taskNumberTexts(t.number), taskNameOf(t.folder), t.cancel_reason, ...(texts.get(t.id) ?? [])]));
      return { tasks: hits.map((t) => t.number), candidates: files.filter((rel) => matchesWords(words, [candidateItemName(rel)])) };
    },
    /** 全プロジェクトのタスク（⌘K。DB の覚えだけで作り、置き場は読み直さない: 開いた 1 件と一覧が読み直す） */
    index: (): TaskIndexEntry[] => tasks.listAll().map((t) => ({ project_id: t.project_id, number: t.number, name: taskNameOf(t.folder), state: t.state })),
    /** 1 つのタスク候補（なければ 404） */
    async candidateItem(project: Project, rel: string): Promise<CandidateItem> {
      if (!(await candidateExists(rootOf(project), rel))) throw new NotFound("タスク候補が見つかりません");
      const pending = records.proposals.pending({ projectId: project.id, candidatePath: rel }).length;
      return candidateItemOf(rel, candidates.get(project.id, rel), pending, candidates.eventsOf(project.id, rel));
    },
  };
}
