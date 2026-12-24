import { useLayoutEffect, useSyncExternalStore } from "react";
import type { Chat, FeedItem } from "@shared/chat/types";
import { readSetting, subscribeFamily, type SettingFamily } from "@/foundation/ui/storage";
import { bucketChats, draftTaskPhase, useBucketContext, type ChatBucket } from "@/features/chatList/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { groupsSettings, type SavedUngroupedSpot } from "@/features/groups/ui";
import { useProjectGroups } from "@/features/projects/ui";
import { buildBoardModel, type BoardModel } from "./boardModel";
import { boardModels } from "./boardStores";
import type { BoardKind, BoardLayout } from "./layout";

const NO_IDS: readonly number[] = Object.freeze([]);

const subscribeUngroupedAt = (listener: () => void) => subscribeFamily(groupsSettings.ungroupedAt as SettingFamily<unknown>, listener);

/** 覚えた「No Chat Group」の位置を引く関数。projectIds のどれかの位置が変わったときだけ描き直す */
function useSavedUngroupedAt(projectIds: readonly number[]): (projectId: number) => SavedUngroupedSpot {
  const snapshot = useSyncExternalStore(subscribeUngroupedAt, () => JSON.stringify(projectIds.map((id) => [id, readSetting(groupsSettings.ungroupedAt(id))])));
  // 描画で読む値を購読した snapshot から作る（useFolds と同じ。保存先を直に読むだけでは、React Compiler が使い回すため）
  const values = new Map<number, SavedUngroupedSpot>(JSON.parse(snapshot));
  return (projectId) => values.get(projectId) ?? null;
}

interface Options {
  /** ボードの開閉を覚える場所（board:<欄のキー>。モデルを置くキーにも使う） */
  place: string;
  kind: BoardKind;
  layout: BoardLayout;
  /** プロジェクトのボードのプロジェクト（全プロジェクトのボードは undefined） */
  projectId: number | undefined;
  /** 絞り込んだチャットを layout.bucketBy で分けたまとまり */
  buckets: readonly ChatBucket<PlacedDraft>[];
  drafts: readonly PlacedDraft[];
  /** フィードの返答と絞り込んだチャット（フィードのときだけ） */
  feed: { items: readonly FeedItem[]; chats: readonly Chat[] } | null;
  /** ボードの並び順（列・まとまりの中の順） */
  sort: (a: Chat, b: Chat) => number;
}

/**
 * 描いているボードのモデル（boardModel.ts）を画面の店から作り、範囲の選択のために置く（boardStores の boardModels）。
 * グループの列なら、そのプロジェクト（全プロジェクトのボードはプロジェクトのレーン）のグループ（まとまり分けの店）と覚えた No Chat Group の位置を読む。
 * タスクの状態の列なら、タスクにつなぐ下書きのあるプロジェクトのタスクの一覧を読む（チャットはつないだタスクの状態を持つが、下書きは番号と名前しか知らない）
 */
export function useShownBoard({ place, kind, layout, projectId, buckets, drafts, feed, sort }: Options): BoardModel<PlacedDraft> {
  const groupProjects = !layout.byGroup ? NO_IDS : projectId !== undefined ? [projectId] : buckets.flatMap((b) => (b.projectId === undefined ? [] : [b.projectId]));
  const taskProjects = !layout.taskColumns ? NO_IDS : [...new Set(drafts.flatMap((d) => (d.task ? [d.projectId] : [])))];
  const ctx = useBucketContext(layout.byGroup ? (layout.byState ? ["group", "status"] : "group") : layout.taskColumns ? "task" : [], layout.byGroup ? groupProjects : taskProjects);
  const savedUngroupedAt = useSavedUngroupedAt(groupProjects);
  const { layout: projectGroups } = useProjectGroups();
  const model = buildBoardModel({
    kind,
    layout,
    projectId,
    buckets,
    drafts,
    draftPhase: (draft) => draftTaskPhase(draft, ctx),
    feed,
    groupBuckets: (chats, options) => bucketChats(chats, { ...ctx, ...options, sort }),
    groupIds: (id) => ctx.groupsOf?.(id).map((g) => g.id) ?? NO_IDS,
    savedUngroupedAt,
    projectGroups,
  });
  useLayoutEffect(() => boardModels.set(place, model), [place, model]);
  return model;
}
