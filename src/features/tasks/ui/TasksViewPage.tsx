// tasks がプロジェクトの画面の表（projectViews）に出す画面の中身: いつも出すタブの下で、一覧と 1 件の画面を切り替える
import "./TasksViewPage.css";
import { useEffect, useEffectEvent } from "react";
import type { ProjectViewContext } from "@/features/projects/ui";
import { MissingFolderNotice, useNoteList } from "@/features/notes/ui";
import { useOpenedHere } from "@/features/palette/ui";
import { TASK_ROOT } from "@shared/tasks/names";
import { PageVisible } from "@/foundation/ui/hooks/pageVisible";
import { useTabs } from "@/foundation/ui/kit/tabs/useTabs";
import { TaskDetailView } from "./detail/TaskDetailView";
import { TaskList } from "./list/TaskList";
import { TaskListMenu } from "./list/TaskListMenu";
import { TaskListTabs } from "./list/TaskListTabs";
import { LIST_TABS } from "./storedListTab";
import type { TaskNav } from "./taskNav";
import { taskRequestMove } from "./taskPaletteModel";
import { taskRecentRef } from "./taskRecent";
import { useTaskScreen } from "./useTaskScreen";

export function TasksViewPage(props: ProjectViewContext) {
  const projectId = props.project.id;
  const visible = props.visible !== false;
  const windowed = props.windowed === true;
  const s = useTaskScreen({ projectId, windowed, visible, follows: props.place === "toolPanel" && !windowed });
  const { open } = s;
  const detailShown = s.screen === "detail";

  // ⌘K などから頼まれた 1 件か一覧を開く（1 回だけ。受けたら頼みを片付ける）。同じ番号の頼みがもう一度来ても開き直すように、番号でなく頼みそのものを見る
  const { request } = props;
  const take = useEffectEvent((asked: NonNullable<typeof request>) => {
    const move = taskRequestMove(asked);
    if (move === null) return;
    if (move.to === "list") s.showList();
    else (move.to === "reveal" ? s.revealTask : s.openTask)(move.number);
    props.takeRequest?.();
  });
  useEffect(() => {
    if (request) take(request);
  }, [request]);
  // 見せている 1 件は ⌘K の「いま見ているもの」にして、開いたことを覚える（閉じたツールパネル・裏のタブの中・候補を見ている間は数えない）
  useOpenedHere(visible && detailShown ? taskRecentRef(projectId, open) : null);
  // タスクのフォルダが消えていれば知らせる
  const notes = useNoteList(projectId, visible);
  const nav: TaskNav = { projectId, openTask: s.openTask, back: s.back };
  // 検索の間は両方の結果を出すので、どちらのタブも選んでいない。矢印でピントを移しただけで検索をやめないように、選ぶのは押したときだけにする
  const tabs = useTabs({ keys: LIST_TABS, value: s.searching ? null : s.tab, onChange: s.pressTab, selectOnMove: !s.searching, label: "タスクの画面" });
  return (
    <div className="tasks-screen">
      <TaskListTabs s={s} tabs={tabs} />
      <MissingFolderNotice projectId={projectId} area="notes" list={notes.data} only={TASK_ROOT} />
      {/* 候補を見ている間も、1 件は外さずに隠しておく（保存されない書きかけとスクロールの位置を残すため。中で開いたままのメニューなどは、一覧の上に残さない）。番号・プロジェクトが替わったら作り直す（開いたメニューを前のタスクに残さない） */}
      {open > 0 && (
        <div className="tasks-screen-detail" {...(detailShown ? tabs.panelProps("tasks") : { hidden: true })}>
          <PageVisible visible={detailShown}>
            <TaskDetailView key={`${projectId}:${open}`} nav={nav} number={open} visible={visible && detailShown} />
          </PageVisible>
        </div>
      )}
      {!detailShown && <TaskList key={projectId} screen={s} panelProps={s.searching ? undefined : tabs.panelProps(s.tab)} />}
      <TaskListMenu s={s} />
    </div>
  );
}
