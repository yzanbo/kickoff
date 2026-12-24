// 1 回の実行の結果をチャットに反映し、作業の終わりの記録（止まったサブエージェントのお知らせと result）を残す。起動のとき抜けた終わりの記録を足すのも同じ関数
import { unfinishedSubagents } from "@shared/chat/subagents";
import { lastTurnSince } from "@shared/chat/turnEnds";
import type { ChatEventData, ChatEventDataOf } from "@shared/chat/chatEvent";
import type { ChatStoreDeps } from "@/features/chat/core/stores";
import type { ProviderTurnResult } from "@/features/ai/core/index";
import { recordEvent } from "@/features/chat/core/run/record";
import type { ChatRun } from "@/features/chat/core/run/chatRun";
import { cutLeftWorkflows } from "./workflowRecorder";

/** 結果をチャットに反映する（状態・費用・回数・コンテキスト・未読） */
export function applyResult(
  store: Pick<ChatStoreDeps, "chats" | "events" | "settings" | "projects" | "groups">,
  runtime: ChatRun,
  result: ProviderTurnResult,
  compact: boolean,
  since: number,
  network: boolean,
  localCommand: boolean,
  compactOnly = false,
) {
  const { chatId } = runtime;
  const current = store.chats.get(chatId)!;
  // 状態（result.status）は、作業の終わりにすることが済んで作業していないに戻ったときに殻が書く（chats.status は段階の写し）
  store.chats.update(chatId, {
    session_id: result.sessionId ?? current.session_id,
    cost_usd: current.cost_usd + (result.costUsd ?? 0),
    // 要約は会話の回数・最後の回答に数えない
    num_turns: current.num_turns + (compact ? 0 : (result.turns ?? 0)),
    error: result.error ?? null,
    ...(result.context
      ? { context_tokens: result.context.tokens, context_window: result.context.window ?? current.context_window }
      : compact && result.status === "completed"
        ? // 要約したあとの大きさが分からないときは、次の応答まで空にしておく
          { context_tokens: null }
        : {}),
    // 終わったら「未読」にする（中断・要約のときは除く）。最後の結果を一番下まで見ると消える
    unread: compact || result.status === "cancelled" ? current.unread : true,
  });
  // 止まったサブエージェントのお知らせは、通信の切断のときは出さない（つながってから再開する段取りが知らせる）。要約は compact イベントだけを残す（失敗したときは理由を残す）
  const end: ChatEventDataOf<"result"> = {
    status: result.status,
    text: result.status === "completed" ? result.result : result.error,
    ...(network ? { network: true } : {}),
    ...(localCommand ? { local_command: true } : {}),
    ...(result.usageLimit ? { usage_limit: { resets_at: result.usageLimit.resetsAt ?? null } } : {}),
    ...(compactOnly ? { compact: true as const } : {}),
    ...resumePointOf(result),
  };
  recordTurnEnd(store, chatId, { since: compact || network ? null : since, result: compact && result.status === "completed" ? null : end }, (event) => void recordEvent(store, runtime, event));
}

/**
 * 作業の終わりの記録に残す、分岐・巻き戻しの起点（最後まで終わったときだけ。止めた作業の最後のメッセージはセッションに残らないことがある）。
 * session_id はメッセージの ID を返さない AI（ACP）でも残す: 会話を丸ごと写す AI は、起点がいまのセッションの最後かを session_id だけで見る
 * （continuationAt の copy）。message_id は時点を指して写す AI だけが使う
 */
export function resumePointOf(result: ProviderTurnResult): Pick<ChatEventDataOf<"result">, "session_id" | "message_id"> {
  if (result.status !== "completed" || !result.sessionId) return {};
  return { session_id: result.sessionId, ...(result.lastMessageId ? { message_id: result.lastMessageId } : {}) };
}

/**
 * 作業の終わりの記録: その作業（since より後）で始めて終わっていないサブエージェントのお知らせ（since が null なら出さない。Claude Code のプロセスが終わるため、
 * 見た目は進んでいるようで実は止まっているのを防ぐ）と、終わりの記録 result（ターンの境目・サブエージェントの数え方の区切り。null なら残さない）
 */
export function recordTurnEnd(store: Pick<ChatStoreDeps, "events">, chatId: number, end: { since: number | null; result: ChatEventDataOf<"result"> | null }, add: (event: ChatEventData) => void = (event) => void store.events.add(chatId, event)) {
  const notice = end.since === null ? null : stoppedSubagentsNotice(unfinishedSubagents(store.events.forSubagents(chatId), end.since).map((s) => s.description));
  if (notice) add({ type: "notice", message: notice });
  if (end.result) add({ type: "result", ...end.result });
}

/** 止まった作業（最後の作業）の始まり。これより後の記録がその作業のもの */
export const stoppedTurnSince = (store: Pick<ChatStoreDeps, "events">, chatId: number): number => lastTurnSince(store.events.list(chatId, { types: ["user", "workflow", "result", "error"] }));

/** 作業の終わりとともに止まったサブエージェントのお知らせ（作業の終わりと、起動のときに終わりの記録を足すときで同じ文。なければ null） */
export function stoppedSubagentsNotice(descriptions: string[]): string | null {
  if (descriptions.length === 0) return null;
  return `サブエージェント ${descriptions.length} 件（${descriptions.join("、")}）は、作業の終わりとともに止まりました。続けるときは、サブエージェントの一覧の「再開」を押してください。`;
}

/**
 * 起動のときの復旧: 途中で止まった印のあるチャット（store.chats.recoverInterrupted の答え）のうち、最後の作業に終わりの記録（result）がないもの
 * （最後の自分の発言より後に result がない。アプリを終えたとき・落ちたときは applyResult が書く前に DB が閉じる）に、終わりの記録を足す（recordTurnEnd）。
 * 終わりの記録があるかによらず、動いているまま残ったワークフローの行は、途中で止まったに書き換える。
 * status はチャットの状態に合わせる（失敗ならチャットの error を文に、中断なら中断）。足したチャットの ID を返す（もう終わりがあれば足さないので、起動し直しても 2 回は足さない）
 */
export function endInterruptedTurns(store: Pick<ChatStoreDeps, "chats" | "events" | "settings" | "projects" | "groups">, chatIds: readonly number[]): number[] {
  const ended: number[] = [];
  for (const chatId of chatIds) {
    cutLeftWorkflows(store, chatId);
    const chat = store.chats.get(chatId);
    if (!chat || (chat.status !== "failed" && chat.status !== "cancelled")) continue;
    const lastUser = store.events.latestUserId(chatId);
    const lastResult = store.events.latestResultId(chatId);
    if (lastUser === null || (lastResult !== null && lastResult > lastUser)) continue;
    recordTurnEnd(store, chatId, { since: stoppedTurnSince(store, chatId), result: chat.status === "failed" ? { status: "failed", ...(chat.error ? { text: chat.error } : {}) } : { status: "cancelled" } });
    ended.push(chatId);
  }
  return ended;
}
