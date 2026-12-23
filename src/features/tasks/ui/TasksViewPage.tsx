// tasks がプロジェクトの画面の表（projectViews）に出す画面の中身: 一覧と 1 件の画面を同じ欄で切り替える
import { useEffect, useEffectEvent } from "react";
import type { ProjectViewContext } from "@/features/projects/ui";
import { useOpenedHere } from "@/features/palette/ui";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { TaskDetailView } from "./detail/TaskDetailView";
import { TaskList } from "./list/TaskList";
import { storage } from "./storage";
import type { TaskNav } from "./taskNav";
import { taskRecentRef } from "./taskRecent";
import { useTaskChatFollow } from "./useTaskChatFollow";

/** 開いている 1 件は、画面だけの別ウィンドウとそれ以外（ツールパネルとその別ウィンドウ）でプロジェクトごとに別に覚える */
const openSettingOf = ({ project, windowed }: ProjectViewContext) =>
  windowed ? storage.settings.windowOpen(project.id) : storage.settings.panelOpen(project.id);

export function TasksViewPage(props: ProjectViewContext) {
  const [open, setOpen] = useSetting(openSettingOf(props));
  const detailKey = `${props.project.id}:${open}`;
  const { cancelFollow } = useTaskChatFollow({
    enabled: props.place === "toolPanel" && !props.windowed,
    visible: props.visible !== false,
    projectId: props.project.id,
    open,
    switchTo: setOpen,
  });

  // ⌘K などから頼まれた 1 件を開く（1 回だけ。受けたら頼みを片付ける）
  const requested = props.request?.kind === "task" ? props.request.number : null;
  const take = useEffectEvent((number: number) => {
    cancelFollow();
    setOpen(number);
    props.takeRequest?.();
  });
  useEffect(() => {
    if (requested !== null) take(requested);
  }, [requested]);
  // 見せている 1 件は ⌘K の「いま見ているもの」にして、開いたことを覚える（閉じたツールパネル・裏のタブの中は数えない）
  useOpenedHere(props.visible !== false && open > 0 ? taskRecentRef(props.project.id, open) : null);
  const nav: TaskNav = {
    projectId: props.project.id,
    openTask: (number) => {
      cancelFollow();
      setOpen(number);
    },
    back: () => {
      cancelFollow();
      setOpen(0);
    },
  };
  // 番号・プロジェクトが替わったら作り直す（開いたメニューを前のタスクに残さない）
  return open > 0 ? <TaskDetailView key={detailKey} nav={nav} number={open} visible={props.visible !== false} /> : <TaskList key={props.project.id} nav={nav} windowed={props.windowed === true} visible={props.visible !== false} />;
}
