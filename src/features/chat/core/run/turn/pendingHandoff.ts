// 記録で引き継いだ会話で、まだ最後まで終わった作業がないチャットに、次の指示と一緒に渡す文を決める
import type { ChatEvent } from "@shared/chat/chatEvent";
import { errorMessage } from "@shared/foundation/errors";
import type { RunnerDeps } from "@/features/chat/core/run/runner";
import { prepareTranscriptHandoff, transcriptHandoffData } from "@/features/chat/core/transcriptHandoffPrepare";
import type { TurnContext, TurnRequest } from "./contributor";

/** いまの指示の発言より前の、最後の記録。発言は AI を動かす前に記録に入るので、引き継ぐ文はここまでで作る（入れると、同じ指示が 2 回渡る） */
export function beforeRequest(events: readonly ChatEvent[], request: Pick<TurnRequest, "promptId">): number {
  const asked = events.findLast((e) => e.type === "user" && request.promptId !== undefined && e.data.message_uuid === request.promptId);
  return asked ? asked.id - 1 : (events.at(-1)?.id ?? 0);
}

/**
 * 次の指示に添える、記録で引き継ぐ文（なければ null）。前に添えた作業が会話を開けないまま終わっていたら、そのとき送った発言は残した文にも
 * AI の会話にもない。その発言まで入れて作り直し、印も新しくする（作り直せなければ、残した文を渡す）
 */
export async function handoffToSend(deps: Pick<RunnerDeps, "store" | "attachments">, ctx: Pick<TurnContext, "chat" | "request" | "record">): Promise<string | null> {
  const { chat, request } = ctx;
  const { store, attachments: files } = deps;
  const pending = store.events.pendingHandoff(chat.id);
  if (!pending) return null;
  if (chat.session_id || !files) return pending.context;
  const events = store.events.list(chat.id);
  const through = beforeRequest(events, request);
  if (!events.some((e) => e.type === "user" && e.id > pending.through && e.id <= through)) return pending.context;
  const prepared = await prepareTranscriptHandoff({ files, events: store.events }, chat.id, events, { through }).catch((e: unknown) => {
    console.warn(`[session] 記録で引き継ぐ文を作り直せませんでした: ${errorMessage(e)}`);
    return null;
  });
  if (!prepared) return pending.context;
  ctx.record({ type: "transcript_handoff", ...transcriptHandoffData(prepared, { through }) });
  return prepared.context;
}
