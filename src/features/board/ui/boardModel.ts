// ボードのモデル（純粋）: 見え方（layout.ts の boardLayout）と分けたまとまりから、描く形の木（プロジェクトのグループ → レーン → 中身（グループの列・分けない並び・
// 状態の列・リスト）→ 列 → カード）を作る。部品はこの木を描くだけにし、範囲の並び（boardRangeModel.ts）も同じ木から作る
// （並びだけを部品と別に作ると、部品を直したときにずれるため）。
// 開閉の覚えのキー: プロジェクトのグループの見出しは projectGroup:<ID>（No Project Group は none）、レーンはレーンのまとまりのキー（覚えていなければ opensByDefault）、アーカイブ済み（初めは閉じる）は
// `${レーン}/archived`・flat/archived・archived（レーンに分けないリスト）・feed/archived・`${状態の列}/archived`・`${グループの列}/archived` の 6 通り。
// まとまりのキーの形（chatList の buckets.ts）は決め打ちしない
import type { TaskPhase } from "@shared/chat/chatTask";
import type { Chat, FeedItem } from "@shared/chat/types";
import { groupOf, groupSlots, type GroupSlot, type ProjectGroupLayout } from "@shared/projects/groups";
import { isUserProject } from "@shared/projects/kinds";
import { foldRule, type RememberedFold } from "@/foundation/ui/hooks/foldRule";
import { splitArchived } from "@/foundation/ui/lib/splitArchived";
import type { NewChatPlace } from "@/features/chat/ui";
import { newChatPlaceOf, opensByDefault, type ArchivedItems, type BucketBy, type ChatBucket, type DraftTarget } from "@/features/chatList/ui";
import { orderGroupBuckets, ungroupedPosition, type SavedUngroupedSpot } from "@/features/groups/ui";
import type { BoardKind, BoardLayout } from "./layout";

/** フィードの 1 枚（チャットと、その最新の返答） */
export interface FeedRow {
  chat: Chat;
  item: FeedItem;
}

/** 状態の列 1 本（ボードの列・リストのまとまり）。drafts は列の頭の下書き（タスクの状態の列だけ）、archived はリストでは null（いちばん下にまとめる） */
export interface StateColumnModel<D extends DraftTarget> {
  bucket: ChatBucket<D>;
  drafts: readonly D[];
  active: readonly Chat[];
  archived: ArchivedItems<Chat> | null;
}

/** グループの列 1 本。parts はグループ×状態の小分け（アーカイブしていないもののある状態だけ）で、分けないときは null */
export interface GroupColumnModel<D extends DraftTarget> {
  bucket: ChatBucket<D>;
  active: readonly Chat[];
  parts: readonly { bucket: ChatBucket<D>; chats: readonly Chat[] }[] | null;
  archived: ArchivedItems<Chat>;
}

/** リストのいちばん下のアーカイブ済み（中は状態の列ごと。件数はすべての列の合計） */
export interface ListArchived<D extends DraftTarget> {
  open: RememberedFold;
  columns: readonly { bucket: ChatBucket<D>; chats: readonly Chat[] }[];
  count: number;
}

/**
 * レーンの中身（レーンに分けないときはボード全体）: グループの列（全プロジェクトのボードはプロジェクトのレーンの中）・分けない並び・
 * 状態の列（ボード）・状態のまとまり（リスト）。draftColumn はいちばん左の「下書き」の列に出す下書き（タスクの状態の列では、列の頭に入れるので null）。
 * newChat はグループの列で新しいチャットを始める所（newChatOf。グループは列ごとに足す。始められないレーンの中では null）
 */
export type BoardPart<D extends DraftTarget> =
  | { kind: "groups"; projectId: number; byState: boolean; ungroupedAt: number; newChat: NewChatPlace | null; columns: readonly GroupColumnModel<D>[] }
  | { kind: "flat"; drafts: readonly D[]; active: readonly Chat[]; archived: ArchivedItems<Chat> }
  | { kind: "columns"; draftColumn: readonly D[] | null; columns: readonly StateColumnModel<D>[] }
  | { kind: "list"; draftColumn: readonly D[] | null; columns: readonly StateColumnModel<D>[]; archived: ListArchived<D> };

/**
 * レーン 1 本（part が null のレーンは中身を描かない: グループの列でプロジェクトの分からないレーン）。count は見出しの数: 送る前の新しいチャット（下書き。New Chat）も
 * 1 つと数え、アーカイブ済みは数えない（中の列の見出し・サイドバーのまとまりの見出しと同じ）。アーカイブ済みだけに絞っている間は数える（0 だと、閉じたレーンが空に見える）
 */
export interface LaneModel<D extends DraftTarget> {
  bucket: ChatBucket<D>;
  count: number;
  open: RememberedFold;
  part: BoardPart<D> | null;
}

/** レーンの区分 1 つ。head はプロジェクトのグループの見出し（全プロジェクトのボードのプロジェクトのレーンだけ。null なら見出しを出さない） */
export interface LaneSection<D extends DraftTarget> {
  head: { slot: GroupSlot; open: RememberedFold } | null;
  lanes: readonly LaneModel<D>[];
}

/** カンバン（ボード・リスト）: レーンに分けるなら sections、分けないなら whole */
export interface KanbanModel<D extends DraftTarget> {
  kind: "kanban";
  list: boolean;
  sections: readonly LaneSection<D>[] | null;
  whole: BoardPart<D> | null;
}

/** フィード（全プロジェクトのボードだけ）: 返答の新しい順の 1 列と、いちばん下のアーカイブ済み */
export interface FeedModel {
  kind: "feed";
  active: readonly FeedRow[];
  archived: ArchivedItems<FeedRow>;
}

export type BoardModel<D extends DraftTarget = DraftTarget> = KanbanModel<D> | FeedModel;

/** グループの列のまとまり分けに渡すもの（画面ではまとまり分けの店とボードの並び順を束ねた bucketChats） */
export interface GroupBucketOptions<D extends DraftTarget> {
  by: BucketBy | readonly BucketBy[];
  project: number;
  drafts: readonly D[];
  keepEmpty: true;
}

export interface BoardModelInput<D extends DraftTarget> {
  kind: BoardKind;
  layout: BoardLayout;
  /** プロジェクトのボードのプロジェクト（全プロジェクトのボードは undefined） */
  projectId: number | undefined;
  /** 絞り込んだチャットを layout.bucketBy で分けたまとまり（レーン・状態の列） */
  buckets: readonly ChatBucket<D>[];
  /** ボードの下書き（全プロジェクトのボードは出しているプロジェクトの分） */
  drafts: readonly D[];
  /** 下書きを送るとつなぐタスクの大グループ（タスクの状態の列で、どの列の頭に入れるか。null はタスクなしの列） */
  draftPhase: (draft: D) => TaskPhase | null;
  /** フィードの返答（返答の新しい順）と、絞り込んだチャット（layout.feed のときだけ読む） */
  feed: { items: readonly FeedItem[]; chats: readonly Chat[] } | null;
  /** グループの列のまとまり分け（チャットのないグループも出す） */
  groupBuckets: (chats: readonly Chat[], options: GroupBucketOptions<D>) => ChatBucket<D>[];
  /** プロジェクトのすべてのグループの ID（並び順） */
  groupIds: (projectId: number) => readonly number[];
  /** プロジェクトの覚えた「No Chat Group」の位置（groups の ungroupedAt の保存の値） */
  savedUngroupedAt: (projectId: number) => SavedUngroupedSpot;
  /** プロジェクトのグループの並び（全プロジェクトのボードのレーンに見出しを付ける） */
  projectGroups: ProjectGroupLayout;
}

const NO_DRAFTS: readonly never[] = Object.freeze([]);

/** いちばん下の閉じたまとまり「アーカイブ済み」（初めは閉じる。ArchivedFold と同じ。0 件なら描かない） */
const archivedRun = <T>(key: string, items: readonly T[]): ArchivedItems<T> => ({ open: foldRule(key, false), items });

/** ボードのモデルを作る（同じ入力なら同じ木） */
export function buildBoardModel<D extends DraftTarget>(input: BoardModelInput<D>): BoardModel<D> {
  const { layout, kind } = input;
  if (layout.feed) return feedModel(input.feed);
  const list = layout.view === "list";
  const all = kind === "all";
  // レーンに分ける（全プロジェクトのボードのグループの列は、いつもプロジェクトのレーンの中で、そのプロジェクトのグループに分ける）
  if (layout.laneSplit || (layout.byGroup && all)) {
    const lanes = input.buckets.map((lane) => ({
      bucket: lane,
      count: (layout.archivedOnly ? lane.chats : splitArchived(lane.chats)[0]).length + lane.drafts.length,
      open: foldRule(lane.key, opensByDefault(lane)),
      part: partOf(input, { lane, chats: lane.chats, columns: lane.children ?? [], drafts: lane.drafts, archivedKey: `${lane.key}/archived`, projectId: all ? lane.projectId : input.projectId }),
    }));
    return { kind: "kanban", list, sections: all ? groupSections(lanes, input.projectGroups) : [{ head: null, lanes }], whole: null };
  }
  const whole = partOf(input, { lane: null, chats: input.buckets[0]?.chats ?? [], columns: input.buckets, drafts: input.drafts, archivedKey: layout.flat ? "flat/archived" : "archived", projectId: input.projectId });
  return { kind: "kanban", list, sections: null, whole };
}

/**
 * プロジェクトのレーンを、グループの見出しごとに分ける（レーンのないグループの見出しは出さない）。共通のレーンは見出しの外の先頭。
 * グループが 1 つもないときと、プロジェクトのレーンでないときは、見出しのない区分 1 つ
 */
function groupSections<D extends DraftTarget>(lanes: readonly LaneModel<D>[], groups: ProjectGroupLayout): LaneSection<D>[] {
  if (groups.groups.length === 0 || lanes.some((l) => l.bucket.kind !== "project")) return [{ head: null, lanes }];
  const inGroups = ({ bucket }: LaneModel<D>) => bucket.project !== undefined && isUserProject(bucket.project);
  const all: LaneSection<D>[] = [
    { head: null, lanes: lanes.filter((l) => !inGroups(l)) },
    ...groupSlots(groups).map((slot) => ({
      head: { slot, open: foldRule(`projectGroup:${slot?.id ?? "none"}`, true) },
      lanes: lanes.filter((l) => inGroups(l) && groupOf(l.bucket.project!, groups) === slot),
    })),
  ];
  return all.filter((s) => s.lanes.length > 0);
}

/** 1 つのまとまり（レーンの中か、レーンに分けない全体（lane が null））の中身。columns は状態の列（レーンの中ならレーンの子） */
function partOf<D extends DraftTarget>(
  input: BoardModelInput<D>,
  at: { lane: ChatBucket<D> | null; chats: readonly Chat[]; columns: readonly ChatBucket<D>[]; drafts: readonly D[]; archivedKey: string; projectId: number | undefined },
): BoardPart<D> | null {
  const { layout } = input;
  if (layout.byGroup) return at.projectId === undefined ? null : groupsPart(input, at.projectId, at);
  // 状態で分けない: 下書き → チャット（並び順）を 1 つの並びに
  if (layout.flat) {
    const [active, archived] = splitArchived(at.chats);
    return { kind: "flat", drafts: at.drafts, active, archived: archivedRun(at.archivedKey, archived) };
  }
  const list = layout.view === "list";
  // 下書きはまだ状態を持たないので、状態の列ではいちばん左に「下書き」の列を足す。タスクの状態の列では、送ると入る列の頭に入れる
  const draftColumn = at.columns.some((c) => c.kind === "taskPhase") ? null : at.drafts;
  const columns = at.columns.map((bucket) => {
    const [active, archived] = splitArchived(bucket.chats);
    return { bucket, drafts: bucket.kind === "taskPhase" ? at.drafts.filter((d) => input.draftPhase(d) === bucket.taskPhase) : NO_DRAFTS, active, archived: list ? null : archivedRun(`${bucket.key}/archived`, archived) };
  });
  if (!list) return { kind: "columns", draftColumn, columns };
  // リスト: 下書き → 状態ごと → いちばん下にアーカイブ済み（中を状態ごとに分ける）
  const archivedColumns = at.columns.map((bucket) => ({ bucket, chats: splitArchived(bucket.chats)[1] }));
  const count = archivedColumns.reduce((n, c) => n + c.chats.length, 0);
  return { kind: "list", draftColumn, columns, archived: { open: foldRule(at.archivedKey, false), columns: archivedColumns, count } };
}

/**
 * グループの列: そのプロジェクトのグループ（チャットのないものも）→ No Chat Group を、覚えた位置（覚えていなければ、ボードは先頭・リストはいちばん下）に並べる。
 * グループ×状態なら、中を状態でも分ける
 */
function groupsPart<D extends DraftTarget>(input: BoardModelInput<D>, projectId: number, at: { lane: ChatBucket<D> | null; chats: readonly Chat[]; drafts: readonly D[] }): BoardPart<D> {
  const { byState, view } = input.layout;
  const buckets = input.groupBuckets(at.chats, { by: byState ? ["group", "status"] : "group", project: projectId, drafts: at.drafts, keepEmpty: true });
  const ungroupedAt = ungroupedPosition(input.savedUngroupedAt(projectId), input.groupIds(projectId), view !== "board");
  const columns = orderGroupBuckets(buckets, ungroupedAt).map((bucket) => {
    const [active, archived] = splitArchived(bucket.chats);
    const parts = byState && bucket.children ? bucket.children.map((part) => ({ bucket: part, chats: splitArchived(part.chats)[0] })).filter((part) => part.chats.length > 0) : null;
    return { bucket, active, parts, archived: archivedRun(`${bucket.key}/archived`, archived) };
  });
  return { kind: "groups", projectId, byState, ungroupedAt, newChat: newChatOf(at.lane, projectId), columns };
}

/**
 * レーンの中のグループの列で新しいチャットを始める所: 作業場所のレーンはその作業場所（始められないレーンは、見出しの右クリックと同じく null）、
 * タスクのレーンはそのタスクにつなぐ。ほか（分けない・プロジェクト・タスクなしのレーン）は、プロジェクトの本体
 */
function newChatOf(lane: ChatBucket<DraftTarget> | null, projectId: number): NewChatPlace | null {
  if (lane?.kind === "worktree") return newChatPlaceOf(lane, projectId);
  return lane?.task ? { projectId, task: { number: lane.task.number, name: lane.task.name } } : { projectId };
}

/** フィード: 返答のうち、絞り込んだチャットのものだけを返答の新しい順に（アーカイブ済みはいちばん下の閉じたまとまりへ。中も新しい順） */
function feedModel(feed: BoardModelInput<DraftTarget>["feed"]): FeedModel {
  const byId = new Map((feed?.chats ?? []).map((c) => [c.id, c]));
  const rows = (feed?.items ?? []).flatMap((item) => {
    const chat = byId.get(item.chat_id);
    return chat ? [{ chat, item }] : [];
  });
  return { kind: "feed", active: rows.filter((r) => !r.chat.archived_at), archived: archivedRun("feed/archived", rows.filter((r) => r.chat.archived_at)) };
}

/** 出しているレーンのプロジェクト（プロジェクトの分からないレーンは除く） */
export const laneProjectIds = (model: BoardModel): number[] => (model.kind === "kanban" ? (model.sections ?? []).flatMap((s) => s.lanes.flatMap((l) => l.bucket.projectId ?? [])) : []);
