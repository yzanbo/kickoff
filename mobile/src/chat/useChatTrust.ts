// チャットのプロジェクトの信頼と、作業場所で見つけた AI の設定（入力欄の上の信頼の確かめ）。開いたとき・つながるたび・作業が終わるたび・作業場所が変わるたびに読み直し
// （AI が設定を書き足すことがある。予約した作業場所へ移ると、移った先の確かめが要る）、信頼と作業の MCP の様子が変わったら本体の知らせ（project_trust・chat_mcps）で入れ替える。信頼の API がない古い本体では null のまま（信頼の確かめを出さない）
import { useEffect, useState } from "react";
import type { ChatTrust } from "@shared/projectTrust/contract";
import type { ProjectTrust } from "@shared/projectTrust/types";
import type { HostSession } from "../state/hostSession";

export function useChatTrust(session: HostSession | null, chatId: number, running: boolean, folder: string | null | undefined): { value: ChatTrust | null; setTrust: (trust: ProjectTrust) => void } {
  const [value, setValue] = useState<ChatTrust | null>(null);
  useEffect(() => {
    if (!session) return;
    const load = () =>
      void session.client
        .api("GET /api/chats/:chatId/trust", { params: { chatId } })
        .then(setValue)
        .catch(() => {});
    if (session.state.kind === "open") load();
    const offOpen = session.onOpen(load);
    const offEvent = session.onEvent((e) => {
      if (e.type === "project_trust") setValue((v) => (v && v.trust.project_id === e.trust.project_id ? { ...v, trust: e.trust } : v));
      // 作業の MCP の様子（止めて始めたもの = 信頼の確かめの「止めて始めました」）
      if (e.type === "chat_mcps" && e.chat_id === chatId) setValue((v) => (v ? { ...v, stopped: e.stopped, servers: e.servers } : v));
    });
    return () => {
      offOpen();
      offEvent();
    };
  }, [session, chatId, running, folder]);
  return { value, setTrust: (trust) => setValue((v) => (v ? { ...v, trust } : v)) };
}
