import { useCallback, useMemo } from "react";
import type { Chat } from "@shared/chat/types";
import { useOutdatedWorktrees, useWorktreesOf } from "@/foundation/ui/workplace/worktreesStore";
import { bucketChats, type BucketContext, type BucketHead, type BucketOptions, type ChatBucket, type DraftTarget } from "./buckets";
import { bucketHueOf, bucketHuesOf, isHuedGrouping } from "./bucketHues";
import type { ChatGrouping } from "./chatGrouping";
import { useChatStates } from "@/features/chat/ui";
import { useGroupsOf } from "@/features/groups/ui";
import { useTasksOf } from "./chatTasks";

const NO_IDS: readonly number[] = Object.freeze([]);

/** タスクの一覧を読むプロジェクト（タスクで分けるなら groupIds、タスクの状態で分けるなら、つなぐタスクのある下書きのある draftIds だけ） */
export const taskListIds = (levels: readonly string[], groupIds: readonly number[], draftIds: readonly number[]): readonly number[] =>
  levels.includes("task") ? groupIds : levels.includes("taskState") ? draftIds : NO_IDS;

/**
 * 分け方に要るものだけを読む: グループで分けるならグループ（groupIds のプロジェクト）、作業場所で分けるならワークツリーの一覧
 * （worktreeIds のプロジェクト。省けば groupIds）、タスクで分けるならタスクの一覧（groupIds のプロジェクト。チャットのないタスクも出すため）。
 * タスクの状態で分けるときの状態はチャットに添えてあるので、一覧は下書きのつなぐタスクの状態を知るためだけに読む（draftIds = そういう下書きのあるプロジェクト）。
 * どれもプロジェクトごとに 1 回。渡したプロジェクトの一覧が変わったときだけ新しい形を返す（ほかのプロジェクトの一覧も、読んであれば引ける）
 */
export function useBucketContext(by: BucketOptions["by"], groupIds: readonly number[], worktreeIds: readonly number[] = groupIds, draftIds: readonly number[] = NO_IDS): Omit<BucketContext, "projects"> {
  const levels: readonly string[] = typeof by === "string" ? [by] : by;
  const { pending } = useChatStates();
  const groupsOf = useGroupsOf(levels.includes("group") ? groupIds : NO_IDS);
  const worktreesOf = useWorktreesOf(levels.includes("worktree") ? worktreeIds : NO_IDS);
  const worktreesOutdated = useOutdatedWorktrees(levels.includes("worktree") ? worktreeIds : NO_IDS);
  const tasksOf = useTasksOf(taskListIds(levels, groupIds, draftIds));
  return useMemo(() => ({ pending, groupsOf, worktreesOf, worktreesOutdated, tasksOf }), [pending, groupsOf, worktreesOf, worktreesOutdated, tasksOf]);
}

/**
 * bucketChats を画面の店で引く（回答待ちの依頼・グループ・ワークツリーは店から。グループ・作業場所で分けるときだけ、その一覧を読む）。
 * idle の間は一覧を読みに行かない（閉じているサイドバーのプロジェクト。読んであるものはそのまま使う）。
 * 渡したもの（チャット・下書き・並び・分け方）が変わったときだけ分け直す（ボードのように、描くたびに下書きを作って渡すところでは描くたびに分け直す。
 * 下書きは開いているパネルの操作を持つので、前の結果を使い回さない）
 */
export function useChatBuckets<D extends DraftTarget = DraftTarget>(
  chats: readonly Chat[],
  options: Omit<BucketOptions<D>, keyof BucketContext> & Pick<BucketContext, "projects"> & { idle?: boolean },
): ChatBucket<D>[] {
  const { by, project, projects, columns, pinned, archived, drafts, keepEmpty, sort, idle = false } = options;
  // 読むのは、チャット・下書きのあるプロジェクトの分（グループは、チャットがなくても出すグループのために並びのプロジェクトの分も）
  const used = project !== undefined ? [project] : [...new Set([...chats.map((c) => c.project_id), ...(drafts ?? []).map((d) => d.projectId)])];
  const groupIds = project !== undefined ? used : [...new Set([...used, ...(projects ?? []).map((p) => p.id)])];
  const draftIds = [...new Set((drafts ?? []).filter((d) => d.task !== undefined).map((d) => d.projectId))];
  const ctx = useBucketContext(by, idle ? NO_IDS : groupIds, idle ? NO_IDS : used, idle ? NO_IDS : draftIds);
  // by は分け方の並びが変わったときだけ分け直す（配列を毎回作って渡しても、分け直さない）
  const levels = JSON.stringify(by);
  const stableBy = useMemo(() => JSON.parse(levels) as typeof by, [levels]);
  return useMemo(
    () => bucketChats(chats, { ...ctx, projects, by: stableBy, project, columns, pinned, archived, drafts, keepEmpty, sort }),
    [chats, ctx, projects, stableBy, project, columns, pinned, archived, drafts, keepEmpty, sort],
  );
}

/**
 * まとまりの色を引く関数（サイドバーのまとまりの見出し・パネルのタブのまとまりで同じ色。bucketHues.ts）。まとめない・タスク別・タスクの状態別・色を付けない（on が false）なら
 * いつも null。グループ・ワークツリーの一覧は、渡したプロジェクトの分を読む
 */
export function useBucketHueOf(grouping: ChatGrouping, projectIds: readonly number[], on: boolean): (head: Pick<BucketHead, "key" | "kind" | "group" | "hue">) => number | null {
  const by = on && isHuedGrouping(grouping) ? grouping : null;
  const ctx = useBucketContext(by ?? [], by ? projectIds : NO_IDS);
  // projectIds は中身が変わったときだけ決め直す
  const ids = JSON.stringify(projectIds);
  const hues = useMemo(() => (by ? bucketHuesOf(by, JSON.parse(ids) as number[], ctx) : null), [by, ids, ctx]);
  return useCallback((head: Pick<BucketHead, "key" | "kind" | "group" | "hue">) => (hues ? bucketHueOf(head, hues) : null), [hues]);
}
