import type { DragEvent } from "react";
import { ensureAllRows } from "@/foundation/ui/hooks/useProgressiveRows";
import { startDragGhost } from "@/foundation/ui/kit/dragGhost";
import { dragKind, useDragging } from "@/foundation/ui/kit/drag/dragKind";
import { useDropTargets, type DropRules } from "@/foundation/ui/kit/drag/useDropTargets";
import type { Chat } from "@shared/chat/types";
import { knownChat } from "@/features/chat/ui";
import type { DropVerdict } from "./dropPlan";

// チャットの一覧のドラッグの種類と中身（サイドバー・ボード・タブのまとまりで共通。仕組みは kit/drag）

/** 送る前の新しいチャット（下書き）を指すもの（どのボード・チャット欄のどのタブか） */
export interface DraftRef {
  panel: string;
  key: string;
}

/** チャット（中身はチャットの ID の並び。選んでいる行をつかめば選んだものすべて・ほかは 1 つ。先頭がつかんだもの） */
export const CHAT_DRAG = dragKind<readonly number[]>("application/x-kickoff-run", {
  write: (ids) => ids.join(","),
  read: (raw) => {
    const ids = raw.split(",").map(Number);
    return ids.length > 0 && ids.every((id) => Number.isInteger(id) && id > 0) ? ids : undefined;
  },
});

/** ドラッグで運ぶ下書き（落とし先が、同じプロジェクトのグループかを確かめられるようにプロジェクトも運ぶ） */
export interface DraggedDraft extends DraftRef {
  projectId: number;
}

/** 下書き（中身は DraggedDraft） */
export const DRAFT_DRAG = dragKind<DraggedDraft>("application/x-kickoff-draft", {
  write: (draft) => JSON.stringify({ panel: draft.panel, key: draft.key, projectId: draft.projectId }),
  read: (raw) => {
    try {
      const d = JSON.parse(raw) as Partial<DraggedDraft>;
      return typeof d.panel === "string" && typeof d.key === "string" && typeof d.projectId === "number" ? { panel: d.panel, key: d.key, projectId: d.projectId } : undefined;
    } catch {
      return undefined;
    }
  },
});

/** 並べ替えのドラッグの種類（グループ・タブのまとまりのチップ / プロジェクト） */
export const GROUP_DRAG_TYPE = "application/x-kickoff-group";
export const PROJECT_DRAG_TYPE = "application/x-kickoff-project";

/** いまドラッグしているチャットの ID の並び（ドラッグの間だけ。dragover で受けるかを決める。ほかのウィンドウから運んでいる間は undefined） */
export const draggingChats = (): readonly number[] | undefined => CHAT_DRAG.current();

/** 一覧の行のドラッグの絵を出し、次の回にまだ描いていない一覧の行もすべて描く（落とす先は並んだ行・カードの位置で決める）。count はまとめて運ぶ数 */
const startRowDrag = (e: DragEvent, after?: () => void, count = 1) => startDragGhost(e, { count, after: () => (ensureAllRows(), after?.()) });

/**
 * チャットのドラッグを始める（ids は運ぶチャット。draggedIds で選んだものから決める）。落とし先で ID を受け取れるようにし、2 つ以上なら絵に重なりと件数を付ける。
 * ドラッグ中の見た目の state は次の回（after）
 */
export function startChatDrag(e: DragEvent, ids: readonly number[], after?: () => void) {
  CHAT_DRAG.start(e, ids);
  startRowDrag(e, after, ids.length);
}

/** 下書きのドラッグを始める */
export function startDraftDrag(e: DragEvent, draft: DraggedDraft) {
  DRAFT_DRAG.start(e, { panel: draft.panel, key: draft.key, projectId: draft.projectId });
  startRowDrag(e);
}

/** いまチャットをドラッグしているか（ドラッグの間だけ出す落とし先。アーカイブ済みのまとまりがないときの「アーカイブ済み」など） */
export const useChatDragging = (): boolean => useDragging(CHAT_DRAG);

/** 運んでいる ID のうち、読み込んだ一覧で分かるチャット */
export const draggedChats = (ids: readonly number[]): Chat[] => ids.map(knownChat).filter((c) => c !== undefined);

/** 落とし先の判断を、kit/drag の落とし先の決まりにする（pass は外へ渡す・blocked は赤い枠と理由・ok の note はカーソルの横に添える） */
function planRules<K, P>(plan: (chats: Chat[], key: K) => DropVerdict<P>): DropRules<readonly number[], K> {
  const verdict = (ids: readonly number[], key: K) => plan(draggedChats(ids), key);
  return {
    accepts: (ids, key) => ["ok", "blocked"].includes(verdict(ids, key).kind),
    passThrough: (ids, key) => verdict(ids, key).kind === "pass",
    blockedBy: (ids, key) => {
      const v = verdict(ids, key);
      return v.kind === "blocked" ? v.reason : null;
    },
    noteBy: (ids, key) => {
      const v = verdict(ids, key);
      return v.kind === "ok" ? v.note : null;
    },
  };
}

/**
 * 運んだチャットを落とせる所がいくつもあるとき（key で見分ける。サイドバーの丸の列の、プロジェクトごとの丸など）。plan で落とし先ごとに扱いを決め（dropPlan.ts）、
 * 落としたら、落とした時点の判断が ok のときだけ onDrop に扱うものを渡す（下書き・グループ・プロジェクトのドラッグは受けない）
 */
export function useChatDropTargets<K, P>(plan: (chats: Chat[], key: K) => DropVerdict<P>, onDrop: (plan: P, key: K) => void) {
  return useDropTargets(
    CHAT_DRAG,
    (ids, key: K) => {
      const v = plan(draggedChats(ids), key);
      if (v.kind === "ok") onDrop(v.plan, key);
    },
    planRules(plan),
  );
}

/** useChatDropTargets の、落とし先が 1 つの形（サイドバーの「アーカイブ済み」など、グループ以外の落とし先） */
export function useChatDropTarget<P>(plan: (chats: Chat[]) => DropVerdict<P>, onDrop: (plan: P) => void) {
  const targets = useChatDropTargets<true, P>((chats) => plan(chats), (p) => onDrop(p));
  return { over: targets.over === true, blocked: targets.blockedAt(true), props: targets.propsFor(true) };
}
