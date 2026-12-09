// tasks がプロジェクトの画面の表（projectViews）に出す画面の中身: 一覧と 1 件の画面を同じ欄で切り替える
import type { ProjectViewContext } from "@/features/projects/ui";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { TaskDetailView } from "./detail/TaskDetailView";
import { TaskList } from "./list/TaskList";
import { storage } from "./storage";
import type { TaskNav } from "./taskNav";

/** 開いている 1 件は、チャットの右の欄ならチャットごと、ほか（ツールパネルとその別ウィンドウ）はプロジェクトごとに覚える */
const openSettingOf = ({ place, chatId, project }: ProjectViewContext) =>
  place === "chatSide" && chatId !== undefined ? storage.settings.chatOpen(chatId) : storage.settings.panelOpen(project.id);

export function TasksViewPage(props: ProjectViewContext) {
  const [open, setOpen] = useSetting(openSettingOf(props));
  const nav: TaskNav = {
    projectId: props.project.id,
    fromChatId: props.place === "chatSide" ? (props.chatId ?? null) : null,
    openTask: setOpen,
    back: () => setOpen(0),
  };
  // 番号・プロジェクトが替わったら作り直す（書きかけのステップ・開いたメニューを前のタスクに残さない）
  return open > 0 ? <TaskDetailView key={`${props.project.id}:${open}`} nav={nav} number={open} /> : <TaskList key={props.project.id} nav={nav} />;
}
