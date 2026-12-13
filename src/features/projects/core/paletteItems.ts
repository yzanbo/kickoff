// AI の探すツール（palette の search_kickoff）と画面を開くツール（open_tool_view）に渡す、ゴミ箱の中身（ゴミ箱の画面を出す projects が持つ）。
// AI に見せないノート（ai_hidden_note）は、あることも知らせない（探しても出さず、ID で指されても「ない」と答える）
import type { PaletteAiItems } from "@/features/palette/core/index";
import type { StoredTrashItem } from "@/features/trash/core/index";
import { TRASH_VIEW_NAME } from "@shared/projects/viewNames";
import { trashFolderOf } from "@shared/trash/origin";
import { TRASH_KIND_LABELS } from "@shared/trash/types";

/** AI に見せるゴミ箱の行 */
const shownToAi = (item: StoredTrashItem): boolean => item.kind !== "ai_hidden_note";

/** 行に添える文（種類・元の場所のフォルダ・消した時刻。フォルダは ⌘K の行と同じ @shared/trash/origin） */
function hintOf(item: StoredTrashItem, repoPath: string | null): string {
  const word = item.kind === "file" && item.is_dir ? "フォルダ" : TRASH_KIND_LABELS[item.kind];
  return ["ゴミ箱", word, trashFolderOf(item.origin, repoPath), `消した時刻 ${item.trashed_at}`].filter(Boolean).join("・");
}

/** AI の渡した値の行（ゴミ箱の ID か、名前がぴったり 1 つだけの行。AI に見せないノートは数えない） */
export function pickTrashItem(items: readonly StoredTrashItem[], given: string): StoredTrashItem {
  const shown = items.filter(shownToAi);
  const byId = shown.find((i) => i.id === given);
  if (byId) return byId;
  const byLabel = shown.filter((i) => i.label === given);
  if (byLabel.length === 1) return byLabel[0];
  if (byLabel.length > 1) throw new Error(`ゴミ箱に「${given}」が ${byLabel.length} 件あります（search_kickoff の返す ID で指す）`);
  throw new Error(`ゴミ箱に「${given}」はありません（もう戻した・消えたものと、AI に見せないノートは開けない。search_kickoff で探せる）`);
}

/** palette に登録するもの（ゴミ箱はプロジェクトごと。共通のチャットは共通のゴミ箱） */
export function trashAiItems(d: { list(projectId: number): Promise<StoredTrashItem[]>; repoPath(projectId: number): string | null }): PaletteAiItems {
  return {
    view: TRASH_VIEW_NAME.id,
    help: "ゴミ箱の ID（search_kickoff の返す値）か、行の名前（同じ名前が 1 つだけのとき）。その行までスクロールして光らせる（戻す・消すのは利用者）",
    search: {
      kind: "ゴミ箱",
      list: async (place) => {
        const repoPath = d.repoPath(place.projectId);
        return (await d.list(place.projectId)).filter(shownToAi).map((item) => ({ label: item.label, extras: item.origin ? [item.origin] : [], hint: hintOf(item, repoPath), item: item.id }));
      },
    },
    async resolve(place, item) {
      const found = pickTrashItem(await d.list(place.projectId), item);
      return { item: { kind: "trash_item", id: found.id }, label: `ゴミ箱の「${found.label}」` };
    },
  };
}
