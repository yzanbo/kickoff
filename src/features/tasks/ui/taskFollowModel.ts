// チャットの表示選択に合わせてツールパネルのタスク詳細を切り替える判定と、確認・保存の前後での整合性チェック（純粋）
import type { Chat } from "@shared/chat/types";
import type { ChatDisplaySelection } from "@/features/chat/ui";

/** 自動切り替えを行う画面のいまの条件 */
export interface TaskFollowContext {
  /** ツールパネル本体・ツールパネル別ウィンドウだけ true（チャットの右の欄・画面だけの別ウィンドウは false） */
  enabled: boolean;
  /** 利用者に見えているか（閉じたツールパネルは false） */
  visible: boolean;
  projectId: number;
  /** いま表示中のタスク番号（0 = 一覧） */
  open: number;
}

/** チャット情報の読み込みを待っている選択 */
export interface PendingChatFollow {
  seq: number;
  chatId: number;
  projectId: number;
  fromTask: number;
}

/** 切り替えを実行する対象 */
export interface TaskFollowIntent {
  seq: number;
  chatId: number;
  projectId: number;
  fromTask: number;
  toTask: number;
}

/** 自動切り替えの進行状態 */
export interface TaskFollowState {
  /** すでに判定を終えた・無視した・手動選択で取り消した最新の選択番号 */
  settledSeq: number;
  /** このプロジェクト自身に対する判定・消費で確定した最新の選択番号（別プロジェクトからの引き継ぎ時に未処理の選択を取りこぼさないため別に持つ） */
  ownProjectSettledSeq: number;
  /** チャットの読み込み完了を待っている選択（読み込み前に手動選択や別チャットが来たら捨てる） */
  pending: PendingChatFollow | null;
}

/** ツールパネルが別プロジェクトへ切り替わる瞬間に引き継ぐ、直前のプロジェクトでの選択消費位置 */
export interface PanelProjectHandoff {
  fromProjectId: number;
  settledSeq: number;
}

export interface TaskFollowEvaluation {
  state: TaskFollowState;
  /** 切り替えるべき行き先（切り替えないなら null） */
  intent: TaskFollowIntent | null;
  /** 進行中の確認ダイアログがあれば閉じるべきか */
  abortConfirm: boolean;
}

/** 初期状態（マウント時にすでにあった選択は過去の操作なので処理しない） */
export function initialTaskFollowState(initialSeq: number): TaskFollowState {
  return { settledSeq: initialSeq, ownProjectSettledSeq: initialSeq, pending: null };
}

/** プロジェクト跨ぎ切り替え時の初期 settledSeq を決める（別プロジェクトの同じ表示中パネルから移った直後だけ直前の消費位置を引き継ぐ） */
export function resolveInitialSettledSeq({
  handoff,
  projectId,
  currentSeq,
  enabled,
  visible,
}: {
  handoff: PanelProjectHandoff | null;
  projectId: number;
  currentSeq: number;
  enabled: boolean;
  visible: boolean;
}): number {
  if (enabled && visible && handoff !== null && handoff.fromProjectId !== projectId) {
    return handoff.settledSeq;
  }
  return currentSeq;
}

/** 手動でタスクを選んだ・一覧へ戻った・明示的な開く依頼を受けたとき: 読み込み待ち中の自動切り替えを取り消す */
export function cancelPendingFollow(state: TaskFollowState, currentSeq: number): TaskFollowState {
  return {
    settledSeq: Math.max(state.settledSeq, currentSeq),
    ownProjectSettledSeq: Math.max(state.ownProjectSettledSeq, currentSeq),
    pending: null,
  };
}

/** いまの画面条件とチャットの表示選択・チャット情報から、自動切り替えを行うか判定する */
export function evaluateTaskFollow(
  state: TaskFollowState,
  ctx: TaskFollowContext,
  selection: ChatDisplaySelection | null,
  chat: Pick<Chat, "id" | "project_id" | "task"> | undefined,
): TaskFollowEvaluation {
  if (!ctx.enabled) return { state, intent: null, abortConfirm: false };
  // チャット以外へ移った・子チャットを閉じた: 読み込み待ちも古い確認も止める（タスクの表示は保つ）
  if (selection === null) {
    return { state: state.pending ? { ...state, pending: null } : state, intent: null, abortConfirm: true };
  }
  // すでに判定を終えた選択（チャットの紐づけだけが後から変わった・同じチャット内を押した）は無視する
  if (selection.seq <= state.settledSeq) {
    return { state, intent: null, abortConfirm: false };
  }
  // 別プロジェクトのチャット: このプロジェクト側では消費するが、次のプロジェクトへ引き継げるよう ownProjectSettledSeq は進めない
  if (selection.projectId !== ctx.projectId) {
    return {
      state: { settledSeq: selection.seq, ownProjectSettledSeq: state.ownProjectSettledSeq, pending: null },
      intent: null,
      abortConfirm: true,
    };
  }
  // 閉じたパネル・一覧表示中: この選択を消費して表示を保つ
  if (!ctx.visible || ctx.open <= 0) {
    return {
      state: { settledSeq: selection.seq, ownProjectSettledSeq: selection.seq, pending: null },
      intent: null,
      abortConfirm: true,
    };
  }
  // 読み込み待ちのあいだに表示中のタスクが変わった（手動選択など）: 手動選択を優先して取り消す
  if (state.pending && state.pending.seq === selection.seq && state.pending.fromTask !== ctx.open) {
    return {
      state: { settledSeq: selection.seq, ownProjectSettledSeq: selection.seq, pending: null },
      intent: null,
      abortConfirm: true,
    };
  }
  // 対象チャットの情報がまだ届いていない: 読み込み完了まで保留する（古い確認は先に閉じる）
  const matched = chat?.id === selection.chatId ? chat : undefined;
  if (!matched) {
    const pending: PendingChatFollow =
      state.pending && state.pending.seq === selection.seq
        ? state.pending
        : { seq: selection.seq, chatId: selection.chatId, projectId: ctx.projectId, fromTask: ctx.open };
    return { state: { ...state, pending }, intent: null, abortConfirm: true };
  }
  // 紐づき情報が届いた: この選択はここで確定させ、後から紐づけだけが更新されても再発火しない
  const settled: TaskFollowState = { settledSeq: selection.seq, ownProjectSettledSeq: selection.seq, pending: null };
  const toTask = matched.project_id === ctx.projectId ? (matched.task?.number ?? null) : null;
  if (toTask === null || toTask === ctx.open) {
    return { state: settled, intent: null, abortConfirm: true };
  }
  return {
    state: settled,
    intent: { seq: selection.seq, chatId: selection.chatId, projectId: ctx.projectId, fromTask: ctx.open, toTask },
    abortConfirm: true,
  };
}

/** 確認の回答直後や保存完了後に、確認対象がいまも有効かを確かめる（チャット・詳細・行き先がすべて一致するか） */
export function isFollowIntentValid(
  intent: TaskFollowIntent,
  now: {
    selection: ChatDisplaySelection | null;
    visible: boolean;
    projectId: number;
    open: number;
    chat: Pick<Chat, "id" | "project_id" | "task"> | undefined;
  },
): boolean {
  if (!now.visible || now.projectId !== intent.projectId || now.open !== intent.fromTask) return false;
  if (!now.selection || now.selection.seq !== intent.seq || now.selection.chatId !== intent.chatId) return false;
  if (!now.chat || now.chat.id !== intent.chatId || now.chat.project_id !== intent.projectId) return false;
  return (now.chat.task?.number ?? null) === intent.toTask;
}
