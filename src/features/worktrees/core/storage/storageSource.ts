// ワークツリーの使用容量（設定の「ストレージ」）。本体と中身を共有しているので、合計は「消すと空く量」で数える
import { existsSync } from "node:fs";
import { isClosedState, NO_TASK_LABEL, TASK_STATE_LABELS, taskTitle, type ChatTask } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { StorageItemSize } from "@shared/storage/types";
import { addPlace, emptyMeasured, MEASURE_COST, storageRow, type StorageListing, type StorageMeasured, type StorageSource } from "@/features/storage/core/index";
import { depthOf, isMadeHere } from "@/features/worktrees/core/placement";
import { limiter } from "@/foundation/core/system/limiter";
import { ttlCache } from "@/foundation/core/system/ttlCache";
import { blockOf } from "./blocks";
import { worktreeCheck, type WorktreeCheckDeps } from "./check";
import { changesOf } from "./facts";
import type { UnansweredProject } from "@/features/worktrees/core/repoLists";
import { missingVolumeOf } from "@/foundation/core/workplace/folderState";
import { nameOf, readWorktreePlaces, type WorktreePlace } from "./places";
import { worktreeRemoval, type WorktreeStorageRemovalDeps } from "./removal";

/** ワークツリーにつながるタスク（答えるのは tasks。tasks を作っていなければ、どれも「タスクなし」） */
export type WorktreeTask = Pick<ChatTask, "number" | "name" | "state">;
export type TasksOfWorktree = (e: { branch: string | null; projectIds: ReadonlySet<number>; chats: readonly Chat[] }) => WorktreeTask[];

export interface WorktreeStorageDeps extends WorktreeStorageRemovalDeps, Pick<WorktreeCheckDeps, "extrasOf" | "devApp"> {
  tasksOf: TasksOfWorktree;
}

const GROUPS = [
  { id: "closed", label: "タスクが完了・取消", select_all: true },
  { id: "none", label: NO_TASK_LABEL, select_all: true },
  { id: "open", label: "タスクが進行中", select_all: false },
] satisfies StorageListing["groups"];

/** 変更の数を覚える時間（一覧は、測り終えた・消し終えた知らせのたびに読み直される） */
const CHANGES_MS = 5000;
/** 同時に数えるワークツリーの数 */
const PARALLEL = 4;

export function worktreeStorageSource(deps: WorktreeStorageDeps): StorageSource {
  const changes = ttlCache<string, number | null>({ ms: CHANGES_MS });
  const read = () => readWorktreePlaces(deps.projects);
  const openTasksOf = (place: WorktreePlace) => tasksIn(deps, place).flatMap((t) => (isClosedState(t.state) ? [] : [taskText(t)]));
  return {
    id: "worktrees.folders",
    kind: "worktrees",
    cost: MEASURE_COST.slowest,
    roots: async () => (await read()).places.map(({ worktree }) => worktree.root),
    async measure(m) {
      const sum = emptyMeasured();
      const { places, unanswered } = await read();
      for (const { worktree } of places) {
        const { errors, ...size } = await m.folder(worktree.root, worktree.root);
        addWorktree(sum, worktree.root, size, errors);
      }
      if (unanswered.length > 0) await carryOver(sum, m.before());
      // ディスクが外れているだけのものは、一覧にそのことを出す
      sum.errors += unanswered.filter((u) => u.volume === null).length;
      return sum;
    },
    async list() {
      const run = limiter(PARALLEL);
      const { places: all, unanswered } = await read();
      const rows = all.map(async (place) => {
        const changed = await run(() => changes.getOrLoad(place.worktree.root, () => changesOf(place)));
        return rowOf(deps, place, changed, all);
      });
      return { groups: GROUPS, items: await Promise.all(rows), notes: unansweredNotes(unanswered) };
    },
    check: worktreeCheck({ ...deps, openTasksOf }),
    // 内側から（外側を先に動かすと、中のものは Git とのつながりが切れる）
    order: (ids) => {
      const depths = new Map(ids.map((id) => [id, depthOf(id)]));
      return ids.toSorted((a, b) => depths.get(b)! - depths.get(a)!);
    },
    remove: worktreeRemoval(deps),
  };
}

function addWorktree(sum: StorageMeasured, root: string, size: StorageItemSize, errors: number): void {
  addPlace(sum, { bytes: size.freeable ?? size.bytes, errors, disk: size.disk });
  if (size.freeable === null && size.bytes > 0) sum.freeable_unknown = true;
  sum.items[root] = size;
}

/** 読めなかったプロジェクトのワークツリーは、前に測った大きさで数える（0 で上書きすると、合計が黙って減る）。もうないフォルダの分は引き継がない */
async function carryOver(sum: StorageMeasured, before: Readonly<Record<string, StorageItemSize>>): Promise<void> {
  for (const [root, size] of Object.entries(before)) {
    if (!(root in sum.items) && (existsSync(root) || (await missingVolumeOf(root)) !== null)) addWorktree(sum, root, size, 0);
  }
}

/** 読めなくて出していないプロジェクトの説明（理由ごとに 1 つ） */
function unansweredNotes(unanswered: readonly UnansweredProject[]): string[] {
  return [...new Set(unanswered.map((u) => u.volume))].map((volume) => {
    const names = unanswered.flatMap((u) => (u.volume === volume ? [`「${u.project.name}」`] : [])).join("、");
    return volume === null ? `${names}のワークツリーは、Git が答えなかったので出していません。` : `${names}のワークツリーは、ディスク「${volume}」が見えないので出していません。`;
  });
}

const tasksIn = ({ tasksOf, remover }: WorktreeStorageDeps, { worktree, list, projects }: WorktreePlace): WorktreeTask[] =>
  tasksOf({ branch: worktree.branch, projectIds: new Set(projects.map((p) => p.id)), chats: remover.users.chatsIn(worktree, list) });

const taskText = (t: WorktreeTask): string => `${taskTitle(t)}（${TASK_STATE_LABELS[t.state]}）`;

async function rowOf(deps: WorktreeStorageDeps, place: WorktreePlace, changed: number | null, all: readonly WorktreePlace[]): Promise<StorageListing["items"][number]> {
  const { worktree, list, inner, projects, trashed, leftover } = place;
  const tasks = tasksIn(deps, place);
  const outside = !isMadeHere(worktree.root, list);
  const block = await blockOf(deps, place, all);
  return storageRow(worktree.root, nameOf(worktree), {
    facts: [
      `${projects.map((p) => p.name).join("、")}${trashed ? "（ゴミ箱のプロジェクト）" : ""}`,
      ...tasks.map(taskText),
      ...(leftover ? ["消しかけで残っています"] : []),
      // 数えられなければ 0 件とせず、そのことを出す
      ...(changed === null ? ["コミットしていない変更を調べられませんでした"] : changed > 0 ? [`コミットしていない変更 ${changed} 件`] : []),
      ...(inner.length > 0 ? [`中に別のワークツリーが ${inner.length} 個あります（一緒に選ぶと消せます）`] : []),
      ...(outside ? ["Kickoff の外で作ったもの"] : []),
    ],
    group: tasks.length === 0 ? "none" : tasks.every((t) => isClosedState(t.state)) ? "closed" : "open",
    blocked: block?.reason ?? null,
    command: block?.command ?? null,
    select_alone: outside,
  });
}
