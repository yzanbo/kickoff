// ゴミ箱の行の描き方の拡張点: 種類の持ち主（file = trash・chat / session = chat・project = projects・worktree・branch = worktrees・ai_hidden_note = notes・reset_commits = git）が、行のアイコン・印と「誰が消したか」の欄を登録する
import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import type { TrashItem, TrashKind } from "@shared/trash/types";
import { definePoint } from "@/foundation/ui/points";

export interface TrashKindView {
  kind: TrashKind;
  icon(item: TrashItem): LucideIcon;
  /** 名前の後ろに添える印（種類が見分けにくいもの。「AI に見せないノート」） */
  badge?: string;
  /** 誰が消したかの欄（チャットの AI が消したものはいつもその AI。null なら出さない。省けば「あなた」） */
  By?: ComponentType<{ item: TrashItem }> | null;
  /** 消した時刻のあとに添える文（プロジェクトの「 に削除」） */
  trashedSuffix?: string;
  /**
   * 戻す頼みの間（このウィンドウで戻すとき。種類は分からないので、どの件でも呼ぶ。自分の件の知らせだけを見る）。返り値は戻し終えた・やめた・失敗したときに呼ぶ。
   * ワークツリーを外付けのディスクへ写し直す間の進み具合のトースト
   */
  whileRestoring?(item: { id: string; label: string }): () => void;
}

export const trashKinds = definePoint<TrashKindView>("trashKinds", { key: (v) => v.kind });

/** 種類の描き方（登録がなければ null） */
export const trashKindView = (kind: TrashKind): TrashKindView | null => trashKinds.items().find((v) => v.kind === kind) ?? null;
