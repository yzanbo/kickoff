import { SquarePen } from "lucide-react";
import { KeyHint, useCommandKeys, withKey } from "@/foundation/ui/commands";
import { NewChatPlaceBadges, useNewChatPlace } from "@/features/chat/ui";
import { useProjects } from "@/features/projects/ui";

/**
 * サイドバーの上の「新しいチャット」（⌘N と同じ）。押したらいまどんなチャットができるかが分かるよう、
 * 右クリックのメニューの「新しいチャット」と同じグループのバッジと作業場所のバッジを添える
 * （⌘N は開いているプロジェクト（なければサイドバーで選んでいるもの）で、グループなし・本体で始めるので、バッジは「No Group」「本体」。
 * 乗せたときの説明にはプロジェクトの名前も出す）。プロジェクトがひとつもなければバッジを出さない
 */
export function NewChatButton({ projectId, onClick }: { projectId: number | undefined; onClick: () => void }) {
  const keys = useCommandKeys("chat.new");
  if (projectId === undefined) {
    return (
      <button className="nav-row" onClick={onClick} title={withKey("新しいチャット", keys)}>
        <SquarePen size={15} /> 新しいチャット <KeyHint command="chat.new" />
      </button>
    );
  }
  return <NewChatButtonWithPlace projectId={projectId} onClick={onClick} />;
}

function NewChatButtonWithPlace({ projectId, onClick }: { projectId: number; onClick: () => void }) {
  const { projectName } = useProjects();
  const info = useNewChatPlace({ projectId });
  const name = projectName(projectId);
  const keys = useCommandKeys("chat.new");
  const title = withKey(`${name ? `プロジェクト「${name}」の` : ""}グループ「${info.groupName}」・作業場所「${info.whereText}」で、新しいチャットを始める`, keys);
  return (
    <button className="nav-row new-chat-row" onClick={onClick} title={title}>
      <SquarePen size={15} /> 新しいチャット
      <NewChatPlaceBadges place={info} />
      <KeyHint command="chat.new" />
    </button>
  );
}
