// タスクの一覧・1 件の画面・探すの組み立て（芯の店と置き場から読むだけ。書くのは控えを読み直す sync だけ）。TaskService に芯と並べて出す
import type { Project } from "@shared/projects/types";
import { chatName } from "@shared/chat/types";
import type { TaskClosing } from "@shared/tasks/closing";
import { compareTasks } from "@shared/chat/chatTask";
import { EMPTY_FINDING_COUNTS } from "@shared/tasks/findings";
import { candidateItemName, taskNameOf } from "@shared/tasks/names";
import { matchesWords, queryWords, taskNumberTexts } from "@shared/tasks/search";
import type { CandidateItem, TaskBoard, TaskDetail, TaskIndexEntry, TaskProposal, TaskSearchResult, TaskSummary } from "@shared/tasks/types";
import { NotFound } from "@/foundation/core/errors";
import { isDirectory } from "@/foundation/core/system/paths";
import type { StoredProposal } from "./db/records";
import type { TaskRow } from "./db/tasks";
import { closingBackOf, showsClosing } from "./closing/closingModel";
import { candidateExists, scanTaskRoot } from "./folders";
import { pendingFoldersOf } from "./pending";
import { refViewOf } from "./refPresence";
import type { TaskServiceCore, TaskServiceDeps, TaskSync } from "./service";
import { candidateItemOf, countBy, eventsByPath, reviewGlanceOf, summarizeTask } from "./summaries";

/** 確かめから店の中だけの項目を外す */
export const publicProposal = ({ task_id: _taskId, ...p }: StoredProposal): TaskProposal => p;

export function createServiceViews(core: TaskServiceCore, deps: TaskServiceDeps) {
  const { tasks, steps, records, reviews, githubLinks, waits, startDrafts, candidates, rootOf, folderPathOf, require, sync } = core;

  /**
   * 片付けの知らせ（出さなければ null）。戻す先のロックは移した AI のチャットとその子孫で見る。作業中と再開待ちには、アーカイブしたチャットも数える
   * （アーカイブしても、ワークツリーを使っていることは変わらないため）
   */
  const closingOf = (project: Project, t: TaskRow): TaskClosing | null => {
    if (!showsClosing(t)) return null;
    const back = closingBackOf(t, () => records.events.stateChangesNewestFirst(t.id));
    const chats = deps.chatsOf(project, t);
    return {
      back,
      back_lock: back === null ? null : deps.locks.chatLockOf(back, t.cleanup_notice_chat_id),
      working: chats.filter((c) => deps.locks.busy(c.id)).map((c) => ({ id: c.id, name: chatName(c, "ui") })),
      waiting: chats.filter((c) => deps.locks.waits(c.id)).length,
      running: deps.closing.isRunning(t.id),
      last: deps.closing.lastOf(t),
    };
  };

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
      last: () => records.events.lastStateChange(row.id),
      viewpoints: reviews.viewpoints.countOf(row.id),
    });
    return {
      row,
      summary: summarizeTask(row, found, steps.countOf(row.id), records.proposals.pending({ taskId: row.id }).length, review, reviews.fixRecords.countsOf(row.id, row.state), deps.locks.lockOf(row), closingOf(project, row), waits.list(row.id)),
    };
  };

  /** 一覧のうち取り込み待ちの中身を除いたものと、そのとき置き場を読んだ結果（AI の一覧は、取り込み待ちの数と探すのにタスク候補だけを使う） */
  const overview = async (project: Project): Promise<{ board: Omit<TaskBoard, "pending">; sync: TaskSync }> => {
    const found = await sync(project);
    const [counts, reviewCounts, findingCounts] = [steps.counts(project.id), reviews.completedCounts(project.id), reviews.fixRecords.countsIn(project.id, new Map(found.tasks.map((t) => [t.id, t.state])))];
    const [startedSides, viewpointCounts] = [reviews.startedSides(project.id), reviews.viewpoints.counts(project.id)];
    const glance = (t: TaskRow) =>
      reviewGlanceOf(t, { completed: reviewCounts.get(t.id) ?? 0, startedSides: startedSides.get(t.id) ?? [], last: () => records.events.lastStateChange(t.id), viewpoints: viewpointCounts.get(t.id) });
    const proposals = records.proposals.pending({ projectId: project.id });
    const waiting = waits.ofProject(project.id);
    const byTask = countBy(proposals, (p) => p.task_id);
    const byCandidate = countBy(proposals, (p) => p.candidate_path);
    const list = found.tasks
      .map((t) => summarizeTask(t, found.resolution.found.get(t.id) != null, counts.get(t.id), byTask.get(t.id) ?? 0, glance(t), findingCounts.get(t.id) ?? EMPTY_FINDING_COUNTS, deps.locks.lockOf(t), closingOf(project, t), waiting.get(t.id) ?? []))
      .sort(compareTasks);
    const rows = new Map(candidates.list(project.id).map((r) => [r.path, r]));
    const events = eventsByPath(candidates.events(project.id));
    const { scan } = found;
    const items = scan.candidateFiles.map((rel) => candidateItemOf(rel, rows.get(rel), byCandidate.get(rel) ?? 0, events.get(rel) ?? []));
    return { board: { exists: scan.exists, tasks: list, candidates: items, candidate_headings: scan.candidateDirs }, sync: found };
  };

  return {
    overview,
    async board(project: Project): Promise<TaskBoard> {
      const { board, sync: found } = await overview(project);
      return { ...board, pending: await pendingFoldersOf({ folderPathOf, importChats: deps.importChats }, project, found.resolution.pending, found.backups) };
    },
    summaryOf,
    closingOf,
    /** 1 件の画面の中身（参考資料には、ノート・ファイルの先がいまあるかと、ほかのプロジェクトのタスクの名前も添える） */
    async detail(project: Project, number: number): Promise<TaskDetail> {
      const { row, summary } = await summaryOf(project, number);
      const bases = { notesDir: deps.notes.dirOf(project), project };
      const chats = deps.chatsOf(project, row);
      return {
        task: summary,
        stall: deps.locks.stallOf(row),
        step_lists: steps.lists.list(row.id),
        steps: steps.list(row.id),
        reviews: reviews.listReviews(row.id),
        viewpoints: reviews.viewpoints.listViewpoints(row.id),
        findings: reviews.listFindings(row.id),
        fix_target_ids: reviews.fixRecords.targetIdsOf(row.id, row.state),
        github_links: githubLinks.list(row.id),
        refs: await Promise.all(tasks.refs.list(row.id).map((r) => refViewOf(bases, r, tasks.get))),
        chats,
        proposals: records.proposals.ofTask(row.id).map(publicProposal),
        events: records.events.list(row.id),
        impl_workplace: await deps.implWorkplaceOf(project, row),
        start_drafts: startDrafts.of(row.id),
        chat_moves: chats.flatMap((c) => deps.chatMoveOf(c.id) ?? []),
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
