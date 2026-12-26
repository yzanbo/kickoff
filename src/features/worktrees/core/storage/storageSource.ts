// ワークツリーの使用容量（設定の「ストレージ」）。本体と中身を共有しているので、合計は「消すと空く量」で数える
import path from "node:path";
import { isClosedState, NO_TASK_LABEL, TASK_STATE_LABELS, taskTitle, type ChatTask } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { ProjectStore } from "@/features/projects/core/index";
import { addPlace, emptyMeasured, MEASURE_COST, storageRow, type StorageListing, type StorageSource } from "@/features/storage/core/index";
import type { WorktreeUsers } from "@/features/worktrees/core/users";
import { limiter } from "@/foundation/core/system/limiter";
import { ttlCache } from "@/foundation/core/system/ttlCache";
import { changedCount } from "@/foundation/core/workplace/reads";
import { isMadeHere, worktreePlaces, type WorktreePlace } from "./places";

/** ワークツリーにつながるタスク（答えるのは tasks。tasks を作っていなければ、どれも「タスクなし」） */
export type WorktreeTask = Pick<ChatTask, "number" | "name" | "state">;
export type TasksOfWorktree = (e: { branch: string | null; projectIds: ReadonlySet<number>; chats: readonly Chat[] }) => WorktreeTask[];

export interface WorktreeStorageDeps {
  projects: Pick<ProjectStore, "list" | "trashed">;
  users: Pick<WorktreeUsers, "chatsIn" | "projectIn">;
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
  const places = () => worktreePlaces(deps.projects);
  return {
    id: "worktrees.folders",
    kind: "worktrees",
    cost: MEASURE_COST.slowest,
    roots: async () => (await places()).map(({ worktree }) => worktree.root),
    async measure(m) {
      const sum = emptyMeasured();
      for (const { worktree } of await places()) {
        const { bytes, freeable, errors, disk } = await m.folder(worktree.root);
        addPlace(sum, { bytes: freeable ?? bytes, errors, disk });
        if (freeable === null && bytes > 0) sum.freeable_unknown = true;
        sum.items[worktree.root] = { bytes, freeable, disk };
      }
      return sum;
    },
    async list() {
      const run = limiter(PARALLEL);
      const rows = (await places()).map(async (place) => {
        const { root } = place.worktree;
        // 数えられなければ 0 件とせず、そのことを出す
        const changed = place.missingVolume === null ? await run(() => changes.getOrLoad(root, () => changedCount(root).catch(() => null))) : 0;
        return rowOf(deps, place, changed);
      });
      return { groups: GROUPS, items: await Promise.all(rows) };
    },
  };
}

function rowOf(deps: WorktreeStorageDeps, place: WorktreePlace, changed: number | null): StorageListing["items"][number] {
  const { worktree, list, projects, trashed } = place;
  const tasks = deps.tasksOf({ branch: worktree.branch, projectIds: new Set(projects.map((p) => p.id)), chats: deps.users.chatsIn(worktree, list) });
  const outside = !isMadeHere(place);
  return storageRow(worktree.root, worktree.branch ?? `${path.basename(worktree.root)}（ブランチなし）`, {
    facts: [
      `${projects.map((p) => p.name).join("、")}${trashed ? "（ゴミ箱のプロジェクト）" : ""}`,
      ...tasks.map((t) => `${taskTitle(t)}（${TASK_STATE_LABELS[t.state]}）`),
      ...(changed === null ? ["コミットしていない変更を調べられませんでした"] : changed > 0 ? [`コミットしていない変更 ${changed} 件`] : []),
      ...(outside ? ["Kickoff の外で作ったもの"] : []),
    ],
    group: tasks.length === 0 ? "none" : tasks.every((t) => isClosedState(t.state)) ? "closed" : "open",
    blocked: blockedOf(deps, place),
    select_alone: outside,
  });
}

function blockedOf({ users }: WorktreeStorageDeps, { worktree, trashed, missingVolume }: WorktreePlace): string | null {
  if (missingVolume !== null) return `ディスク「${missingVolume}」が見えません`;
  if (trashed) return "ゴミ箱のプロジェクトのものです。消すときは、先にプロジェクトを戻してください";
  const project = users.projectIn(worktree);
  return project ? `プロジェクト「${project.name}」のフォルダにしています` : null;
}
