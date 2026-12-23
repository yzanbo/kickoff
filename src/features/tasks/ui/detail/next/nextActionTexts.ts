// 1 件の画面の「次にやること」の枠の文の表: 状態ごとの文と、塗りつぶすボタン・移すボタン、AI の番で作業していないときの待ちごとの文。
// 状態・待ちの種類・送信待ちの理由を足したら、書き忘れを型の検査が止める。頼むボタンの名前と移す先は @shared/tasks/startButtons（同じ表を 2 つ持たない）
import type { QueueWaitReason, ResumeWait } from "@shared/chat/chatLive";
import type { TaskState } from "@shared/chat/chatTask";
import type { TaskLockKind } from "@shared/tasks/lock";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import type { ReviewSide } from "@shared/tasks/reviews";
import { formatDayTime } from "@/foundation/ui/lib/time";

/** 枠の色（誰の番か。状態のチップと同じ色。人の番 = 黄・AI = 青・人と AI = 紫） */
export type NextActionTone = "human" | "ai" | "both";

export interface NextActionBase {
  /** いつもの文（AI の番では、作業中の文） */
  text: string;
  /** 塗りつぶす頼むボタン（人の番で、頼むボタンがあるときだけ） */
  primary: TaskPromptKind | null;
  /**
   * 状態を移すボタンの移す先（なければ null）。レビュー確認 = 直す指摘がないときの次・実装後レビュー修正済み = 再レビューせずに進む先・
   * ステップ作成 = 止まっていて、続きを頼むチャットもないときに戻る先
   */
  move: TaskState | null;
}

const base = (text: string, patch: Partial<NextActionBase> = {}): NextActionBase => ({ text, primary: null, move: null, ...patch });

const READ_FINDINGS = "指摘を読み、直すものにチェックを付けます。";

export const NEXT_ACTIONS: Record<TaskState, NextActionBase | null> = {
  spec_writing: base("仕様が決まったら、レビューを頼みます。", { primary: "spec_review" }),
  spec_reviewing: base("仕様をレビューしています。"),
  spec_review_checking: base(READ_FINDINGS, { move: "impl_waiting" }),
  spec_review_fixing: base("仕様の指摘を直しています。"),
  spec_review_fixed: base("仕様の修正が終わりました。実行するか、設計や再レビューを頼みます。", { primary: "execute" }),
  design_writing: base("設計しています。"),
  design_checking: base("設計書を読み、よければ実行します。", { primary: "execute" }),
  impl_waiting: base("仕様が決まりました。実行するか、先に設計を頼みます。", { primary: "execute" }),
  impl_step_writing: base("実装のステップを書いています。", { move: "impl_waiting" }),
  implementing: base("実装しています。"),
  impl_review_waiting: base("実装が終わりました。レビューを頼みます。", { primary: "review" }),
  impl_reviewing: base("実装をレビューしています。"),
  impl_review_checking: base(READ_FINDINGS, { move: "done_checking" }),
  impl_review_fix_step_writing: base("修正ステップを書いています。", { move: "impl_review_checking" }),
  impl_review_fixing: base("指摘を直しています。"),
  impl_review_fixed: base("指摘の修正が終わりました。もう一度レビューを頼むか、完了確認へ進めます。", { primary: "review", move: "done_checking" }),
  done_checking: base("結果を確かめて、完了にします。"),
  done: null,
  cancelled: null,
};

/** レビュー確認で、直す範囲の未対応が 0 件のときの文（移すボタンと並ぶ） */
export const NOTHING_TO_FIX: Record<ReviewSide, string> = {
  spec: "直す指摘はありません。実装へ進めます。",
  impl: "直す指摘はありません。完了確認へ進めます。",
};
/** 指摘の登録もレビューの回もなく、レビューのファイルだけがあるときの文（指摘がファイルの中にだけあるかもしれないので、「ありません」と言い切らない） */
export const ONLY_REVIEW_FILE = "レビューのファイルを読み、問題がなければ進めます。";
/** 指摘の登録もレビューの回もなく、ファイルの一覧をまだ読めていないときの文 */
export const NO_FINDINGS_YET = "登録された指摘は、まだありません。";

/** AI の番で、いつもの作業中ではない様子（openFirst = 「チャットを開く」を塗りつぶす・keepOn = 「続ける」も出せる） */
export interface WaitingLook {
  tone: NextActionTone;
  label: string;
  /** chat = 「チャット「名前」」 */
  text: (chat: string) => string;
  openFirst: boolean;
  keepOn: boolean;
}

/** 人が答えるか直さないと続かない（黄色） */
const stuck = (label: string, text: (chat: string) => string, keepOn = false): WaitingLook => ({ tone: "human", label, text, openFirst: true, keepOn });
/** 待っていれば続く（青） */
const waiting = (label: string, text: (chat: string) => string, keepOn = false): WaitingLook => ({ tone: "ai", label, text, openFirst: false, keepOn });

export const WORKING_LABEL = "AI が作業中";
const ANSWER_LABEL = "AI が返事を待っています";
const TURN_LABEL = "順番待ち";
const QUEUE_STUCK_LABEL = "送信待ちが止まっています";

/** ロック中（作業中 = busy は、状態の文と進みを出すので null） */
export const LOCK_LOOKS: Record<TaskLockKind, WaitingLook | null> = {
  busy: null,
  answer_waiting: stuck(ANSWER_LABEL, (chat) => `${chat}の質問に答えると、続きます。`),
  queued: waiting(TURN_LABEL, (chat) => `前の作業が終わると、自動で始まります。（${chat}の送信待ち）`),
};

/** 再開の指示を送っている（短い間だけ） */
const STARTING_LOOK = waiting(TURN_LABEL, () => "まもなく始まります。");
const PLACE_LOOK = waiting(TURN_LABEL, () => "作業場所の片付けが終わると、自動で始まります。");
/** 送信待ちに残ったまま、自動では送られない */
export const QUEUE_STUCK = stuck(QUEUE_STUCK_LABEL, () => "チャットを開いて、送信待ちを確かめてください。");

/** いまの依頼が送信待ちに残ったまま動かない理由ごと。「続ける」は出さない（新しい依頼になり、残っていた依頼が外れるため） */
export const QUEUE_LOOKS: Record<QueueWaitReason, WaitingLook> = {
  busy: QUEUE_STUCK,
  paused: stuck(QUEUE_STUCK_LABEL, () => "送信待ちを止めてあります。チャットで再開すると始まります。"),
  recovery: QUEUE_STUCK,
  handoff: QUEUE_STUCK,
  editing: QUEUE_STUCK,
  hold: QUEUE_STUCK,
  trust: stuck(QUEUE_STUCK_LABEL, () => "プロジェクトを信頼すると始まります。"),
  workplace: PLACE_LOOK,
  note: waiting(TURN_LABEL, () => "ノートの準備が終わると、自動で始まります。"),
};

const RESUME_LOOKS: Record<Exclude<ResumeWait["kind"], "usage_limit">, WaitingLook> = {
  asking: stuck(ANSWER_LABEL, (chat) => `${chat}で、続けるかを答えてください。`, true),
  reconnect: waiting("自動で再開します", () => "通信が戻ると、自動で続きます。", true),
  workplace: PLACE_LOOK,
  resuming: STARTING_LOOK,
};

/** 止まった作業の再開を待っている様子（使用枠の戻る時刻は、分かれば添える） */
export function resumeLookOf(wait: ResumeWait): WaitingLook {
  if (wait.kind !== "usage_limit") return RESUME_LOOKS[wait.kind];
  const at = wait.resets_at === null ? "" : `（${formatDayTime(wait.resets_at)}）`;
  return waiting("使用枠を待っています", () => `使用枠が戻ったら${at}、続けるかを確かめます。`, true);
}

/** 止まっていて、待ちもない（人が続きを頼む） */
export const STOPPED_LABEL = "AI が止まっています";
export const STOPPED_TEXTS = {
  keepOn: "作業の途中で止まっています。続きを頼めます。",
  steps: "ステップを確かめて、チャットで続きを頼みます。",
  noChat: "続きを頼むチャットがありません。前の状態に戻して、もう一度頼みます。",
} as const;
