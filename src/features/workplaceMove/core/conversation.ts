// 作業場所を移すときの、会話の用意: 会話を新しいセッションに写すか、移すと続けられない AI なら、新しい会話に渡す会話の記録を作る。
// チャットはまだ変えない（乗り換えは、移す手順 moveChats.ts が作業場所と一緒に書く）
import { errorMessage } from "@shared/foundation/errors";
import type { WorkplaceMoveReason } from "@shared/chat/chatEvent";
import type { Attachment, Chat } from "@shared/chat/types";
import type { ProviderId } from "@shared/settings/types";
import { providerCan } from "@shared/ai/providers";
import { prepareTranscriptHandoff, type ChatStoreDeps, type CopiedSession } from "@/features/chat/core/index";
import { Invalid } from "@/foundation/core/errors";
import type { AgentProvider } from "@/features/ai/core/index";
import { transcriptFilesOf, type UploadStore } from "@/features/attachments/core/index";

export interface ConversationDeps {
  store: Pick<ChatStoreDeps, "events" | "agentSessions">;
  providers: Record<ProviderId, AgentProvider>;
  /** 新しい会話に渡す会話の記録の長文を置く添付の保存先（作業場所を移しても会話を続けられない AI のとき） */
  uploads: Pick<UploadStore, "save" | "resolve">;
}

/** 移した先で会話を続ける用意（どちらも null なら、いまのセッションのまま移す） */
export interface PreparedConversation {
  /** 写して作った新しいセッション */
  copied: CopiedSession | null;
  /** 新しい会話にして渡す、会話の記録 */
  handoff: { context: string; created: Attachment[] } | null;
}

const AS_IS: PreparedConversation = { copied: null, handoff: null };

/** 利用者・AI が移すとき（写せなければ移さない）か、Kickoff が自動で変えるとき（作業場所はもうないので、写せなくても移す） */
export const isManual = (reason: WorkplaceMoveReason) => reason === "user" || reason === "ai";

/**
 * 会話を移した先へ持っていく用意をする。移しても会話を続けられない AI（続きの会話が元の作業フォルダのまま動く）は、新しい会話にして渡す会話の記録を作る。
 * ほかは会話を新しいセッションに写し（直近の区切りだけ）、写せなければ利用者・AI が移すときは移さずに 400
 * （会話が AI の側にもうないときは、新しい会話にして記録を引き継ぐ）
 */
export async function prepareConversation(deps: ConversationDeps, chat: Chat, fromDir: string, reason: WorkplaceMoveReason): Promise<PreparedConversation> {
  const old = chat.session_id;
  if (!old) return AS_IS;
  const restart = async (manual: boolean) => ({ copied: null, handoff: await restartHandoff(deps, chat.id, manual) });
  if (!providerCan(chat.provider, "workplace_resume")) return restart(isManual(reason));
  const provider = deps.providers[chat.provider];
  const copyForMove = provider.sessions?.copyForMove;
  if (!copyForMove) return AS_IS;
  let failure = "会話記録が見つかりません";
  try {
    const copied = await copyForMove(old, fromDir);
    if (copied) {
      // 移す前に Kickoff が止まっても、写した会話を片付けが拾えるように覚える（chat の copyExactly と同じ）
      deps.store.agentSessions.remember({ session_id: copied.sessionId, provider: chat.provider, project_id: chat.project_id, cwd: fromDir });
      return { copied, handoff: null };
    }
  } catch (e) {
    failure = errorMessage(e);
  }
  // 自動で変えるときは写さずに移し、次に送ったときに chat の missingSession が引き継ぐ
  if (!isManual(reason)) return AS_IS;
  // 会話が AI の側にもうないことは移さない理由にせず、記録で引き継ぐ
  if ((await provider.sessionExists?.(old, [fromDir])) === false) return restart(true);
  throw new Invalid(`会話を新しいセッションに写せなかったので、作業場所を移しませんでした（${failure}）`);
}

/**
 * 新しい会話に渡す会話の記録（AI を替えて続けると同じ chat の prepareTranscriptHandoff。長ければ全文を添付の置き場に置く）。用意できなければ、利用者・AI が移すときは移さずに 400、
 * 自動で変えるとき（元の作業場所はもうない）は記録の読み方だけを案内する（元の会話は元の作業フォルダでしか続かないので、続けない）
 */
async function restartHandoff(deps: ConversationDeps, chatId: number, manual: boolean): Promise<{ context: string; created: Attachment[] }> {
  const lead = "作業場所を移したので、新しい会話で続けます。";
  try {
    const prepared = await prepareTranscriptHandoff({ files: transcriptFilesOf(deps.uploads), events: deps.store.events }, chatId, deps.store.events.list(chatId));
    return { context: `${lead}${prepared.context}`, created: prepared.created };
  } catch (e) {
    if (manual) throw new Invalid(`新しい会話に渡す会話の記録を用意できなかったので、作業場所を移しませんでした（${errorMessage(e)}）`);
    return { context: `${lead}以前の会話の記録を用意できませんでした（${errorMessage(e)}）。必要なら kickoff_chat の read_chat でチャット ${chatId} の記録を確認してください。`, created: [] };
  }
}
