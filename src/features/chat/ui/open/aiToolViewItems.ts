// AI のツール（palette の open_tool_view・open_settings）が頼んだツールパネルの画面とその 1 件・設定を開く。
// 1 件の開き方と最近開いたものの形は、その画面の持ち主の機能が aiToolViewItems に登録する（tasks・git・docker・database・github は chat より上なので、
// chat は形を知らない。ゴミ箱の行は、画面を出す projects が chat より下なので chat が登録する）
import type { OpenViewRequest } from "@shared/chat/openView";
import type { ToolViewItem } from "@shared/palette/aiOpen";
import { TRASH_VIEW_NAME } from "@shared/projects/viewNames";
import { definePoint } from "@/foundation/ui/points";
import type { RecentRef } from "@/features/palette/ui";
import { openSettingsAt, openViewFromPalette, projectViewOf, settingsItemRecentRef, settingsSectionRecentRef, trashItemRecentRef, trashItemRequest, viewRecentRef } from "@/features/projects/ui";

type ToolViewRequest = Extract<OpenViewRequest, { kind: "tool_view" }>;
type SettingsRequest = Extract<OpenViewRequest, { kind: "settings" }>;

/** 頼んだチャットの所（プロジェクトと作業場所。本体の作業場所は null） */
export interface AiToolViewAt {
  projectId: number;
  worktree: string | null;
}

type ItemOf<K extends ToolViewItem["kind"]> = Extract<ToolViewItem, { kind: K }>;

/** 画面の 1 件の種類ごとの、開き方と最近開いたものの形（持ち主の機能が defineAiToolViewItem で作って登録する） */
export interface AiToolViewItemDef {
  kind: ToolViewItem["kind"];
  /** その画面でその 1 件を選んだ状態にして開く（⌘K の行の ↵ と同じ所・同じ選び方。違う種類は何もしない） */
  open(item: ToolViewItem, at: AiToolViewAt): void;
  /** 最近開いたものに載せる形（作業場所にあるものは、AI が開いたときの作業場所を覚える。違う種類は null） */
  recent(item: ToolViewItem, at: AiToolViewAt): RecentRef | null;
}

/** 画面の 1 件の種類ごとの登録先（同じ種類は 1 つ） */
export const aiToolViewItems = definePoint<AiToolViewItemDef>("aiToolViewItems", { key: (def) => def.kind });

/** 1 種類の定義（kind で item の形を絞って書く） */
export function defineAiToolViewItem<K extends ToolViewItem["kind"]>(def: {
  kind: K;
  open(item: ItemOf<K>, at: AiToolViewAt): void;
  recent(item: ItemOf<K>, at: AiToolViewAt): RecentRef;
}): AiToolViewItemDef {
  const own = (item: ToolViewItem): item is ItemOf<K> => item.kind === def.kind;
  return {
    kind: def.kind,
    open: (item, at) => {
      if (own(item)) def.open(item, at);
    },
    recent: (item, at) => (own(item) ? def.recent(item, at) : null),
  };
}

/** 「ゴミ箱」の行（その行までスクロールして光らせる。戻すのは利用者） */
export const trashAiItem = defineAiToolViewItem({
  kind: "trash_item",
  open: (item, at) => openViewFromPalette(at.projectId, TRASH_VIEW_NAME.id, trashItemRequest(item.id)),
  recent: (item, at) => trashItemRecentRef(at.projectId, item.id),
});

const atOf = (request: ToolViewRequest): AiToolViewAt => ({ projectId: request.project_id, worktree: request.worktree });

/** 頼みの 1 件と、その開き方（1 件がない・持ち主が登録していなければ null） */
function itemOf(request: ToolViewRequest): { item: ToolViewItem; def: AiToolViewItemDef } | null {
  const item = request.item;
  const def = item && aiToolViewItems.items().find((d) => d.kind === item.kind);
  return item && def ? { item, def } : null;
}

/**
 * ツールパネルの画面を、ツールバーのアイコンを押したときと同じ所に開く（1 件があれば持ち主の開き方で、その 1 件を選んだ状態に）。
 * 画面だけのときは、作業場所に付く画面を頼んだチャットの作業場所へ切り替える（ほかの作業場所を見ていても、AI が見ている作業場所のものを開く）
 */
export function openAiToolView(request: ToolViewRequest): void {
  const at = atOf(request);
  const found = itemOf(request);
  if (found) return found.def.open(found.item, at);
  const follows = projectViewOf(request.view)?.followsWorkplace === true;
  openViewFromPalette(at.projectId, request.view, follows ? { kind: "workplace", ...(at.worktree ? { worktree: at.worktree } : {}) } : null);
}

/** 設定をその節で開く（欄があれば、そこまでスクロールして少し光らせる。project_id が null ならアプリの設定） */
export const openAiSettings = (request: SettingsRequest): void => openSettingsAt(request.project_id, request.section, request.item);

/**
 * AI が開いた画面・1 件・設定を、最近開いたものに載せる形。1 件を開いたときはその 1 件だけ
 * （画面は見せた部品が載せる。⌘K の行・open_commit と同じ）
 */
export function aiToolViewRecents(request: ToolViewRequest | SettingsRequest): RecentRef[] {
  if (request.kind === "settings") return [request.item === null ? settingsSectionRecentRef(request.section, request.project_id) : settingsItemRecentRef(request.item, request.project_id)];
  const found = itemOf(request);
  return [(found && found.def.recent(found.item, atOf(request))) ?? viewRecentRef(request.project_id, request.view)];
}
