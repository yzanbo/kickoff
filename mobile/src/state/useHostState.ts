// 1 つの本体の一覧の様子（プロジェクトとそのグループ・チャット・回答待ち・PR の知らせ）。つながるたびに読み直し、知らせで直す
import { loadProjectGroups } from "../lib/hostApi";
import { applyHostEvent, emptyHostState } from "../lib/hostState";
import { useHostSession } from "./hosts";
import { useHostQuery } from "./useHostQuery";

export function useHostState(hostId: string) {
  const { session, state: connection } = useHostSession(hostId);
  const { data: state, error } = useHostQuery(
    session,
    "state",
    async (client) => {
      const [projects, groupLayout, chats, approvals, prNotices] = await Promise.all([
        client.api("GET /api/projects"),
        loadProjectGroups(client),
        client.api("GET /api/chats"),
        client.api("GET /api/approvals"),
        client.api("GET /api/worktree-prs"),
      ]);
      return { projects, groupLayout, chats, approvals, prNotices };
    },
    { initial: emptyHostState, onEvent: applyHostEvent },
  );
  return { session, connection, state, error: error?.message ?? null };
}
