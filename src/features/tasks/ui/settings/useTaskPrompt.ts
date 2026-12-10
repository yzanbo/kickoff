import type { TaskPrompt } from "@shared/tasks/prompts";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useSavedDraft } from "@/foundation/ui/hooks/useSavedDraft";
import { tasksApi } from "@/features/tasks/ui/api";
import { storage } from "@/features/tasks/ui/storage";
import { putTaskPrompts } from "@/features/tasks/ui/stores";

/**
 * ⚙ の「タスクの頼み方」の 1 つの書きかけと保存。書きかけはプロジェクトと種類ごとに残し（欄が外れても・開き直しても戻す。戻したときは unsaved）、
 * 保存した・既定に戻したら消す。空にして保存すると既定に戻る（コアが null と同じに扱う）
 */
export function useTaskPrompt(projectId: number, prompt: TaskPrompt) {
  const setting = storage.settings.promptDraft(`${projectId}:${prompt.kind}`);
  const { text: draft, setText: setDraft, unsaved, discard } = useSavedDraft(setting, prompt.text);
  const save = useAction<"save">();
  // 応答は知らせを待たずに店へ入れる（入れないと、知らせが届くまで保存した文が「書きかけ」のまま残る）
  const put = async (text: string | null) => {
    putTaskPrompts(projectId, await tasksApi("PUT /api/projects/:projectId/task-prompts/:kind", { params: { projectId, kind: prompt.kind }, body: { text } }));
    discard();
  };
  return {
    draft,
    setDraft,
    // 前後の空白を除いて保存するので、除いたもので比べる
    dirty: draft.trim() !== prompt.text,
    save,
    submit: () => put(draft.trim() || null),
    reset: () => put(null),
    unsaved,
    discard,
    memoryKey: setting.key,
  };
}
