// サブエージェントのことを、新しい子チャットで聞く
import type { Attachment, Chat } from "@shared/chat/types";
import type { ChatOptionsState } from "@/features/ai/ui";
import { turnsApi } from "@/features/chat/ui";

/**
 * サブエージェントの会話の記録を添えた子チャットを作る。欄は作ったあとも残るので、作れたら ultracode と規模をオフに戻す
 * （子チャットはいつもオフで始まる。残すと、気づかないうちに次の子チャットもオンになる）
 */
export async function askInNewChild(chatId: number, agentId: string, input: { text: string; attachments: Attachment[] }, options: Pick<ChatOptionsState, "options" | "startNextChat">): Promise<Chat> {
  const child = await turnsApi.askSubagentInChild(chatId, agentId, { ...input, options: options.options });
  options.startNextChat();
  return child;
}
