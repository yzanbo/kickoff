import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { useIsCommonProject } from "@/features/projects/ui";
import { useTaskPrompts } from "@/features/tasks/ui/stores";
import { SettingsMark } from "@/features/settings/ui";
import { TaskBranchSettingsForm } from "./TaskBranchSettingsForm";
import { TaskPromptForm } from "./TaskPromptForm";
import { TASK_BRANCH_PREFIX_ITEM_NAME, TASK_PROMPT_ITEM_NAMES } from "@shared/tasks/settingsNames";

/** 種類ごとの欄（ブランチ名の接頭辞＋頼み方 5 種。共通プロジェクトではブランチ名の接頭辞を出さない） */
function TaskPromptList({ projectId }: { projectId: number }) {
  const common = useIsCommonProject(projectId);
  const { data, error } = useTaskPrompts(projectId);
  return (
    <>
      {!common && (
        <SettingsMark id={TASK_BRANCH_PREFIX_ITEM_NAME.id}>
          <TaskBranchSettingsForm projectId={projectId} />
        </SettingsMark>
      )}
      <ErrorText message={error} />
      {data?.map((prompt) => (
        <SettingsMark key={prompt.kind} id={TASK_PROMPT_ITEM_NAMES[prompt.kind].id}>
          <TaskPromptForm projectId={projectId} prompt={prompt} />
        </SettingsMark>
      ))}
    </>
  );
}

/** プロジェクト（共通も）の設定の「タスク」: ブランチ名の接頭辞と、1 件の画面の頼むボタンで送る文のもと（7 種の頼み方） */
export function TaskPromptSettings({ projectId }: { projectId?: number }) {
  return projectId === undefined ? null : <TaskPromptList projectId={projectId} />;
}
