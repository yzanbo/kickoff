// ゴミ箱の種類 session（使われなくなった AI の会話）を戻す・本当に消す。
// Claude の行は、会話記録のファイルをもうゴミ箱へ移してある（消すのは trash）。ほかの AI の行（in_place）は、会話を AI の置き場に置いたまま待ち、ここで正式な方法で消す
import type { ProviderId } from "@shared/settings/types";
import type { ChatStoreDeps } from "@/features/chat/core/stores";
import { sessionDetails, type PurgeOutcome, type StoredTrashItem, type TrashKindDef } from "@/features/trash/core/index";
import type { SessionRemover, SessionToRemove } from "./sessionRemover";

/** 行が指す会話（会話の ID を持たない前からの行・ほかの種類の行は null） */
export function sessionOfRow(item: StoredTrashItem): (SessionToRemove & { inPlace: boolean }) | null {
  const details = sessionDetails(item);
  if (!details?.session_id || !details.provider) return null;
  return { id: details.session_id, provider: details.provider, projectId: item.project_id, cwds: details.cwd ? [details.cwd] : [], inPlace: details.in_place === true };
}

/** 毎時の片付けの候補に足す（行をやめるとき・チャットの行を消すとき） */
export function rememberSession(store: Pick<ChatStoreDeps, "agentSessions">, session: SessionToRemove, projectId = session.projectId): void {
  const cwd = session.cwds[0];
  if (cwd) store.agentSessions.remember({ session_id: session.id, provider: session.provider, project_id: projectId, cwd });
}

/** ゴミ箱の種類 session の扱い（createChat が trash の registerKind に渡す） */
export function sessionTrashKind(deps: { store: Pick<ChatStoreDeps, "restoredSessions" | "agentSessions">; remover: SessionRemover; now(): number }): TrashKindDef {
  const { store, remover } = deps;
  /** 上限を付ける AI（命令を流すのは in_place の行だけ） */
  const limitedBy = (item: StoredTrashItem): ProviderId | null => {
    const session = sessionOfRow(item);
    return session?.inPlace ? session.provider : null;
  };
  const triedAt = (item: StoredTrashItem) => sessionDetails(item)?.tried_at ?? "";
  return {
    kind: "session",
    restore: (item) => {
      const session = sessionOfRow(item);
      // どのチャットも使っていなくても、また片付けない
      if (session) store.restoredSessions.add(session.id, session.provider, new Date(deps.now()).toISOString());
    },
    purge: async (item): Promise<PurgeOutcome> => {
      const session = sessionOfRow(item);
      if (!session?.inPlace) {
        if (session) remover.settle(session.id, session.projectId);
        return { kind: "purged" };
      }
      const result = await remover.remove(session);
      if (result.kind === "gone") return { kind: "purged" };
      if (result.kind === "kept") return result;
      // 自分のチャットが使っていたら覚えに戻す（使われなくなったら、また片付ける）。ほかの Kickoff が使っているなら、そちらに任せる
      if (result.kind === "in_use") rememberSession(store, session);
      return { kind: "released" };
    },
    // 前に試した時刻の古いものから（毎回同じ手前の数件でつまずいて、後ろに届かないことがないように）
    purgeEach: (items, purge, ctx) =>
      remover.each(
        [...items].sort((a, b) => triedAt(a).localeCompare(triedAt(b)) || a.trashed_at.localeCompare(b.trashed_at)),
        { id: (item) => sessionOfRow(item)?.id ?? null, provider: limitedBy },
        async (item) => {
          const outcome = await purge(item);
          // ディスクの理由は、外付けに置くワークツリーだけのもの
          return outcome && { gone: outcome.kind === "purged", reason: outcome.kind === "kept" && outcome.reason !== "disk_missing" ? outcome.reason : null };
        },
        ctx,
      ),
  };
}
