// 片付けの欄の、GitHub 側を聞き直すきっかけ（useRemoteChecks が使う。React を使わない）
import type { ClosingPlan } from "@shared/tasks/closing";
import { onServerEvent, onServerOpen } from "@/foundation/ui/api/events";
import { changesRemote } from "./remoteChecksModel";

/** 裏で GitHub 側を消し終えたとき・つなぎ直したとき（切れていた間に消し終えていても、その知らせは届いていない）に recheck を呼ぶ。やめるときは返り値を呼ぶ */
export function onRemoteMayChange(projectId: number, plan: ClosingPlan | undefined, recheck: () => void): () => void {
  const offCleanup = onServerEvent("worktree_cleanup", (e) => {
    if (changesRemote(projectId, plan, e)) recheck();
  });
  const offOpen = onServerOpen(recheck);
  return () => {
    offCleanup();
    offOpen();
  };
}
