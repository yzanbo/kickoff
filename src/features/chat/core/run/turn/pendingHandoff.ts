// 記録で引き継いだ会話で、まだ最後まで終わった作業がないチャットに、次の指示と一緒に渡す文を決める
import type { ChatEvent } from "@shared/chat/chatEvent";
import { errorMessage } from "@shared/foundation/errors";
import type { RunnerDeps } from "@/features/chat/core/run/runnerTypes";
import { prepareTranscriptHandoff, transcriptHandoffData } from "@/features/chat/core/transcriptHandoffPrepare";
import type { TurnContext, TurnRequest } from "./contributor";

/** いまの指示の発言より前の、最後の記録。発言は AI を動かす前に記録に入るので、引き継ぐ文はここまでで作る（入れると、同じ指示が 2 回渡る） */
export function beforeRequest(events: readonly ChatEvent[], request: Pick<TurnRequest, "promptId">): number {
  const asked = events.findLast((e) => e.type === "user" && request.promptId !== undefined && e.data.message_uuid === request.promptId);
  return asked ? asked.id - 1 : (events.at(-1)?.id ?? 0);
}

/** メインエージェントが動いた記録か（サブエージェントの中は除く。指示を受け取っていなければ残らない） */
const isAgentActivity = (e: ChatEvent) => (e.type === "text" || e.type === "thinking" || e.type === "tool_use") && !e.data.parent;

/**
 * after より後・through までに、AI の会話に届いていない発言があるか（純粋）。会話の ID があるだけでは決めない（会話を開けたあと、指示を送る前に終わることがある）。
 * AI が動いた・使用枠で止まったなら、指示は届いている。迷う終わり方は届いていないものに数える（2 度届いても重なるだけで、届かないと指示を失う）。
 * 手元のコマンド（/usage など）と /compact は、返事があっても、前の発言が届いた印にしない
 */
export function hasUnheardMessage(events: readonly ChatEvent[], { after, through }: { after: number; through: number }): boolean {
  let unheard = false;
  let beforeLast = false;
  for (const e of events) {
    if (e.id <= after || e.id > through) continue;
    if (e.type === "user") {
      beforeLast = unheard;
      unheard = true;
    } else if (e.type === "result" && (e.data.local_command || e.data.compact)) unheard = beforeLast;
    else if (isAgentActivity(e) || (e.type === "result" && e.data.usage_limit)) unheard = false;
  }
  return unheard;
}

/**
 * 次の指示に添える、記録で引き継ぐ文（なければ null）。前に添えた作業が AI に指示を渡せないまま終わっていたら、そのとき送った発言は残した文にも
 * AI の会話にもない。その発言まで入れて作り直し、印も新しくする（作り直せなければ、残した文を渡す）
 */
export async function handoffToSend(deps: Pick<RunnerDeps, "store" | "attachments">, ctx: Pick<TurnContext, "chat" | "request" | "record">): Promise<string | null> {
  const { chat, request } = ctx;
  const { store, attachments: files } = deps;
  const pending = store.events.pendingHandoff(chat.id);
  if (!pending) return null;
  if (!files) return pending.context;
  const events = store.events.list(chat.id);
  const through = beforeRequest(events, request);
  if (!hasUnheardMessage(events, { after: pending.through, through })) return pending.context;
  const prepared = await prepareTranscriptHandoff({ files, events: store.events }, chat.id, events, { through }).catch((e: unknown) => {
    console.warn(`[session] 記録で引き継ぐ文を作り直せませんでした: ${errorMessage(e)}`);
    return null;
  });
  if (!prepared) return pending.context;
  ctx.record({ type: "transcript_handoff", ...transcriptHandoffData(prepared, { through }) });
  return prepared.context;
}
