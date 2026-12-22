// チャットを消すとき、そのチャットが使った AI の会話を集める。
// 消すチャットの記録に出てくる会話（動かし始めの init・作業の終わり・いまの会話。途中の消去・巻き戻しで増えたものも）と、離れた AI の会話。
// 残ったチャットが使っているか（分岐したチャットは元の記録を写して持つ）は、消す所（sessionRemover.ts）が確かめる
import type { Chat } from "@shared/chat/types";
import type { ProviderId } from "@shared/settings/types";
import type { ChatStoreDeps } from "@/features/chat/core/stores";
import type { SessionToRemove } from "./sessionRemover";

/** チャットが覚えている離れた AI のセッション（providerSwitch の ProviderHandoffPort.sessionsOf） */
export type RememberedSessions = (chatId: number) => { session_id: string; provider: ProviderId }[];

/** チャットが使った会話と、それぞれを動かした作業フォルダの候補。チャットの行がある間に集める */
export function collectChatSessions(store: Pick<ChatStoreDeps, "events" | "projects">, chats: Chat[], remembered: RememberedSessions = () => []): SessionToRemove[] {
  const sessions = new Map<string, SessionToRemove>();
  for (const chat of chats) {
    // プロジェクトごと本当に消すときは、プロジェクトもゴミ箱の中にある
    const project = store.projects.get(chat.project_id) ?? store.projects.trashed().find((p) => p.id === chat.project_id);
    const cwds = [chat.worktree_path, project?.repo_path].filter((cwd): cwd is string => Boolean(cwd));
    const add = (id: string, provider: ProviderId) => {
      const known = sessions.get(id);
      sessions.set(id, { id, provider: known?.provider ?? provider, projectId: chat.project_id, cwds: [...new Set([...(known?.cwds ?? []), ...cwds])] });
    };
    const events = store.events.sessionRecords(chat.id);
    const firstSwitch = events.find((e) => e.type === "provider_switched");
    let provider = firstSwitch?.type === "provider_switched" ? firstSwitch.data.from : chat.provider;
    for (const event of events) {
      if (event.type === "provider_switched") provider = event.data.to;
      else if ((event.type === "init" || event.type === "result" || event.type === "workplace_moved") && event.data.session_id) add(event.data.session_id, provider);
    }
    if (chat.session_id) add(chat.session_id, chat.provider);
    for (const session of remembered(chat.id)) add(session.session_id, session.provider);
  }
  return [...sessions.values()];
}
