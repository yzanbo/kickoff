import { ChevronRight, ClipboardList, X } from "lucide-react";
import { FILE_CHAT_NOTE } from "@shared/chat/chatTask";
import type { TaskSummary } from "@shared/tasks/types";
import { useSubmenu } from "@/foundation/ui/kit/MenuFlyout";
import { MenuItem } from "@/foundation/ui/kit/PopupMenu";
import type { ChatMenuActionProps } from "@/features/chatList/ui";
import { linkChatToTask, unlinkChatFromTask } from "@/features/tasks/ui/chatLinkActions";
import { linkItemOf, unlinkOf } from "@/features/tasks/ui/taskChatModel";
import { TaskPickFlyout } from "./TaskPickFlyout";

/**
 * チャットの右クリックのタスクの項目（chatList の拡張点 chatMenuActions に登録する。サイドバーの行・ボードのカードだけ。パネルのタブには出さない:
 * 開いているチャットはチャットの中で AI に頼んでつなぎ（link_chat）、タブの列を「タスク別」にまとめたときはドラッグでつなぐ）:
 * 「タスクにつなぐ…」（つながっていないとき）/「ほかのタスクにつなぎ替える…」（つながっているとき）は横にタスクの一覧を開き、選ぶと直につなぐ
 * （つなぎ替えは確かめてから。アーカイブしたチャットには出さない）。「タスクから外す」はつながっているときだけ（ファイルのチャットは押せず、理由を添える）。
 * 子チャットにはどれも出さない（親と同じタスクになるので、つなぐ・外すは親でする）。失敗はメニューと同じお知らせ（onError）に出す
 */
export function TaskChatMenuItems({ chat, place, onClose, onError }: ChatMenuActionProps) {
  const sub = useSubmenu();
  if (place === "tab") return null;
  const linked = chat.task;
  const item = linkItemOf(chat);
  const unlink = unlinkOf(chat);
  const pick = (task: TaskSummary) => {
    onClose();
    void linkChatToTask({ projectId: chat.project_id, number: task.number, name: task.name }, chat, onError);
  };
  return (
    <>
      {item !== null && (
        <>
          <button {...sub.trigger}>
            <ClipboardList size={14} /> {item === "relink" ? "ほかのタスクにつなぎ替える…" : "タスクにつなぐ…"}
            <ChevronRight size={14} className="menu-submenu-chevron" aria-hidden />
          </button>
          {sub.anchor && <TaskPickFlyout anchor={sub.anchor} projectId={chat.project_id} current={linked?.number ?? null} onPick={pick} onBack={sub.back} />}
        </>
      )}
      {linked && unlink !== null && (
        <MenuItem
          disabled={!unlink}
          title={unlink ? undefined : FILE_CHAT_NOTE}
          onSelect={() => void unlinkChatFromTask(chat.project_id, linked.number, chat, onError)}
        >
          <X size={14} /> タスクから外す
        </MenuItem>
      )}
    </>
  );
}
