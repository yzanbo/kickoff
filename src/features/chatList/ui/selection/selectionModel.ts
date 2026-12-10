import type { Chat } from "@shared/chat/types";
import { ancestors } from "@shared/foundation/tree";

// 選んだチャットをまとめて操作するときの、扱う相手の決め方（純粋。SelectionBar・サイドバーの選べるチャット）

/**
 * 選んだチャットのうち、先祖（親・親の親…）も選んでいないものだけ（並びはそのまま）。
 * アーカイブ・削除は子孫も一緒に扱うので、先祖と一緒に選んだ子チャットを別に送ると、消えたものを消そうとして断られる・先にしまった子が戻らなくなる。
 * parentOf はチャットの ID から親の ID（親のないチャット・分からなければ null。選んでいない途中の先祖もたどる）
 */
export function topmostChats<T extends Pick<Chat, "id">>(chats: readonly T[], parentOf: (id: number) => number | null): T[] {
  const picked = new Set(chats.map((c) => c.id));
  return chats.filter((c) => !ancestors(c.id, (id) => parentOf(id) ?? undefined).some((id) => picked.has(id)));
}

/**
 * 選んだものすべてをまとめてグループへ移せるか（同じプロジェクトのチャットだけ。子チャットはグループに入らないので、親を選んでいなければ
 * 親から外して入れ、親も選んでいれば親と一緒に動く。planGroupDrop）
 */
export function canMoveToGroup(chats: readonly Pick<Chat, "project_id">[]): boolean {
  return chats.length > 0 && new Set(chats.map((c) => c.project_id)).size === 1;
}

/**
 * 行・カードをつかんでドラッグしたときに運ぶチャット: 選んでいるもの（2 つ以上）をつかんだら選んだものすべて（つかんだものを先頭に）、
 * 選んでいないものをつかんだらそれだけ（Finder と同じ）
 */
export function draggedIds(grabbed: number, selected: ReadonlySet<number> | undefined): number[] {
  if (!selected?.has(grabbed) || selected.size < 2) return [grabbed];
  return [grabbed, ...[...selected].filter((id) => id !== grabbed)];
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
