import { parentRunSpec, subagentRunSpec } from "@shared/ai/runSpec";
import { subagentTypeOf, type SubagentEntry } from "@shared/chat/subagents";
import { RunSpecBadge, useModels } from "@/features/ai/ui";
import { chatRuntime, useKnownChat } from "@/features/chat/ui";

/**
 * サブエージェントの動かし方のバッジ（AI の印・動いたモデル・推論の深さ・起動したチャットから受け継いだモード）。
 * 深さは実際の値だけ（届くまでは出さない。予定 = 指定、なければ起動したときの親の深さと違えば太字）。起動したチャットと違う項目は太字。分からない項目は出さない。
 * 種類（general-purpose など）は見出しに並べず、乗せたときの文の先頭に出す
 */
export function SubagentRunSpec({ entry, chatId }: { entry: SubagentEntry; chatId: number }) {
  const chat = useKnownChat(chatId);
  const runtime = chatRuntime.useFor(chatId);
  const models = useModels(chat?.provider);
  if (!chat) return null;
  return <RunSpecBadge spec={subagentRunSpec(entry, chat, models)} parent={parentRunSpec(chat, runtime, models)} tipHead={`種類: ${subagentTypeOf(entry)}`} />;
}
