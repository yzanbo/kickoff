// チャットのプロジェクトの信頼と、作業場所で見つけた AI の設定（入力欄の上の信頼の確かめ）。開いたとき・つながるたび・作業が終わるたび・作業場所が変わるたびに読み直し、
// 信頼と作業の MCP の様子が変わったら本体の知らせ（project_trust・chat_mcps）で入れ替える（決まりは lib/chatTrust.ts）。信頼の API がない古い本体では null のまま（信頼の確かめを出さない）
import type { ChatTrust } from "@shared/projectTrust/contract";
import type { ProjectTrust } from "@shared/projectTrust/types";
import { applyTrustEvent, trustDeps } from "../lib/chatTrust";
import type { HostSession } from "../state/hostSession";
import { useHostQuery } from "../state/useHostQuery";

export function useChatTrust(session: HostSession | null, chatId: number, running: boolean, folder: string | null | undefined): { value: ChatTrust | null; setTrust: (trust: ProjectTrust) => void } {
  const { data: value, setData } = useHostQuery<ChatTrust | null>(session, chatId, (client) => client.api("GET /api/chats/:chatId/trust", { params: { chatId } }), {
    initial: null,
    deps: trustDeps(running, folder),
    onEvent: (v, e) => applyTrustEvent(v, chatId, e),
  });
  return { value, setTrust: (trust) => setData((v) => (v ? { ...v, trust } : v)) };
}
