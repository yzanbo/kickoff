// ボードの範囲の並び（純粋）: ボードのモデル（boardModel.ts）の木を、描く順（プロジェクトのグループ → レーン → 列 → アーカイブしていないもの → アーカイブ済み）にたどる。
// 閉じたグループ・閉じたレーン・閉じたアーカイブ済みの中は入らない。開いているかは、部品と同じ決まり（foldRule.ts の isFoldOpen）を覚えた値に当てて決める
import { isFoldOpen, type FoldRule } from "@/foundation/ui/hooks/foldRule";
import type { DraftTarget } from "@/features/chatList/ui";
import type { BoardModel, BoardPart } from "./boardModel";

/** 覚えた開閉を読む（キー → 覚えた値。覚えていなければ null） */
export type SavedFold = (key: string) => boolean | null;

/** すべて開いているとみなす読み手（描くカードのすべての並び。テストの不変条件で、範囲の並びと比べる） */
export const ALL_OPEN: SavedFold = () => true;

/** 範囲の並び（チャットの ID。Shift ＋クリックで、起点から押した所までを選ぶ並び） */
export function boardRangeOrder<D extends DraftTarget>(model: BoardModel<D>, saved: SavedFold): number[] {
  const open = (rule: FoldRule) => isFoldOpen(rule, rule.kind === "fold" ? saved(rule.key) : null);
  if (model.kind === "feed") return [...model.active, ...(open(model.archived.open) ? model.archived.items : [])].map((r) => r.chat.id);
  const part = (p: BoardPart<D> | null): number[] => {
    if (!p) return [];
    switch (p.kind) {
      case "groups":
        return p.columns.flatMap((c) => [...(c.parts ? c.parts.flatMap((s) => s.chats) : c.active), ...(open(c.archived.open) ? c.archived.items : [])].map((chat) => chat.id));
      case "flat":
        return [...p.active, ...(open(p.archived.open) ? p.archived.items : [])].map((chat) => chat.id);
      case "columns":
        return p.columns.flatMap((c) => [...c.active, ...(c.archived && open(c.archived.open) ? c.archived.items : [])].map((chat) => chat.id));
      case "list":
        return [...p.columns.flatMap((c) => c.active), ...(open(p.archived.open) ? p.archived.columns.flatMap((c) => c.chats) : [])].map((chat) => chat.id);
    }
  };
  if (!model.sections) return part(model.whole);
  return model.sections.filter((s) => !s.head || open(s.head.open)).flatMap((s) => s.lanes.flatMap((lane) => (open(lane.open) ? part(lane.part) : [])));
}

/** 木にある覚えた開閉の決まり（描く順。グループの見出し・レーン・アーカイブ済み）。比べる本と表のテストが、開閉を変えて回すのに使う */
export function boardFoldRules<D extends DraftTarget>(model: BoardModel<D>): FoldRule[] {
  if (model.kind === "feed") return [model.archived.open];
  const part = (p: BoardPart<D> | null): FoldRule[] => {
    if (!p) return [];
    switch (p.kind) {
      case "groups":
        return p.columns.map((c) => c.archived.open);
      case "flat":
        return [p.archived.open];
      case "columns":
        return p.columns.flatMap((c) => (c.archived ? [c.archived.open] : []));
      case "list":
        return [p.archived.open];
    }
  };
  if (!model.sections) return part(model.whole);
  return model.sections.flatMap((s) => [...(s.head ? [s.head.open] : []), ...s.lanes.flatMap((lane) => [lane.open, ...part(lane.part)])]);
}
