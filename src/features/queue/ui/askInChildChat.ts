// 送信待ちの指示を、子チャットで聞く（右クリックのメニュー。会話を引き継ぐ / 新しく始めるを選んで子チャットを作って送り、設定の「子チャットを作ったとき」で開く）
import type { QueuedMessage } from "@shared/chat/types";
import { childChatsApi } from "@/features/childChats/ui/index";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { useChatScreen } from "@/features/chat/ui";
import { openCreatedChild } from "@/features/chat/ui";
import { seedOf } from "./askInNewChat";
import type { QueueController } from "./queueController";

/**
 * 送信待ちの指示を子チャットで聞く操作（enabled でなければ undefined で、メニューに出さない。ノートのチャット・アーカイブ済みでは作れない）。
 * 選んだ指示の文（列の順に空行でつなぐ）と添付で子チャットを作ってすぐ送り（inherit なら、このチャットの会話を引き継ぐ。チャット欄の送信ボタンの右の子チャットのボタンと同じ）、
 * 設定の「子チャットを作ったとき」（右の欄 / 別ウィンドウ / 開かない）で開く。選択（モデルなど）は渡さず、設定どおり（プロジェクトの既定 → 設定の既定）にする
 * （親の選択を引き継がない。発言の右クリックの「新しい子チャットで聞く」・チャット欄の送信ボタンの右の子チャットのボタンと同じ）。
 * remove: 送信待ちから外す（子チャットへ移す）/ 外さない（このチャットでも、このあと送る）
 */
export function useAskInChildChat(queue: QueuedMessage[], enabled: boolean, c: QueueController) {
  const { chatId } = useChatScreen();
  if (!enabled) return undefined;
  return (ids: string[], remove: boolean, inherit: boolean) => {
    const seed = seedOf(queue, ids);
    const fail = reportFailure(remove ? "子チャットに移せませんでした" : "子チャットで開けませんでした");
    const run = async () => {
      const child = await childChatsApi("POST /api/chats/:chatId/children", { params: { chatId }, body: { ...seed, quote: null, inherit, event_id: null } });
      openCreatedChild(child);
      if (remove) await c.run({ op: "remove", ids }, fail);
    };
    void run().catch(fail);
  };
}
