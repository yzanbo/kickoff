// 決まったデータのうち、サイドバーの見え方の組（snap-all のサイドバーの組・e2e の本）のために足すもの（scripts/devtools/seed.ts が呼ぶ）。
// 作業場所（ワークツリー）のチャット・タスクにつないだチャット（子のある親も。子は親と同じタスクになる）・要対応の親と子と孫・
// アーカイブした子の 3 つの形（①親ごと・②子をすべて・③子を一部）・しまったプロジェクト・要対応の孫の子（ひ孫）。しまったプロジェクトのほかは撮るページのプロジェクト alpha に置く。
// 前からあるチャットの ID を動かさないよう、新しく足すものは表の最後に足す。
// 終わりの時刻は seed.ts の 12 件（いちばん古いもので 412 分前）より古くして、前からあるチャットの時刻と ID を動かさない
import type { DatabaseSync } from "node:sqlite";
import { specFilePath, taskFolderName, taskFolderPath } from "@shared/tasks/names";
import { openTaskStores } from "../../src/app/core/testing/testStore.js";

/** 足すチャット（seed.ts の ChatSpec と同じ形。project・group・worktree は名前で書き、seed.ts が ID・パスに直す） */
export interface SidebarChatSpec {
  key: string;
  title: string;
  project: "alpha" | "gamma";
  group?: "research" | "fixes";
  /** 作業場所 ALPHA_WORKTREE で動いたチャット */
  worktree?: true;
  /** 親のチャット（同じ表の前の key） */
  parent?: string;
  status: "completed" | "failed";
  turns: number;
  seed: number;
  unread?: boolean;
  archived?: boolean;
  error?: string;
  /** 最後に動いた時刻（何分前） */
  ageMinutes: number;
}

/** alpha のワークツリー（seed.ts が git worktree add で作る。置き場所からの相対パス） */
export const ALPHA_WORKTREE = { dir: "repos/alpha-wt", branch: "feature/list" };

/** タスク（alpha の 1 番。フォルダの .md は alpha のノートにコミットする） */
const TASK = { number: 1, name: "一覧を直す" };
export const TASK_FOLDER = taskFolderName(TASK.number, TASK.name);
/** タスクの仕様書（alpha のリポジトリの notes/ からの相対パスと中身） */
export const TASK_NOTE = { path: taskFolderPath(TASK_FOLDER, specFilePath(TASK.name)), text: `# ${TASK.name}\n\nサイドバーのタスクの状態別の確かめ用のタスク。\n` };

export const SIDEBAR_CHATS: SidebarChatSpec[] = [
  // 作業場所（ワークツリー）のチャット（作業場所別の見出し）
  { key: "worktree", title: "ワークツリーで直すチャット", project: "alpha", worktree: true, status: "completed", turns: 2, seed: 21, ageMinutes: 480 },
  { key: "worktree2", title: "ワークツリーで調べるチャット", project: "alpha", group: "research", worktree: true, status: "completed", turns: 1, seed: 22, ageMinutes: 495 },
  // タスクにつないだチャット（直につないだもの・子のある親をつないだもの。子は親と同じタスク）
  { key: "task", title: "タスクの計画のチャット", project: "alpha", status: "completed", turns: 1, seed: 23, ageMinutes: 510 },
  { key: "taskParent", title: "タスクの親チャット", project: "alpha", group: "fixes", status: "completed", turns: 2, seed: 24, ageMinutes: 530 },
  { key: "taskChild", title: "タスクの子チャット", project: "alpha", parent: "taskParent", status: "completed", turns: 1, seed: 25, ageMinutes: 520 },
  // 要対応の親と子と孫（親と子が要対応。要対応「プロジェクト内」で孫が 2 か所に出る形・要対応の行の下の子の行）
  { key: "waitParent", title: "要対応の親チャット", project: "alpha", status: "completed", turns: 2, seed: 26, unread: true, ageMinutes: 560 },
  { key: "waitChild", title: "要対応の子チャット", project: "alpha", parent: "waitParent", status: "failed", turns: 1, seed: 27, unread: true, error: "API Error: Overloaded.", ageMinutes: 550 },
  { key: "waitGrandchild", title: "要対応の孫チャット", project: "alpha", parent: "waitChild", status: "completed", turns: 1, seed: 28, ageMinutes: 545 },
  // アーカイブした子の形①: 親ごとアーカイブした親と子（親のアーカイブは子を作ったあとに seed.ts が流す archiveWithChildren）
  { key: "archivedParent", title: "親ごとしまった親チャット", project: "alpha", status: "completed", turns: 1, seed: 29, ageMinutes: 600 },
  { key: "archivedParentChild", title: "親ごとしまった子チャット", project: "alpha", parent: "archivedParent", status: "completed", turns: 1, seed: 30, ageMinutes: 595 },
  // 形②: 子がすべてアーカイブ済みの親
  { key: "allArchivedParent", title: "子をすべてしまった親チャット", project: "alpha", status: "completed", turns: 1, seed: 31, ageMinutes: 620 },
  { key: "allArchivedChild1", title: "しまった子チャット（すべて 1）", project: "alpha", parent: "allArchivedParent", status: "completed", turns: 1, seed: 32, archived: true, ageMinutes: 615 },
  { key: "allArchivedChild2", title: "しまった子チャット（すべて 2）", project: "alpha", parent: "allArchivedParent", status: "completed", turns: 1, seed: 33, archived: true, ageMinutes: 612 },
  // 形③: 一部の子だけアーカイブ済みの親
  { key: "someArchivedParent", title: "子を一部しまった親チャット", project: "alpha", status: "completed", turns: 1, seed: 34, ageMinutes: 640 },
  { key: "someArchivedChild", title: "しまった子チャット（一部）", project: "alpha", parent: "someArchivedParent", status: "completed", turns: 1, seed: 35, archived: true, ageMinutes: 635 },
  { key: "someKeptChild", title: "残した子チャット（一部）", project: "alpha", parent: "someArchivedParent", status: "completed", turns: 1, seed: 36, ageMinutes: 632 },
  // しまったプロジェクトのチャット
  { key: "gamma", title: "しまったプロジェクトのチャット", project: "gamma", status: "completed", turns: 1, seed: 37, ageMinutes: 700 },
  // 要対応の孫の子（4 段目）。要対応で絞ると要対応の子が 2 か所に出るので、ひ孫をその子へ重ねて、子にする枠が重ねた行にだけ出るかを見る
  { key: "waitGreatGrandchild", title: "要対応のひ孫チャット", project: "alpha", parent: "waitGrandchild", status: "completed", turns: 1, seed: 38, ageMinutes: 570 },
];

/** 形①: 親をアーカイブし直して、あとから作った子を「親と一緒にアーカイブした」にする（店の archive は子孫も一緒にアーカイブする） */
export const ARCHIVED_WITH_CHILDREN = ["archivedParent"];

/** タスクを作り、チャットをつなぐ（子は親から引き継ぐのでつながない）。タスクの ID を返す */
export function seedTask(db: DatabaseSync, projectId: number, chatIds: Record<string, number>, at: string): number {
  const { tasks, taskLinks } = openTaskStores(db, { iso: () => at });
  const task = tasks.insert({ project_id: projectId, number: TASK.number, folder: TASK_FOLDER, state: "implementing", state_changed_at: at });
  for (const key of ["task", "taskParent"]) taskLinks.set(chatIds[key] as number, task.id, "user");
  return task.id;
}
