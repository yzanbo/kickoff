// Claude Code の MCP サーバーの様子（mcpServerStatus）を読み、変わったら知らせる（ProviderCallbacks.mcpStatus）。
// Claude Code は様子が変わったことを知らせないので、作業の初め（init）・途中で起動したとき・つなぎ直したときに読み、つないでいる最中のものがあれば少し待って読み直す
import { systemClock, type Clock, type TimerHandle } from "@/foundation/core/clock";
import type { McpServerStatus, McpState } from "@shared/ai/mcpStatus";
import type { Query } from "./wire";

/** つないでいる最中のものがあるときに読み直す間（ms） */
export const MCP_STATUS_POLL_MS = 1500;
/** 読み直す回数の上限（Claude Code が MCP の接続を待つ既定の 30 秒を越えるまで） */
const MCP_STATUS_POLLS_MAX = 40;

/** Claude Code の状態 → Kickoff の状態（disabled = 設定で止めたものは並べない。止めたものは Kickoff が足す） */
const STATES: Partial<Record<string, McpState>> = { connected: "connected", failed: "failed", "needs-auth": "needs_auth", pending: "pending" };

export function createMcpStatusWatcher(
  q: Pick<Query, "mcpServerStatus" | "reconnectMcpServer">,
  onStatus: (servers: McpServerStatus[]) => void,
  /** Kickoff の道具の名前（並べない） */
  kickoffNames: ReadonlySet<string>,
  { clock = systemClock, pollMs = MCP_STATUS_POLL_MS }: { clock?: Pick<Clock, "setTimeout" | "clearTimeout">; pollMs?: number } = {},
) {
  let last: McpServerStatus[] = [];
  let sent = "";
  let timer: TimerHandle | null = null;
  let polls = 0;
  // 読みが重なったら、最後に始めた読みの答えだけを使う（先に始めた読みの古い様子で戻さない）
  let reads = 0;
  let stopped = false;
  const publish = (servers: McpServerStatus[]) => {
    last = servers;
    const text = JSON.stringify(servers);
    if (text === sent) return;
    sent = text;
    onStatus(servers);
  };
  const read = async () => {
    const mine = ++reads;
    const raw = await q.mcpServerStatus().catch(() => null);
    if (stopped || raw === null || mine !== reads) return;
    publish(
      raw.flatMap((s) => {
        const state = STATES[s.status];
        // どこの設定か: 出どころ（plugin などを含む）を、なければ設定の範囲を使う
        return state && !kickoffNames.has(s.name) ? [{ name: s.name, scope: s.source ?? s.scope ?? null, state, error: s.error ?? null }] : [];
      }),
    );
    if (last.some((s) => s.state === "pending") && polls < MCP_STATUS_POLLS_MAX) {
      polls++;
      later();
    }
  };
  const later = () => {
    if (timer !== null || stopped) return;
    timer = clock.setTimeout(() => {
      timer = null;
      void read();
    }, pollMs);
  };
  /** 読む（作業の初め・途中で起動したあと。読み直しの回数を数え直す） */
  const refresh = () => {
    polls = 0;
    void read();
  };
  return {
    refresh,
    /** つなぎ直す（すぐ「つないでいる最中」にし、終わったら読み直す。失敗の理由は読み直した様子に出る） */
    reconnect(name: string) {
      if (stopped || !last.some((s) => s.name === name)) return;
      publish(last.map((s) => (s.name === name ? { ...s, state: "pending" as const, error: null } : s)));
      void q
        .reconnectMcpServer(name)
        .catch(() => {})
        .finally(refresh);
    },
    stop() {
      stopped = true;
      clock.clearTimeout(timer);
      timer = null;
    },
  };
}
