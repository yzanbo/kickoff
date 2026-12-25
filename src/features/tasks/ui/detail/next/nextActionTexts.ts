// 1 件の画面の「次にやること」の枠の文の表: 状態ごとの見出し・文と、塗りつぶすボタン・移すボタン、AI の番で作業していないときの待ちごとのバッジと文。
// 見出しは何の作業か（AI の番は作業の名前・人の番はすること）、バッジはいまの様子（誰を待っているか）で、同じことを 2 か所に書かない。
// 状態・待ちの種類・送信待ちの理由を足したら、書き忘れを型の検査が止める。頼むボタンの名前と移す先は @shared/tasks/startButtons（同じ表を 2 つ持たない）
import type { QueueWaitReason, ResumeWait } from "@shared/chat/chatLive";
import type { TaskState } from "@shared/chat/chatTask";
import { STATE_LOOKS } from "@shared/chat/stateLooks";
import type { TaskLockKind } from "@shared/tasks/lock";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import type { ReviewSide } from "@shared/tasks/reviews";
import { formatDayTime } from "@/foundation/ui/lib/time";

/** 枠の色（誰の番か。状態のチップと同じ色。人の番 = 黄・AI = 青・人と AI = 紫） */
export type NextActionTone = "human" | "ai" | "both";

export interface NextActionBase {
  /** 見出し。AI の番は作業の名前（作業中・待ち・停止のどれでも同じなので「〜中」を付けない）、人の番はすること */
  title: string;
  /** 見出しに添える文（見出しだけで分かるなら null。AI の番の文は、いまのステップか待ちの文なので、いつも null） */
  text: string | null;
  /** 塗りつぶす頼むボタン（人の番で、頼むボタンがあるときだけ） */
  primary: TaskPromptKind | null;
  /**
   * 状態を移すボタンの移す先（なければ null）。レビュー確認 = 直す指摘がないときの次・実装後レビュー修正済み = 再レビューせずに進む先・
   * ステップ作成 = 止まっていて、続きを頼むチャットもないときに戻る先
   */
  move: TaskState | null;
}

const human = (title: string, text: string | null, patch: Partial<NextActionBase> = {}): NextActionBase => ({ title, text, primary: null, move: null, ...patch });
const ai = (title: string, patch: Partial<NextActionBase> = {}): NextActionBase => ({ title, text: null, primary: null, move: null, ...patch });

const READ_FINDINGS = "指摘を読み、直すものにチェックを付けます。";

export const NEXT_ACTIONS: Record<TaskState, NextActionBase | null> = {
  spec_writing: human("仕様を決める", "決まったら、レビューを頼みます。", { primary: "spec_review" }),
  spec_reviewing: ai("仕様レビュー"),
  spec_review_checking: human("仕様レビューの指摘を選ぶ", READ_FINDINGS, { move: "impl_waiting" }),
  spec_review_fixing: ai("仕様レビューの指摘の修正"),
  spec_review_fixed: human("仕様修正後の進め方を選ぶ", "仕様の修正が終わりました。実行するか、設計や再レビューを頼みます。", { primary: "execute" }),
  design_writing: ai("設計"),
  design_checking: human("設計書を確かめる", "設計書を読み、よければ実行します。", { primary: "execute" }),
  impl_waiting: human("実装を始める", "仕様が決まりました。実行するか、先に設計を頼みます。", { primary: "execute" }),
  impl_step_writing: ai("実装ステップの作成", { move: "impl_waiting" }),
  implementing: ai("実装"),
  impl_review_waiting: human("実装後レビューを頼む", "実装が終わりました。", { primary: "review" }),
  impl_reviewing: ai("実装後レビュー"),
  impl_review_checking: human("実装後レビューの指摘を選ぶ", READ_FINDINGS, { move: "done_checking" }),
  impl_review_fix_step_writing: ai("修正ステップの作成", { move: "impl_review_checking" }),
  impl_review_fixing: ai("実装後レビューの指摘の修正"),
  impl_review_fixed: human("指摘の修正後の進め方を選ぶ", "指摘の修正が終わりました。もう一度レビューを頼むか、完了確認へ進めます。", { primary: "review", move: "done_checking" }),
  done_checking: human("結果を確かめて完了にする", null),
  done: null,
  cancelled: null,
};

/** レビュー確認で、選ぶ指摘がないとき（未対応が 0 件・記録がない）の見出し */
export const REVIEW_RESULT_TITLES: Record<ReviewSide, string> = {
  spec: "仕様レビューの結果を確かめる",
  impl: "実装後レビューの結果を確かめる",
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

/** 人が次へ進める操作を待っている（作業の途中で AI が答えを待つ「回答待ち」とは分ける。押すと、続きではなく次の作業か状態へ進む） */
export const OPERATION_BADGE = "操作待ち";
/** 仕様作成（人と AI の番） */
export const TOGETHER_BADGE = "一緒に考える";
/** AI の作業中に、進めているステップの名前を出す文 */
export const currentStepLine = (step: string): string => `いまのステップ: ${step}`;

/** AI の番で、いつもの作業中ではない様子（openFirst = 「チャットを開く」を塗りつぶす・keepOn = 「続ける」も出せる） */
export interface WaitingLook {
  tone: NextActionTone;
  badge: string;
  /** chat = 「チャット「名前」」 */
  text: (chat: string) => string;
  openFirst: boolean;
  keepOn: boolean;
}

/** 人が答えるか直さないと続かない（黄色） */
const stuck = (badge: string, text: (chat: string) => string, keepOn = false): WaitingLook => ({ tone: "human", badge, text, openFirst: true, keepOn });
/** 待っていれば続く（青） */
const waiting = (badge: string, text: (chat: string) => string, keepOn = false): WaitingLook => ({ tone: "ai", badge, text, openFirst: false, keepOn });

export const WORKING_BADGE = "AI が作業中";
/** ボードの列・サイドバーと同じ言葉（同じチャットの同じ様子なので、名前もそこから引く） */
const ANSWER_BADGE = STATE_LOOKS.needs_input.label;
const TURN_BADGE = "順番待ち";
const QUEUE_STUCK_BADGE = "送信待ちが止まっています";

/** ロック中（作業中 = busy は、いまのステップと進みを出すので null） */
export const LOCK_LOOKS: Record<TaskLockKind, WaitingLook | null> = {
  busy: null,
  answer_waiting: stuck(ANSWER_BADGE, (chat) => `${chat}の質問に答えると、続きます。`),
  queued: waiting(TURN_BADGE, (chat) => `前の作業が終わると、自動で始まります。（${chat}の送信待ち）`),
  reserved: waiting(TURN_BADGE, (chat) => `作業場所の用意ができると、自動で始まります。（${chat}の予約）`),
};

/** 再開の指示を送っている（短い間だけ） */
const STARTING_LOOK = waiting(TURN_BADGE, () => "まもなく始まります。");
const PLACE_LOOK = waiting(TURN_BADGE, () => "作業場所の片付けが終わると、自動で始まります。");
/** 作業場所を移してから始める予約が、人の答えを待っている（文は、チャットの予約の行と同じもの） */
export const reservationLookOf = (text: string, error: string | null): WaitingLook => stuck("予約が待っています", () => (error === null ? text : `${text}: ${error}`));
/** 送信待ちに残ったまま、自動では送られない */
export const QUEUE_STUCK = stuck(QUEUE_STUCK_BADGE, () => "チャットを開いて、送信待ちを確かめてください。");

/** いまの依頼が送信待ちに残ったまま動かない理由ごと。「続ける」は出さない（新しい依頼になり、残っていた依頼が外れるため） */
export const QUEUE_LOOKS: Record<QueueWaitReason, WaitingLook> = {
  busy: QUEUE_STUCK,
  paused: stuck(QUEUE_STUCK_BADGE, () => "送信待ちを止めてあります。チャットで再開すると始まります。"),
  recovery: QUEUE_STUCK,
  handoff: QUEUE_STUCK,
  editing: QUEUE_STUCK,
  hold: QUEUE_STUCK,
  trust: stuck(QUEUE_STUCK_BADGE, () => "プロジェクトを信頼すると始まります。"),
  workplace: PLACE_LOOK,
  note: waiting(TURN_BADGE, () => "ノートの準備が終わると、自動で始まります。"),
  reservation: stuck(QUEUE_STUCK_BADGE, () => "作業場所を移す予約が待っています。チャットで、始めるかやめるかを選べます。"),
};

const RESUME_LOOKS: Record<Exclude<ResumeWait["kind"], "usage_limit">, WaitingLook> = {
  asking: stuck(ANSWER_BADGE, (chat) => `${chat}で、続けるかを答えてください。`, true),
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
export const STOPPED_BADGE = "AI が止まっています";
export const STOPPED_TEXTS = {
  keepOn: "作業の途中で止まっています。続きを頼めます。",
  steps: "ステップを確かめて、チャットで続きを頼みます。",
  noChat: "続きを頼むチャットがありません。前の状態に戻して、もう一度頼みます。",
} as const;
