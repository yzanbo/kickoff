// 続ける会話が AI の側にもうないとき（Claude Code は約 30 日で会話記録を消す・利用者が CLI で消した）、Kickoff の記録で引き継いで、新しい会話で同じ指示をもう 1 回だけ動かす。
// AI の切り替えの引き継ぎが待っている間の「会話がない」は providerSwitch が扱うので、ここでは動かし直さない
import type { ProviderTurnResult } from "@/features/ai/core/index";
import { NO_CONTEXT_LIMITS } from "@shared/chat/contextLimits";
import { errorMessage } from "@shared/foundation/errors";
import { appendSections } from "@/features/chat/core/prompt/compose";
import type { RunnerDeps } from "@/features/chat/core/run/runnerTypes";
import type { TurnKind } from "@/features/chat/core/run/machine/types";
import { prepareTranscriptHandoff, transcriptHandoffData } from "@/features/chat/core/transcriptHandoffPrepare";
import type { TurnContext, TurnRun } from "./contributor";
import { beforeRequest } from "./pendingHandoff";

/** 記録から続けると決めたときに残すお知らせ */
export const CONTINUED_FROM_RECORD = "以前の AI の会話が見つからなかったので、Kickoff の記録を引き継いで新しい会話で続けます";
/** 引き継ぐ文を添えられない指示（圧縮・/ のコマンド）だったので動かし直さなかったときに残すお知らせ */
export const SESSION_GONE_FOR_COMMAND = "以前の AI の会話が見つからないので、この操作はできませんでした。ふつうの指示を送ると、Kickoff の記録を引き継いで続けられます";

/** 動かし直す前の実行に足した発言を、もう一度渡す文（消えた会話に入ったので、新しい会話は知らない） */
const toldAgain = (told: readonly string[]): string | null =>
  told.length > 0 ? ["利用者は、今回の指示を送ったあとに、続けて次の発言も送っています。今回の指示の続きとして扱ってください。", ...told].join("\n\n") : null;

/** 会話がなかったときにすること（restart: 記録で引き継いで動かし直す / explain: 動かし直さず、できない訳を残す / keep: 失敗をそのまま返す） */
export type MissingSessionStep = "restart" | "explain" | "keep";

/** チャット欄に書いた / のコマンドか（/Users/… のようなパスで始まる文は、ふつうの指示） */
const isSlashCommand = (prompt: string) => /^\/[\w:.-]+(?:\s|$)/.test(prompt.trimStart());

/**
 * 1 回目の結果のあとにすること（純粋）。exists: 会話の本体が残っているか（undefined = 確かめる手段を持たない AI。失敗の文だけで決められる）。
 * 残っている・分からないなら動かし直さない（新しい会話に替えると、本当は続けられる会話を手放すため）
 */
export function missingSessionStep(at: {
  result: Pick<ProviderTurnResult, "status" | "sessionId" | "resumeSessionMissing">;
  /** 続けようとした会話（なければ null） */
  resumed: string | null;
  exists: boolean | null | undefined;
  aborted: boolean;
  /** AI の切り替えの引き継ぎが待っている */
  switching: boolean;
  kind: TurnKind;
  prompt: string;
}): MissingSessionStep {
  if (at.result.status !== "failed" || !at.result.resumeSessionMissing || at.resumed === null || at.result.sessionId !== at.resumed) return "keep";
  if (at.aborted || at.switching || at.exists === true || at.exists === null) return "keep";
  return at.kind === "compact" || at.kind === "pre_compact" || isSlashCommand(at.prompt) ? "explain" : "restart";
}

/**
 * プロバイダーを動かし、続ける会話がもうなければ、記録で引き継いで新しい会話で 1 回だけ動かし直す（それも失敗したら、その失敗を返す）。
 * handoff は、まだ渡し終えていない引き継ぐ文（動かし直すときは、作り直した文だけを渡す。両方を渡すと同じ発言が 2 回届く）/ told は、この実行に「いま」で足した発言
 */
export async function continueWithoutSession(deps: Pick<RunnerDeps, "store" | "providers" | "attachments" | "providerHandoff">, ctx: TurnContext, run: TurnRun, given: { handoff: string | null; told: () => readonly string[] }): Promise<ProviderTurnResult> {
  const { chat, cwd, kind, request, signal } = ctx;
  const { store, attachments: files } = deps;
  const switching = Boolean(deps.providerHandoff?.pending(chat.id));
  const first = await run((p) => ({ ...p, turnContext: appendSections(p.turnContext, given.handoff) }));
  if (!first.resumeSessionMissing || !chat.session_id) return first;
  const exists = await deps.providers[chat.provider].sessionExists?.(chat.session_id, [cwd]).catch(() => null);
  const step = missingSessionStep({ result: first, resumed: chat.session_id, exists, aborted: signal.aborted, switching, kind, prompt: request.prompt });
  if (step === "explain") ctx.record({ type: "notice", message: SESSION_GONE_FOR_COMMAND });
  if (step !== "restart" || !files) return first;

  const events = store.events.list(chat.id);
  const through = beforeRequest(events, request);
  const prepared = await prepareTranscriptHandoff({ files, events: store.events }, chat.id, events, { through }).catch((e: unknown) => {
    console.warn(`[session] 記録で引き継ぐ文を用意できませんでした: ${errorMessage(e)}`);
    return null;
  });
  if (!prepared) return first;
  if (signal.aborted) {
    if (prepared.created.length) await files.discard(prepared.created.map((a) => a.id)).catch(() => {});
    return { status: "cancelled", sessionId: first.sessionId };
  }
  // 動かし直す前に残す: 途中で止まっても、作業が最後まで終わるまで次の指示に添え続ける（pendingHandoff.ts。through は、いまの指示がまだ渡っていないことの印）。
  // この実行に添える文はもう集め終わっているので、この 1 回はここで足す
  store.chats.update(chat.id, { session_id: null, context_tokens: null, ...NO_CONTEXT_LIMITS });
  ctx.record({ type: "transcript_handoff", ...transcriptHandoffData(prepared, { through }) });
  ctx.record({ type: "notice", message: CONTINUED_FROM_RECORD });
  return run((p) => ({ ...p, resumeSessionId: null, turnContext: appendSections(p.turnContext, prepared.context, toldAgain(given.told())) }));
}
