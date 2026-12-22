// CLI の会話の一覧（ACP の session/list）から題名を読む（ゴミ箱の行の名前に使う。会話は開かない）
import os from "node:os";
import { withTimeout, type Timers } from "@shared/foundation/time";
import { SESSION_COMMAND_TIMEOUT_MS } from "@/features/ai/core/providers/sessionRemoval";
import { openOutside, type AcpOutsideDeps } from "./agent";
import type { SessionListResponse } from "./protocol";

/** 一覧を読むページの上限（続きの印が止まらないときに回り続けないため） */
const MAX_LIST_PAGES = 50;

/** 会話の ID → 題名（題名のない会話は入れない。CLI の一覧に出ない会話もある）。時間切れは起動から数え、読み終えても時間切れでも CLI を止める */
export async function acpSessionTitles(deps: AcpOutsideDeps, timers?: Pick<Timers, "timer">): Promise<Map<string, string>> {
  const stop = new AbortController();
  try {
    return await withTimeout(readTitles(deps, stop.signal), SESSION_COMMAND_TIMEOUT_MS, `${deps.spec.label} が会話の一覧を時間内に返しませんでした`, timers);
  } finally {
    stop.abort();
  }
}

async function readTitles(deps: AcpOutsideDeps, stop: AbortSignal): Promise<Map<string, string>> {
  const { rpc } = await openOutside(deps, os.homedir(), { stop });
  const titles = new Map<string, string>();
  let cursor: string | null = null;
  for (let page = 0; page < MAX_LIST_PAGES; page++) {
    const res: SessionListResponse = await rpc.request<SessionListResponse>("session/list", cursor ? { cursor } : {});
    for (const s of res.sessions) if (s.title) titles.set(s.sessionId, s.title);
    cursor = res.nextCursor ?? null;
    if (!cursor) break;
  }
  return titles;
}
