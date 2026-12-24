import type { DragEvent } from "react";
import { ensureAllRows } from "@/foundation/ui/hooks/useProgressiveRows";
import { startDragGhost } from "@/foundation/ui/kit/dragGhost";
import { dragKind, useDragging, type DragFrom } from "@/foundation/ui/kit/drag/dragKind";
import type { Chat } from "@shared/chat/types";
import { knownChat } from "@/features/chat/ui";
import { parseDraggedIds } from "./selection/selectionModel";

// チャットの一覧のドラッグの種類と中身（サイドバー・ボード・タブのまとまりで共通。仕組みは kit/drag）

/** 送る前の新しいチャット（下書き）を指すもの（どのボード・チャット欄のどのタブか） */
export interface DraftRef {
  panel: string;
  key: string;
}

/** チャット（中身はチャットの ID の並び。選んでいる行をつかめば選んだものすべて・ほかは 1 つ。先頭がつかんだもの） */
export const CHAT_DRAG = dragKind<readonly number[]>("application/x-kickoff-run", { write: (ids) => ids.join(","), read: parseDraggedIds });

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

/** 並べ替えのドラッグの種類（チャットのグループ・タブのまとまりのチップ） */
export const GROUP_DRAG_TYPE = "application/x-kickoff-group";

/** ドラッグの間だけの見た目の state（after で入れ、done で戻す。startDragGhost と同じ） */
interface WhileDragging {
  after?: () => void;
  done?: () => void;
}

/** 一覧の行のドラッグの絵を出し、次の回にまだ描いていない一覧の行もすべて描く（落とす先は並んだ行・カードの位置で決める）。count はまとめて運ぶ数 */
const startRowDrag = (e: DragEvent, count = 1, { after, done }: WhileDragging = {}) => startDragGhost(e, { count, after: () => (ensureAllRows(), after?.()), done });

/** チャットのドラッグを始める（ids は運ぶチャット。draggedIds で選んだものから決める）。落とし先で ID を受け取れるようにし、2 つ以上なら絵に重なりと件数を付ける */
export function startChatDrag(e: DragEvent, ids: readonly number[], look?: WhileDragging) {
  CHAT_DRAG.start(e, ids);
  startRowDrag(e, ids.length, look);
}

/** 下書きのドラッグを始める */
export function startDraftDrag(e: DragEvent, draft: DraggedDraft) {
  DRAFT_DRAG.start(e, { panel: draft.panel, key: draft.key, projectId: draft.projectId });
  startRowDrag(e);
}

/** いま運んでいるチャットが来た所（運んでいなければ null。ドラッグの間だけ出す落とし先。アーカイブ済みのまとまりがないときの「アーカイブ済み」など） */
export const useChatDragging = (): DragFrom | null => useDragging(CHAT_DRAG);

/** 運んでいる ID のうち、読み込んだ一覧で分かるチャット */
export const draggedChats = (ids: readonly number[]): Chat[] => ids.map(knownChat).filter((c) => c !== undefined);
