// タスクの一覧（プロジェクトごと）・1 件（プロジェクトと番号ごと）・確かめ（ID ごと・まだ押されていないものはプロジェクトごと）・頼み方（プロジェクトごと）の店。
// 知らせ tasks で取り直し、操作の応答は知らせを待たずに入れる。1 件のチャットは知らせ chat で直す（入った・出たは取り直す）
import type { TaskBranchSettings } from "@shared/tasks/branches";
import type { TaskPrompt } from "@shared/tasks/prompts";
import type { CandidateItem, TaskBoard, TaskDetail, TaskIndexEntry, TaskProposal } from "@shared/tasks/types";
import { useServerEvent } from "@/foundation/ui/api/events";
import { ApiError } from "@/foundation/ui/api/http";
import { createStore } from "@/foundation/ui/store/createStore";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import type { KeyedStore } from "@/foundation/ui/store/storeTypes";
import { useKeyedStore, useKeyedStores, useStore } from "@/foundation/ui/store/useStore";
import { tasksApi } from "./api";
import { withCandidateFolder, withCandidateItem, withMovedCandidates, withoutCandidateItem, withoutTask, withTask } from "./boardModel";
import { candidateMoveOf, moveTargetIn, type CandidateMove } from "./candidateMoveModel";
import { allowProjectDrafts, allowTaskDrafts, forgetProjectDrafts, forgetTaskDrafts, taskDraftRemoval, taskDraftsAllowed } from "./detail/addDrafts";
import { followCandidateFolds } from "./list/candidateFoldFollow";
import { refsPointToTask } from "./refModel";
import { chatMembershipChanged, withChatUpdate, withoutChat } from "./taskChatModel";

/** 取り直すまでの間隔（Kickoff の外でフォルダを変え、見張りで拾えなかったとき。一覧を読むとコアが置き場を読み直す） */
const MAX_AGE_MS = 30_000;

/** 動いた元のプロジェクトの一覧を直す */
const movedBoard = (board: TaskBoard, move: CandidateMove): TaskBoard => withMovedCandidates(board, move.from, moveTargetIn(move, move.projectId));

const boardStore = createKeyedStore<number, TaskBoard>({
  load: (projectId) => tasksApi("GET /api/projects/:projectId/tasks", { params: { projectId } }),
  maxAge: MAX_AGE_MS,
  refreshOnFocus: true,
  // 動いた・ゴミ箱に入った候補は、取り直しを待たずに直す（フォルダの開閉の覚えは同じ知らせで付け替わるので（list/candidateFoldFollow）、
  // 一覧だけ前のパスのままだと、閉じてあったフォルダが取り直すまで開いて見える）
  reduce: {
    notes: (board, e, projectId) => {
      const move = candidateMoveOf(e);
      return move?.projectId === projectId ? movedBoard(board, move) : board;
    },
  },
  // 外での変更も、コアがタスクの置き場の中のノートの知らせを受けて読み直し、tasks を出す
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
const detailStore: KeyedStore<string, TaskDetail | null> = createKeyedStore<string, TaskDetail | null>({
  load: async (key) => {
    const params = keyParts(key);
    const { projectId, number } = params;
    const before = taskDraftRemoval(projectId, number);
    try {
      const detail = await tasksApi("GET /api/projects/:projectId/tasks/:number", { params });
      return allowTaskDrafts(projectId, number, before) ? detail : null;
    } catch (error: unknown) {
      if (!isGone(error)) throw error;
      // 知らせが届かない間に消された場合にも、古い入力欄と保存を片付ける。
      if (taskDraftRemoval(projectId, number) === before) void forgetTaskDrafts(projectId, number).catch(reportDraftCleanupFailure);
      return null;
    }
  },
  // 参考資料のノート・ファイルが見つからないかは読むたびにコアが調べるので、Kickoff の外で消した・戻したものも、しばらくたって戻ってきたら読み直す
  maxAge: MAX_AGE_MS,
  refreshOnFocus: true,
  // 並んでいるチャットの様子（状態・名前）は知らせのまま直す。消したチャットは外す
  reduce: {
    chat: (detail, e, key) => detail && withChatUpdate(detail, e.chat, keyParts(key).projectId),
    chat_deleted: (detail, e) => detail && withoutChat(detail, e.id),
  },
  // number が null の知らせは、いくつものタスク・タスク候補・分からないもの（そのプロジェクトの 1 件をすべて取り直す）。
  // チャットが入った・出た（つないだ・子チャットを作った・ノートを動かしたなど）も取り直す（並びのほかのチャットも変わりうる）
  reloadOn: {
    tasks: (e, key) => {
      const { projectId, number } = keyParts(key);
      if (e.project_id === projectId && (e.number === null || e.number === number)) return true;
      // ほかのプロジェクトのタスクの名前は応答に入っているので、参考資料が指すタスクの知らせでも取り直す（名前を変えた・消したを出し直す）
      const refs = detailStore.get(key).data?.refs;
      return refs !== undefined && refsPointToTask(refs, e.project_id, e.number);
    },
    chat: (e, key): boolean => chatMembershipChanged(detailStore.get(key).data ?? undefined, e.chat, keyParts(key).projectId),
  },
});

/** 全プロジェクトのタスク（⌘K の行。どのプロジェクトのタスクが変わっても取り直す。消したプロジェクトのタスクはコアが消す） */
const indexStore = createStore<TaskIndexEntry[]>({ load: () => tasksApi("GET /api/tasks"), reloadOn: { tasks: true, project_deleted: true } });

/** 全プロジェクトのタスク（enabled の間だけ読む） */
export const useTaskIndex = (enabled: boolean) => useStore(indexStore, { active: enabled });

/** そのプロジェクトのタスクの一覧（enabled でなければ読まない） */
export const useTaskBoard = (projectId: number, enabled = true) => useKeyedStore(boardStore, enabled ? projectId : undefined);

/** いくつかのプロジェクトのタスクの一覧を引く関数（渡したプロジェクトのどれかの一覧が変わったときだけ新しい関数になる） */
export const useTaskBoardsOf = (projectIds: readonly number[]) => useKeyedStores(boardStore, projectIds);

/** 一覧を読み直す（読めなかったときの「もう一度」。失敗は店の error に出る） */
export const reloadTaskBoard = (projectId: number): void => void boardStore.reload(projectId).catch(() => undefined);

/** 1 件（number が null なら読まない） */
export const useTaskDetail = (projectId: number, number: number | null) => useKeyedStore(detailStore, number === null ? undefined : detailKey(projectId, number));

/** 操作の応答の 1 件を入れる（一覧の行も直す） */
export function putTaskDetail(projectId: number, detail: TaskDetail): void {
  if (!taskDraftsAllowed(projectId, detail.task.number)) return;
  detailStore.set(detailKey(projectId, detail.task.number), detail);
  boardStore.update(projectId, (board) => withTask(board, detail.task));
}

/** 1 件を読み直し、届くまで待つ（失敗は店の error に出る） */
export const refreshTaskDetail = (projectId: number, number: number): Promise<void> =>
  detailStore.reload(detailKey(projectId, number)).then(
    () => undefined,
    () => undefined,
  );

/** 1 件を読み直す（読めなかったときの「もう一度」） */
export const reloadTaskDetail = (projectId: number, number: number): void => void refreshTaskDetail(projectId, number);

/** 届いている 1 件を直す（ステップの並べ替えを、応答を待たずに見せる） */
export const updateTaskDetail = (projectId: number, number: number, change: (detail: TaskDetail) => TaskDetail): void =>
  detailStore.update(detailKey(projectId, number), (detail) => detail && change(detail));

const reportDraftCleanupFailure = (error: unknown): void => console.warn("タスクの書きかけを片付けられませんでした", error);

/** null にすると、読み込み中の古い応答を無効にし、別ウィンドウで開きっぱなしの入力欄も閉じる。 */
export function forgetTask(projectId: number, number: number): Promise<void> {
  const cleanup = forgetTaskDrafts(projectId, number);
  detailStore.set(detailKey(projectId, number), null);
  boardStore.update(projectId, (board) => withoutTask(board, number));
  return cleanup.catch(reportDraftCleanupFailure);
}

export function useTaskDraftCleanup(): void {
  useServerEvent("tasks", (e) => {
    if (e.deleted && e.number !== null) void forgetTask(e.project_id, e.number);
  });
  useServerEvent("project_deleted", (e) => { void forgetProjectDrafts(e.id).catch(reportDraftCleanupFailure); });
  useServerEvent("project", (e) => allowProjectDrafts(e.project.id));
}

/** 操作の応答の候補を一覧に入れる */
export const putCandidateItem = (projectId: number, item: CandidateItem): void => boardStore.update(projectId, (board) => withCandidateItem(board, item));

/** 作ったフォルダを一覧に入れる */
export const putCandidateFolder = (projectId: number, heading: string): void => boardStore.update(projectId, (board) => withCandidateFolder(board, heading));

/** 名前を変えた候補・フォルダを、一覧と開閉の覚えで付いていかせる（同じことの知らせ notes が先に届いていても・あとで届いてもよい） */
export function followCandidateMove(move: CandidateMove): void {
  boardStore.update(move.projectId, (board) => movedBoard(board, move));
  followCandidateFolds(move);
}

/** いま届いている一覧（部品の外から。まだなら undefined） */
export const currentTaskBoard = (projectId: number): TaskBoard | undefined => boardStore.get(projectId).data;

/** タスク化した・ゴミ箱に入れた候補を一覧から外す */
export const forgetCandidateItem = (projectId: number, path: string): void => boardStore.update(projectId, (board) => withoutCandidateItem(board, path));

/**
 * 確かめ（ID ごと。チャットのカードが、ツールの結果の確かめ ID から読む）。まだ押されていないものは、その対象（タスク・タスク候補）の知らせ tasks で
 * 取り直す（押した・置き換わった・合わなくなったも tasks で届く）。済んだ確かめはもう変わらないので取り直さない。
 * null = もうない（タスクを消すと確かめも一緒に消える。読み直しの失敗として前の値を押せるまま残さない）
 */
const proposalStore: KeyedStore<number, TaskProposal | null> = createKeyedStore<number, TaskProposal | null>({
  load: (proposalId) => tasksApi("GET /api/task-proposals/:proposalId", { params: { proposalId } }).catch((e: unknown) => (isGone(e) ? null : Promise.reject(e))),
  reloadOn: {
    tasks: (e, id) => {
      const p = proposalStore.get(id).data;
      return p != null && p.status === "pending" && e.project_id === p.project_id && (e.number === null || e.number === p.task_number);
    },
  },
});

/** 1 つの確かめ（null なら読まない） */
export const useTaskProposal = (proposalId: number | null) => useKeyedStore(proposalStore, proposalId ?? undefined);

/** プロジェクトのまだ押されていない確かめ（タスク候補の行の下に出す。1 件の画面のないもの） */
const pendingStore = createKeyedStore<number, TaskProposal[]>({
  load: (projectId) => tasksApi("GET /api/projects/:projectId/task-proposals", { params: { projectId } }),
  reloadOn: { tasks: (e, projectId) => e.project_id === projectId },
  dropOn: { project_deleted: (e) => e.id },
});

/** まだ押されていない確かめ（enabled でなければ読まない。押されていない確かめのある候補があるときだけ読む） */
export const usePendingProposals = (projectId: number, enabled: boolean) => useKeyedStore(pendingStore, enabled ? projectId : undefined);

/** もうない確かめか（タスクを消した。押した・しないの応答も同じ） */
export const isGone = (e: unknown): boolean => e instanceof ApiError && e.status === 404;

/** もうない確かめにする（押した・しないが 404 で返ったとき。チャットのカードを押せない形にする） */
export const forgetTaskProposal = (proposalId: number): void => proposalStore.set(proposalId, null);

/** 押した・しないの応答の確かめを入れる（まだ押されていない一覧からは、知らせを待たずに外す） */
export function putTaskProposal(p: TaskProposal): void {
  proposalStore.set(p.id, p);
  if (p.status !== "pending") pendingStore.update(p.project_id, (list) => (list.some((x) => x.id === p.id) ? list.filter((x) => x.id !== p.id) : list));
}

/** タスクの頼み方（プロジェクトごと。⚙ の欄と 1 件の画面のボタンが読む。ほかのウィンドウで変えたものは知らせ task_prompts の中身で入れ替える） */
const promptStore = createKeyedStore<number, TaskPrompt[]>({
  load: (projectId) => tasksApi("GET /api/projects/:projectId/task-prompts", { params: { projectId } }),
  reduce: { task_prompts: (prompts, e, projectId) => (e.project_id === projectId ? e.prompts : prompts) },
  dropOn: { project_deleted: (e) => e.id },
});

/** そのプロジェクトの頼み方（TASK_PROMPT_KINDS の順） */
export const useTaskPrompts = (projectId: number) => useKeyedStore(promptStore, projectId);

/** 変えた応答の頼み方を入れる（知らせを待たずに） */
export const putTaskPrompts = (projectId: number, prompts: TaskPrompt[]): void => promptStore.set(projectId, prompts);

/** プロジェクトのタスク用ブランチ名接頭辞の固定設定（SSE task_branch_settings で追従） */
const branchSettingsStore = createKeyedStore<number, TaskBranchSettings>({
  load: (projectId) => tasksApi("GET /api/projects/:projectId/task-branch-settings", { params: { projectId } }),
  reduce: { task_branch_settings: (settings, e, projectId) => (e.project_id === projectId ? e.settings : settings) },
  dropOn: { project_deleted: (e) => e.id },
});

/** プロジェクトのブランチ名接頭辞の固定設定（undefined なら読まない） */
export const useTaskBranchSettings = (projectId: number | undefined) => useKeyedStore(branchSettingsStore, projectId);

/** 保存応答のブランチ名接頭辞の固定設定を即時に反映する */
export const putTaskBranchSettings = (projectId: number, settings: TaskBranchSettings): void => branchSettingsStore.set(projectId, settings);
