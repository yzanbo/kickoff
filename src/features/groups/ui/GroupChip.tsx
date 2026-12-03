import { Folder } from "lucide-react";
import type { CSSProperties } from "react";
import { useGroup } from "@/features/groups/ui/stores/groups";

/**
 * どのグループのチャットかのチップ（グループの色。タブの名前の後ろのバッジ・グループ別のまとまりのチップと同じ色 --hue。形はブランチの印と同じ小さなピル）。
 * チャットの見出しとサイドバーの行（2 行のとき）で使う。グループなし・読み込み中・もうないグループは出さない
 */
export function GroupChip({ chat }: { chat: { project_id: number; group_id: number | null } }) {
  const group = useGroup(chat.project_id, chat.group_id);
  if (!group) return null;
  return (
    <span className="chat-group-chip tag" data-look="outline" style={{ "--hue": group.hue } as CSSProperties} title={`グループ「${group.name}」のチャット`}>
      <Folder size={11} aria-hidden />
      <span className="chip-name">{group.name}</span>
    </span>
  );
}
