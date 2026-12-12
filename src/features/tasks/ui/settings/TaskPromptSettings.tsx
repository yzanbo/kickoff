import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { useTaskPrompts } from "@/features/tasks/ui/stores";
import { SettingsMark } from "@/features/settings/ui";
import { TaskPromptForm } from "./TaskPromptForm";
import { TASK_PROMPT_ITEM_NAMES } from "@shared/tasks/settingsNames";

/** 種類ごとの欄（届くまでは出さない。読めなければ理由） */
function TaskPromptList({ projectId }: { projectId: number }) {
  const { data, error } = useTaskPrompts(projectId);
  return (
    <>
      <ErrorText message={error} />
      {data?.map((prompt) => (
        <SettingsMark key={prompt.kind} id={TASK_PROMPT_ITEM_NAMES[prompt.kind].id}>
          <TaskPromptForm projectId={projectId} prompt={prompt} />
        </SettingsMark>
      ))}
    </>
  );
}

/** プロジェクト（共通も）の設定の「タスクの頼み方」: 調べる・実行する・続けるのボタンで送る文のもと（プロジェクトの節なので、いつも projectId がある） */
export function TaskPromptSettings({ projectId }: { projectId?: number }) {
  return projectId === undefined ? null : <TaskPromptList projectId={projectId} />;
}
