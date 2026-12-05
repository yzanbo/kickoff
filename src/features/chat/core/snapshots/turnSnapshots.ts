// 1 回の作業の始めと終わりに作業場所を控える（どの AI でも、実行の共通の所で）。待たずに頼むので、送ってから AI が動き出すまでを遅らせない
import type { TurnContributor } from "@/features/chat/core/run/turn/contributor";
import type { FileSnapshots } from "./fileSnapshots";

/** 1 回の作業の値の入れ物に置く「始めの控えを頼んだ」の印 */
const BEGUN_KEY = "chat:fileSnapshotBegun";

/** 作業の控えの contributor（圧縮だけの作業はファイルを変えないので控えない）。latestId はチャットの最後の記録の ID */
export function snapshotTurnParts(snapshots: FileSnapshots, latestId: (chatId: number) => number | null): TurnContributor {
  return {
    name: "fileSnapshots",
    order: 5,
    contribute(ctx) {
      if (ctx.request.compact) return null;
      ctx.perTurn(BEGUN_KEY, () => {
        snapshots.begin({ chatId: ctx.chat.id, workdir: ctx.cwd, promptId: ctx.request.promptId ?? null, position: latestId(ctx.chat.id) ?? 0 });
        return true;
      });
      return null;
    },
    async afterTurn(end) {
      if (!end.cwd || !end.perTurn(BEGUN_KEY, () => false)) return;
      snapshots.end({ chatId: end.chatId, workdir: end.cwd, position: latestId(end.chatId) ?? 0 });
    },
  };
}
