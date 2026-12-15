// tasks がプロジェクトの画面の表（projectViews）に出す画面の中身: 一覧と 1 件の画面を同じ欄で切り替える
import { useEffect, useEffectEvent, useState } from "react";
import type { ProjectViewContext } from "@/features/projects/ui";
import { useOpenedHere } from "@/features/palette/ui";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { choose, reportFailure } from "@/foundation/ui/kit/ask";
import { tasksApi } from "./api";
import { createStepDrafts } from "./detail/stepDrafts";
import { TaskDetailView } from "./detail/TaskDetailView";
import { TaskList } from "./list/TaskList";
import { storage } from "./storage";
import { putTaskDetail } from "./stores";
import { followConfirmCopy, runTaskFollowIntent } from "./taskFollowModel";
import type { TaskNav } from "./taskNav";
import { taskRecentRef } from "./taskRecent";
import { useTaskChatFollow } from "./useTaskChatFollow";

/** 開いている 1 件は、チャットの右の欄ならチャットごと、画面だけの別ウィンドウ・ほか（ツールパネルとその別ウィンドウ）はプロジェクトごとに別に覚える */
const openSettingOf = ({ place, chatId, project, windowed }: ProjectViewContext) =>
  place === "chatSide" && chatId !== undefined ? storage.settings.chatOpen(chatId) : windowed ? storage.settings.windowOpen(project.id) : storage.settings.panelOpen(project.id);

const failedStepSave = reportFailure("ステップを変えられませんでした");

export function TasksViewPage(props: ProjectViewContext) {
  const [open, setOpen] = useSetting(openSettingOf(props));
  // タスク詳細ごとのステップ追加欄の書きかけを保持（プロジェクト・番号が変わったら新しく作る）
  const detailKey = `${props.project.id}:${open}`;
  const [draftsBox, setDraftsBox] = useState(() => ({ key: detailKey, controller: createStepDrafts() }));
  let stepDrafts = draftsBox.controller;
  if (draftsBox.key !== detailKey) {
    stepDrafts = createStepDrafts();
    setDraftsBox({ key: detailKey, controller: stepDrafts });
  }

  const { cancelFollow } = useTaskChatFollow({
    enabled: props.place === "toolPanel" && !props.windowed,
    visible: props.visible !== false,
    projectId: props.project.id,
    open,
    switchTo: setOpen,
    onIntent: (intent, signal, isValid) =>
      runTaskFollowIntent(intent, signal, {
        isValid,
        hasUnsavedDrafts: () => stepDrafts.hasUnsavedDrafts(),
        hasInFlight: () => stepDrafts.hasInFlight(),
        confirm: async (target, confirmSignal) => {
          const copy = followConfirmCopy(target);
          const picked = await choose({
            ...copy,
            choices: [
              { value: "discard", label: "保存せずに切り替える" },
              { value: "save", label: "保存して切り替える", primary: true },
            ],
            signal: confirmSignal,
          });
          return picked?.value ?? null;
        },
        saveDrafts: () =>
          stepDrafts.saveAll(
            async (kind, text) => {
              try {
                const next = await tasksApi("POST /api/projects/:projectId/tasks/:number/steps", {
                  params: { projectId: intent.projectId, number: intent.fromTask },
                  body: { text, kind },
                });
                putTaskDetail(intent.projectId, next);
                return true;
              } catch (e: unknown) {
                void failedStepSave(e);
                return false;
              }
            },
            { shouldContinue: () => !signal.aborted && isValid() },
          ),
        waitInFlight: () => stepDrafts.waitInFlight(),
        discardDrafts: () => stepDrafts.discardAll(),
        switchTo: setOpen,
      }),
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
  // 番号・プロジェクトが替わったら作り直す（書きかけのステップ・開いたメニューを前のタスクに残さない）
  return open > 0 ? <TaskDetailView key={detailKey} nav={nav} number={open} stepDrafts={stepDrafts} /> : <TaskList key={props.project.id} nav={nav} />;
}
