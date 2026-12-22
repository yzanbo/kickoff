// 片付けられていない AI の会話のまとめ（設定の「ゴミ箱と整理」に出す）。CLI が新しくなって答えが変わったときなど、片付けが止まったことに気づけるようにする
import type { SessionCleanupTroubles } from "@shared/trash/types";
import { sessionDetails } from "@/features/trash/core";
import type { SessionDisposer } from "@/features/ai/core";
import type { ChatStoreDeps } from "@/features/chat/core/stores";

/** 消す時刻を過ぎてから・もう片方の DB が読めなくなってから、知らせるまでの時間（CLI の更新中・使用中など、次の片付けで済むものは知らせない） */
const TROUBLE_AFTER_MS = 86_400_000;

/**
 * 片付けられていない会話を AI と理由ごとに数える。ほかの会話が参照しているもの（referenced）は正しい待ちなので数えない。
 * もう片方の DB が読めないものは sibling_since に、ゴミ箱に出さない一時の会話などは background に入れる。まだ試していない行（Kickoff を何日か終えていたあとなど）も数えない
 */
export function sessionCleanupTroubles(store: Pick<ChatStoreDeps, "trash" | "cleanupHealth">, disposer: Pick<SessionDisposer, "stuck">, now: number): SessionCleanupTroubles {
  const stuck = new Map<string, SessionCleanupTroubles["stuck"][number]>();
  for (const row of store.trash.ofKind("session")) {
    const details = sessionDetails(row);
    const reason = details?.kept_reason;
    if (!details?.in_place || !details.provider || !reason || reason === "referenced" || reason === "sibling_unreadable") continue;
    if (now - Date.parse(row.expires_at) < TROUBLE_AFTER_MS) continue;
    const key = `${details.provider} ${reason}`;
    const found = stuck.get(key);
    if (found) found.count++;
    else stuck.set(key, { provider: details.provider, reason, count: 1 });
  }
  const sibling = store.cleanupHealth.get("sibling");
  const background = disposer.stuck(new Date(now - TROUBLE_AFTER_MS).toISOString());
  return { stuck: [...stuck.values()], background, sibling_since: sibling && now - Date.parse(sibling.since) >= TROUBLE_AFTER_MS ? sibling.since : null };
}
