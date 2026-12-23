// 1 つの本体の一覧の様子（プロジェクトとそのグループ・チャット・回答待ち・PR の知らせ）。つながるたびに読み直し、知らせで直す
import { useEffect, useState } from "react";
import { loadProjectGroups } from "../lib/hostApi";
import { applyHostEvent, emptyHostState, type HostState } from "../lib/hostState";
import { useHostSession } from "./hosts";

export function useHostState(hostId: string) {
  const { session, state: connection } = useHostSession(hostId);
  const [state, setState] = useState<HostState>(emptyHostState);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    const load = async () => {
      try {
        const [projects, groupLayout, chats, approvals, prNotices] = await Promise.all([
          session.client.api("GET /api/projects"),
          loadProjectGroups(session.client),
          session.client.api("GET /api/chats"),
          session.client.api("GET /api/approvals"),
          session.client.api("GET /api/worktree-prs"),
        ]);
        setState({ projects, groupLayout, chats, approvals, prNotices });
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    };
    if (session.state.kind === "open") void load();
    const offOpen = session.onOpen(() => void load());
    const offEvent = session.onEvent((e) => setState((s) => applyHostEvent(s, e)));
    return () => {
      offOpen();
      offEvent();
    };
  }, [session]);

  return { session, connection, state, error };
}
