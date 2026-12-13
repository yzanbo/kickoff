// ⌘K のチャットの行の計算（純粋）
import type { ChatWorkplace } from "@/foundation/ui/workplace/workplace";

/**
 * 名前でない手がかり（行のチップで見えているもの。照合では名前より低い）: ワークツリーで動くチャットのブランチ名（作業場所のチップと同じ workplaceOf の名前）と、グループ名。
 * 本体のチャットのブランチ名は入れない（「main」でほとんどのチャットが当たってしまうため）
 */
export function chatSearchExtras(place: Pick<ChatWorkplace, "kind" | "name">, group: string | undefined): string[] | undefined {
  const extras = [...(place.kind !== "main" && place.name ? [place.name] : []), ...(group ? [group] : [])];
  return extras.length > 0 ? extras : undefined;
}
