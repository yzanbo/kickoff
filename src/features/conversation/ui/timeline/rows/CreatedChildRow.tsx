import { createdChatIdOf } from "@shared/chat/aiCreateChat";
import type { ToolCall } from "@/features/chat/ui";
import { ToolGroup } from "@/features/conversation/ui/tools/ToolGroup";

/**
 * AI が子チャットを作った呼び出しの行。作れたら何も出さない（その子チャットのカードが、この行の下に出る = 行そのものがカードの置き場）。
 * 作っている途中（承認待ち）・作れなかったときは、ふつうのツールの行として出す
 */
export function CreatedChildRow({ call, rel, active }: { call: ToolCall; rel: (s: string) => string; active: boolean }) {
  const made = call.result && !call.result.data.is_error && createdChatIdOf(call.result.data.content) !== null;
  return made ? null : <ToolGroup tools={[call]} rel={rel} active={active} />;
}
