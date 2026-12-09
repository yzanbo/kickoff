// タスクの一覧（プロジェクトごと）と 1 件（プロジェクトと番号ごと）の店。知らせ tasks で取り直し、操作の応答は知らせを待たずに入れる。
// 1 件のチャットは知らせ chat で直す（入った・出たは取り直す）
import type { InboxItem, TaskBoard, TaskDetail } from "@shared/tasks/types";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import type { KeyedStore } from "@/foundation/ui/store/storeTypes";
import { useKeyedStore } from "@/foundation/ui/store/useStore";
import { tasksApi } from "./api";
import { withInboxItem, withoutInboxItem, withoutTask, withTask } from "./boardModel";
import { chatMembershipChanged, withChatUpdate, withoutChat } from "./taskChatModel";

/** 取り直すまでの間隔（Kickoff の外でフォルダを変え、見張りで拾えなかったとき。一覧を読むとコアが置き場を読み直す） */
const MAX_AGE_MS = 30_000;

const boardStore = createKeyedStore<number, TaskBoard>({
  load: (projectId) => tasksApi("GET /api/projects/:projectId/tasks", { params: { projectId } }),
  maxAge: MAX_AGE_MS,
  refreshOnFocus: true,
  // 外での変更も、コアが「タスク/」の中のノートの知らせを受けて読み直し、tasks を出す
  reloadOn: { tasks: (e, projectId) => e.project_id === projectId },
  dropOn: { project_deleted: (e) => e.id },
});

/** 1 件の店の key（プロジェクトと番号） */
const detailKey = (projectId: number, number: number): string => `${projectId}:${number}`;

function keyParts(key: string): { projectId: number; number: number } {
  const [projectId, number] = key.split(":").map(Number);
  return { projectId: projectId ?? 0, number: number ?? 0 };
}

// 型を書くのは、取り直すかを決める関数が自分の値を読むため（書かないと型が自分に頼って決まらない）
const detailStore: KeyedStore<string, TaskDetail> = createKeyedStore<string, TaskDetail>({
  load: (key) => tasksApi("GET /api/projects/:projectId/tasks/:number", { params: keyParts(key) }),
  // 並んでいるチャットの様子（状態・名前）は知らせのまま直す。消したチャットは外す
  reduce: {
    chat: (detail, e, key) => withChatUpdate(detail, e.chat, keyParts(key).projectId),
    chat_deleted: (detail, e) => withoutChat(detail, e.id),
  },
  // number が null の知らせは、いくつものタスク・受け箱・分からないもの（そのプロジェクトの 1 件をすべて取り直す）。
  // チャットが入った・出た（つないだ・子チャットを作った・ノートを動かしたなど）も取り直す（並びのほかのチャットも変わりうる）
  reloadOn: {
    tasks: (e, key) => {
      const { projectId, number } = keyParts(key);
      return e.project_id === projectId && (e.number === null || e.number === number);
    },
    chat: (e, key): boolean => chatMembershipChanged(detailStore.get(key).data, e.chat, keyParts(key).projectId),
  },
});

/** そのプロジェクトのタスクの一覧 */
export const useTaskBoard = (projectId: number) => useKeyedStore(boardStore, projectId);

/** 一覧を読み直す（読めなかったときの「もう一度」。失敗は店の error に出る） */
export const reloadTaskBoard = (projectId: number): void => void boardStore.reload(projectId).catch(() => undefined);

/** 1 件（number が null なら読まない） */
export const useTaskDetail = (projectId: number, number: number | null) => useKeyedStore(detailStore, number === null ? undefined : detailKey(projectId, number));

/** 操作の応答の 1 件を入れる（一覧の行も直す） */
export function putTaskDetail(projectId: number, detail: TaskDetail): void {
  detailStore.set(detailKey(projectId, detail.task.number), detail);
  boardStore.update(projectId, (board) => withTask(board, detail.task));
}

/** 1 件を読み直す（読めなかったときの「もう一度」） */
export const reloadTaskDetail = (projectId: number, number: number): void => void detailStore.reload(detailKey(projectId, number)).catch(() => undefined);

/** 届いている 1 件を直す（ステップの並べ替えを、応答を待たずに見せる） */
export const updateTaskDetail = (projectId: number, number: number, change: (detail: TaskDetail) => TaskDetail): void =>
  detailStore.update(detailKey(projectId, number), change);

/** 消したタスクを一覧から外す（1 件の値は、まだ描いている画面が読み直さないよう残す） */
export const forgetTask = (projectId: number, number: number): void => boardStore.update(projectId, (board) => withoutTask(board, number));

/** 操作の応答の候補を一覧に入れる */
export const putInboxItem = (projectId: number, item: InboxItem): void => boardStore.update(projectId, (board) => withInboxItem(board, item));

/** タスクにした・ゴミ箱に入れた候補を一覧から外す */
export const forgetInboxItem = (projectId: number, path: string): void => boardStore.update(projectId, (board) => withoutInboxItem(board, path));
