// AI の探すツール（palette の search_kickoff）と画面を開くツール（open_tool_view）に渡す、ゴミ箱の中身（ゴミ箱の画面を出す projects が持つ）。
// AI に見せないノート（ai_hidden_note）は、あることも知らせない（探しても出さず、ID で指されても「ない」と答える）
import path from "node:path";
import type { PaletteAiItems } from "@/features/palette/core/index";
import type { StoredTrashItem } from "@/features/trash/core/index";
import { TRASH_VIEW_NAME } from "@shared/projects/viewNames";
import type { TrashKind } from "@shared/trash/types";

/** 行に添える種類の呼び名（ai_hidden_note は AI に出さない） */
const KIND_WORDS: Record<Exclude<TrashKind, "ai_hidden_note">, string> = {
  file: "ファイル",
  chat: "チャット",
  project: "プロジェクト",
  session: "会話記録",
  worktree: "ワークツリー",
  reset_commits: "外れたコミット",
};

/** AI に見せるゴミ箱の行 */
const shownToAi = (item: StoredTrashItem): item is StoredTrashItem & { kind: Exclude<TrashKind, "ai_hidden_note"> } => item.kind !== "ai_hidden_note";

/** 行に添える文（種類・元の場所のフォルダ・消した時刻） */
function hintOf(item: StoredTrashItem & { kind: Exclude<TrashKind, "ai_hidden_note"> }, repoPath: string | null): string {
  const word = item.kind === "file" && item.is_dir ? "フォルダ" : KIND_WORDS[item.kind];
  const folder = item.origin ? path.dirname(repoPath && item.origin.startsWith(`${repoPath}/`) ? item.origin.slice(repoPath.length + 1) : item.origin) : null;
  return ["ゴミ箱", word, folder && folder !== "." ? folder : null, `消した時刻 ${item.trashed_at}`].filter(Boolean).join("・");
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
