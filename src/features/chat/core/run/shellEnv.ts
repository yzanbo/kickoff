// 殻が、決まり（machine/step.ts）へ渡す読むだけの入力を、店と登録先から組む
import { preCompactSent } from "@/features/chat/core/run/machine/marks";
import type { Env, TrustHold } from "@/features/chat/core/run/machine/types";
import type { ChatRun } from "./chatRun";
import { QUITTING_NOTE } from "./quitPause";
import type { RunShell } from "./shell";

/** step に渡す読むだけの入力（時刻と ID・会話があるか・引き継ぎの門・圧縮前指示・信頼の門） */
export function shellEnvOf(shell: RunShell, chatId: number, run: ChatRun): Env {
  const { store } = shell.deps;
  // 信頼の門は作業場所の設定ファイルを読むので、始める直前に初めて呼ばれたときだけ読み、同じ出来事の中では覚えた答えを使う
  let hold: TrustHold | null | undefined;
  let noteWait: string | null | undefined;
  const chat = store.chats.get(chatId);
  const pending = shell.deps.providerHandoff?.pending(chatId);
  const switched = pending ? store.events.get(pending.eventId) : undefined;
  return {
    ...shell.outboxEnv(),
    shuttingDown: shell.shuttingDown,
    hasSession: Boolean(chat?.session_id),
    hasTurnEndTasks: shell.hooks.hasTurnEndTasks(chatId),
    providerHandoff: run.handoff()?.state ?? null,
    providerHandoffQueued: switched?.type === "provider_switched" ? (switched.data.queued_ids ?? []) : [],
    preCompact: chat ? shell.hooks.preCompactOf(chat.project_id) : null,
    preCompactSent: preCompactSent(run.marks),
    autoResumeOnReconnect: store.settings.get().auto_resume_on_reconnect,
    // 終わった実行の結果は、作業していないに戻るまで chats.status に書かないので、それを先に見る
    chatFailed: (run.endStatus ?? chat?.status) === "failed",
    trustHold: () => (hold === undefined ? (hold = shell.trustHoldOf(chatId)) : hold),
    workplaceHeld: () => shell.quitPause.holds(chatId) || shell.holds.heldChat(chatId),
    ...(shell.quitPause.holds(chatId) ? { heldNote: QUITTING_NOTE } : {}),
    noteWait: () => (noteWait === undefined ? (noteWait = chat ? shell.noteWaitOf(chat) : null) : noteWait),
  };
}
