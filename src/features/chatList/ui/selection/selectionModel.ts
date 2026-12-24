import type { Chat } from "@shared/chat/types";
import type { Placement } from "@/foundation/ui/lib/floating";
import type { ChatSelection } from "./chatSelection";

// 選んだチャットをまとめて操作するときの、扱う相手の決め方（純粋。SelectionBar・サイドバーの選べるチャット・行とカードのドラッグと右クリック）。先祖と一緒に選んだ子チャットを除くのは chat の topmostChats

/**
 * 選んだものすべてをまとめてグループへ移せるか（同じプロジェクトのチャットだけ。子チャットはグループに入らないので、親を選んでいなければ
 * 親から外して入れ、親も選んでいれば親と一緒に動く。planGroupDrop）
 */
export function canMoveToGroup(chats: readonly Pick<Chat, "project_id">[]): boolean {
  return chats.length > 0 && new Set(chats.map((c) => c.project_id)).size === 1;
}

/** つかんだ・右クリックした id が、選んでいるいくつか（2 つ以上）の 1 つか（選んだものすべてが相手になる。ほかは id だけが相手。Finder と同じ） */
const amongPicked = (id: number, selected: ReadonlySet<number> | undefined): selected is ReadonlySet<number> => selected !== undefined && selected.size > 1 && selected.has(id);

/** 行・カードをつかんでドラッグしたときに運ぶチャット: 選んでいるいくつかの 1 つなら、選んだものすべて（つかんだものを先頭に）。ほかは、つかんだものだけ */
export function draggedIds(grabbed: number, selected: ReadonlySet<number> | undefined): number[] {
  return amongPicked(grabbed, selected) ? [grabbed, ...[...selected].filter((id) => id !== grabbed)] : [grabbed];
}

/**
 * 行・カードの右クリック（行の「…」も）でメニューを開く: 選んでいるいくつかの 1 つなら、まとめて操作するメニュー。ほかは、そのチャットのメニュー openOne で、
 * 選んだものは外さない（1 件だけを操作したあと、選び直さずに続きができるように）
 */
export function openChatMenu(selection: Pick<ChatSelection, "ids" | "openMenu"> | null | undefined, id: number, at: Placement, openOne: () => void): void {
  if (selection && amongPicked(id, selection.ids)) selection.openMenu(at);
  else openOne();
}

/** ドラッグの中身（チャットの ID を「,」でつないだもの）を ID の並びとして読む（どれか 1 つでも ID でなければ undefined） */
export function parseDraggedIds(raw: string): number[] | undefined {
  const ids = raw.split(",").map(Number);
  return ids.length > 0 && ids.every((id) => Number.isInteger(id) && id > 0) ? ids : undefined;
}

/** プロジェクトごとのチャット（親のないもの）に、子チャット（孫も）を足す（サイドバーで ⌘ / Shift で選べるもの・まとめて操作する相手） */
export function withChildChats(roots: Readonly<Record<number, readonly Chat[]>>, children: ReadonlyMap<number, readonly Chat[]>): Record<number, Chat[]> {
  const out: Record<number, Chat[]> = Object.fromEntries(Object.entries(roots).map(([id, list]) => [id, [...list]]));
  for (const list of children.values()) for (const chat of list) (out[chat.project_id] ??= []).push(chat);
  return out;
}
