// RunShell の命令実行（start_turn・tell・clear_session・recovery・trust など。shell.ts から分離）
import { randomUUID } from "node:crypto";
import type { Effect } from "@/features/chat/core/run/machine/types";
import { busyPreCompactMessage } from "@shared/chat/prompts";
import type { ChatRun } from "./chatRun";
import { recordEvent } from "./record";
import type { RunShell } from "./shell";
import { startTurn, tellItem } from "./turnStart";

/** step が返した Effect を 1 件実行する */
export function executeShellEffect(shell: RunShell, chatId: number, run: ChatRun, effect: Effect, started: Promise<void>[]): void {
  const { store } = shell.deps;
  if (effect.do === "start_turn") {
    // 始められた = もう信頼の答えを待っていない
    shell.trustAsks.withdraw(chatId);
    const start = startTurn(shell, chatId, run, effect);
    start.catch(() => {});
    started.push(start);
  } else if (effect.do === "tell") {
    void tellItem(shell, chatId, run, effect);
  } else if (effect.do === "tell_pre_compact") {
    const uuid = randomUUID();
    const ok = Boolean(run.handle?.control?.tell(busyPreCompactMessage(effect.text), uuid));
    if (ok) recordEvent(store, run, { type: "user", text: effect.text, pre_compact: true, message_uuid: uuid });
    shell.dispatch(chatId, { type: "pre_compact_told", ok });
  } else if (effect.do === "abort_turn") {
    run.handle?.abort.abort();
  } else if (effect.do === "clear_session") {
    // 自分で頼んだ: 止まったあとの再開の段取り（前の会話の続きを頼むもの）をやめる。コンテキストの大きさは、次の応答まで分からない。
    // ほかの AI に戻しても、消去前の会話を再開しない。新しい会話: 次に上限に近づいたら、また圧縮前指示を送る（消去の記録から導く preCompactSent）
    shell.dispatch(chatId, { type: "forget_recovery" });
    store.chats.update(chatId, { session_id: null, context_tokens: null });
    shell.deps.providerHandoff?.cleared(chatId);
    recordEvent(store, run, { type: "context_cleared" });
  } else if (effect.do === "edit_timer") {
    run.editTimer(effect.lane, effect.on, () => shell.dispatch(chatId, { type: "edit_hold_expired", lane: effect.lane }));
  } else if (effect.do === "record") {
    if (effect.kind === "error") store.events.add(chatId, { type: "error", message: effect.message });
    else recordEvent(store, run, { type: "notice", message: effect.message, ...(effect.leftover ? { leftover: true } : {}) });
  } else if (effect.do === "queue_removed") {
    shell.queueRemoved(effect.items);
  } else if (
    effect.do === "watch" ||
    effect.do === "ask_recovery" ||
    effect.do === "withdraw_ask" ||
    effect.do === "resume_recovery" ||
    effect.do === "lookup_limit"
  ) {
    shell.recovery.run(chatId, effect);
  } else if (effect.do === "resume_pending") {
    store.chats.setResumePending([chatId], effect.value);
  } else if (effect.do === "acknowledge_failure") {
    store.chats.acknowledgeFailure(chatId);
  } else if (effect.do === "refresh_usage") {
    // 作業を終えた AI の枠だけを読み直す（ほかの AI の枠はこの作業で変わらない）
    const provider = store.chats.get(chatId)?.provider;
    if (provider) shell.deps.usage.afterTurn(provider);
  } else if (effect.do === "run_turn_end_tasks" || effect.do === "drop_turn_end_tasks") {
    shell.hooks.turnEndTasks(chatId, run, effect);
  } else if (
    effect.do === "run_reserved" ||
    effect.do === "abort_reserved" ||
    effect.do === "clean_reserved" ||
    effect.do === "reserved_failed" ||
    effect.do === "reserved_gone" ||
    effect.do === "restore_status"
  ) {
    shell.reservations.run(chatId, effect);
  } else if (effect.do === "ask_trust") {
    shell.trustAsks.ask(chatId, effect.message);
  }
}
