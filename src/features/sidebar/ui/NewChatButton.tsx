import { SquarePen } from "lucide-react";
import { KeyHint, useCommandShortcut } from "@/foundation/ui/commands";
import { NewChatPlaceBadges, useNewChatPlace } from "@/features/chat/ui";
import { useProjects } from "@/features/projects/ui";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "./storage";

/** 新しいチャットの項目（chatPanel が一覧に入れる。行の中のバッジと読み上げに、いまのキーを出す） */
const NEW_CHAT_COMMAND = "chat.new";

/**
 * サイドバーの上の「新しいチャット」（⌘N と同じ）。押したらいまどんなチャットができるかが分かるよう、
 * 右クリックのメニューの「新しいチャット」と同じグループのバッジと作業場所のバッジを添える
 * （⌘N は開いているプロジェクト（なければサイドバーで選んでいるもの）で、グループなし・本体で始めるので、バッジは「No Group」「本体」。
 * 乗せたときの説明にはプロジェクトの名前も出す）。プロジェクトがひとつもなければバッジを出さない。
 * キーは行の中のバッジで見せているので、読み上げの aria-keyshortcuts にだけ添える
 */
export function NewChatButton({ projectId, onClick }: { projectId: number | undefined; onClick: () => void }) {
  const keys = useCommandShortcut(NEW_CHAT_COMMAND)?.aria ?? undefined;
  // 隠すのは行だけ（⌘N の受け手は chatPanel の項目なので、隠してもキーは効く）
  const [shown] = useSetting(storage.settings.newChatShown);
  if (!shown) return null;
  if (projectId === undefined) {
    return (
      <button className="nav-row" aria-keyshortcuts={keys} onClick={onClick}>
        <SquarePen size={15} /> 新しいチャット <KeyHint command={NEW_CHAT_COMMAND} />
      </button>
    );
  }
  return <NewChatButtonWithPlace projectId={projectId} onClick={onClick} />;
}

function NewChatButtonWithPlace({ projectId, onClick }: { projectId: number; onClick: () => void }) {
  const { projectName } = useProjects();
  const info = useNewChatPlace({ projectId });
  const name = projectName(projectId);
  const keys = useCommandShortcut(NEW_CHAT_COMMAND)?.aria ?? undefined;
  const tip = `${name ? `プロジェクト「${name}」の` : ""}グループ「${info.groupName}」・作業場所「${info.whereText}」で、新しいチャットを始める`;
  return (
    <button className="nav-row new-chat-row" data-tip={tip} aria-keyshortcuts={keys} onClick={onClick}>
      <SquarePen size={15} /> 新しいチャット
      <NewChatPlaceBadges place={info} />
      <KeyHint command={NEW_CHAT_COMMAND} />
    </button>
  );
}
