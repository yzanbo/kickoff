import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { useTaskPrompts } from "@/features/tasks/ui/stores";
import { TaskPromptForm } from "./TaskPromptForm";

/** 種類ごとの欄（届くまでは出さない。読めなければ理由） */
function TaskPromptList({ projectId }: { projectId: number }) {
  const { data, error } = useTaskPrompts(projectId);
  return (
    <>
      <ErrorText message={error} />
      {data?.map((prompt) => (
        <TaskPromptForm key={prompt.kind} projectId={projectId} prompt={prompt} />
      ))}
    </>
  );
}

/** プロジェクト（共通も）の設定の「タスクの頼み方」: 調べる・実行する・続けるのボタンで送る文のもと（プロジェクトの節なので、いつも projectId がある） */
export function TaskPromptSettings({ projectId }: { projectId?: number }) {
  return projectId === undefined ? null : <TaskPromptList projectId={projectId} />;
}
