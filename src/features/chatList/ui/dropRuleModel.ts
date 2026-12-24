import type { Chat } from "@shared/chat/types";
import type { TaskDropTarget } from "./chatTasks";
import type { DraggedDraft } from "./drag";
import {
  acceptsDraftDrop,
  DRAFT_NOT_HERE_REASON,
  notHereReason,
  planArchiveDrop,
  planGroupDrop,
  planProjectMove,
  planRestoreDrop,
  planTaskDrop,
  type ArchivePlan,
  type DropVerdict,
  type GroupDropHandles,
  type GroupDropPlan,
  type TaskDropPlan,
} from "./dropPlan";
import { PASS, targetVerdict, type Dragged, type ReceiverLookup, type TargetRule, type TargetVerdict } from "./dropTargetModel";

// 2 つ以上の画面（サイドバー・ボード）の落とし先の判断（純粋。中は dropPlan.ts の判断）。画面ごとの判断の表（sidebarDrops.ts・boardDrops.ts）に並べる

/** チャットだけを受ける判断（下書きは外へ渡す） */
const chatsOnly =
  <C, P>(plan: (chats: readonly Chat[], context: C, lookup: ReceiverLookup) => DropVerdict<P>) =>
  ({ context }: { context: C }, dragged: Dragged, lookup: ReceiverLookup): TargetVerdict<P> =>
    dragged.kind === "chats" ? targetVerdict(plan(dragged.chats, context, lookup)) : PASS;

/** プロジェクトの落とし先（サイドバーのプロジェクトのページ・スライドの丸）の値 */
export interface ProjectTargetContext {
  projectId: number;
}

/** ほかのプロジェクトのチャットを、そのプロジェクトへ移す（planProjectMove） */
export const projectMoveRule: TargetRule<ProjectTargetContext, Chat[]> = {
  plan: chatsOnly((chats, { projectId }, lookup) => planProjectMove(chats, projectId, lookup)),
  otherWindow: false,
};

/** 「アーカイブ済み」の落とし先の値（groupId はまとまりの中の「アーカイブ済み」のグループ。null = グループなし / undefined = グループを変えない） */
export interface ArchiveTargetContext {
  projectId: number;
  groupId?: number | null;
}

/** アーカイブする（planArchiveDrop） */
export const archiveRule: TargetRule<ArchiveTargetContext, ArchivePlan<Chat>> = {
  plan: chatsOnly((chats, context, lookup) => planArchiveDrop(chats, context, lookup)),
  otherWindow: false,
};

/** アーカイブ済みを戻す（planRestoreDrop） */
export const restoreRule: TargetRule<ProjectTargetContext, Chat[]> = {
  plan: chatsOnly((chats, { projectId }) => planRestoreDrop(chats, projectId)),
  otherWindow: false,
};

/** タスクのまとまり（サイドバーのタスク別の見出し・ボードのタスクのレーン）へ、つなぐ・外す（planTaskDrop） */
export const taskRule: TargetRule<TaskDropTarget, TaskDropPlan<Chat>> = {
  plan: chatsOnly((chats, target, lookup) => planTaskDrop(chats, target, lookup)),
  otherWindow: false,
};

/** グループ（とグループなし。groupId は null）の落とし先の値（handles はこの落とし先が受けるもの、draft は下書きを受けるか） */
export interface GroupTargetContext {
  projectId: number;
  groupId: number | null;
  handles: GroupDropHandles;
  draft: boolean;
}

/** グループへ落としたときの計画（チャットは planGroupDrop の計画、下書きはその下書き。ほかのウィンドウから運んだ下書きは落としたときに読む） */
export type GroupTargetPlan = { kind: "chats"; plan: GroupDropPlan<Chat> } | { kind: "draft"; draft: DraggedDraft | undefined };

/** グループへ落とせなかったときの、お知らせの見出し */
export const GROUP_REFUSED = "グループへ移せません";

/**
 * グループへ移す（planGroupDrop。下書きは、受けるなら同じプロジェクトのものだけ）。落とせない・ほかのプロジェクトのチャットを含むときだけ外へ渡さず、
 * ほかは外側の落とし先にも渡す（印だけ。ボードのタスクのレーンの中の列は、列とレーンの両方に印を付ける）。
 * ほかのウィンドウから運んだものも受ける（dragover では読めないので落とせることにし、落としたときに読んで決める。受けないものを外側へ渡しても、
 * 外側はほかのウィンドウからは受けないので、渡さずに理由を出す）
 */
export const groupRule: TargetRule<GroupTargetContext, GroupTargetPlan> = {
  plan: ({ context }, dragged, lookup) => {
    if (dragged.kind === "draft") {
      if (!context.draft) return PASS;
      if (!acceptsDraftDrop(dragged.draft?.projectId, context.projectId)) return dragged.local ? PASS : { kind: "blocked", reason: DRAFT_NOT_HERE_REASON };
      return { kind: "ok", plan: { kind: "draft", draft: dragged.draft }, note: null, passOn: true };
    }
    const v = planGroupDrop(dragged.chats, context, lookup);
    if (v.kind === "pass" && !dragged.local) return { kind: "blocked", reason: notHereReason(dragged.chats, context.projectId) };
    if (v.kind !== "ok") return targetVerdict(v);
    return { kind: "ok", plan: { kind: "chats", plan: v.plan }, note: v.note, passOn: v.plan.foreign.length === 0 };
  },
  otherWindow: { refused: GROUP_REFUSED },
};
