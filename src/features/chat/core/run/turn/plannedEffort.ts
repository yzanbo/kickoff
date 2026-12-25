// 作業の始めに残す、推論の深さの予定（送ったときの値）。実際の値を知らせる AI だけ（画面は出さず、実際の値が予定と違うかを見るのに使う。作業の区切りの印にもなる）
import { providerCan } from "@shared/ai/providers";
import type { Chat } from "@shared/chat/types";
import type { RunnerDeps } from "@/features/chat/core/run/runnerTypes";
import { recordEvent } from "@/features/chat/core/run/record";
import type { ChatRun } from "@/features/chat/core/run/chatRun";

/**
 * 予定の値: チャットで選んだ深さ。「指定しない」なら AI の設定から求めた既定（Claude は環境変数と設定ファイル。入力欄の「既定（High）」と同じ値）、
 * それも分からなければ null。記録は作業の区切りにもなる（turnEffort.ts は、これより後ろの実際の値だけをこの作業のものとみなす）。
 * 既定を読めなくても作業は止めない
 */
export async function recordPlannedEffort(deps: Pick<RunnerDeps, "store" | "providers">, runtime: ChatRun, chat: Chat, model: string | null, cwd: string): Promise<void> {
  if (!providerCan(chat.provider, "actual_effort")) return;
  const fallback = chat.effort === null ? await deps.providers[chat.provider].effortDefault?.(model, cwd).catch(() => null) : null;
  recordEvent(deps.store, runtime, { type: "effort", level: chat.effort ?? fallback?.effort ?? null, planned: true });
}
