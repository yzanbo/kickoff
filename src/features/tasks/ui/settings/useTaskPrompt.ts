import { stalePromptWordsOf, type TaskPrompt, type TaskPromptKind } from "@shared/tasks/prompts";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useSavedDraft } from "@/foundation/ui/hooks/useSavedDraft";
import { tasksApi } from "@/features/tasks/ui/api";
import { storage } from "@/features/tasks/ui/storage";
import { putTaskPrompts } from "@/features/tasks/ui/stores";

/** 頼み方を保存する（null は既定に戻す）。応答は知らせを待たずに店へ入れる（入れないと、知らせが届くまで保存した文が「書きかけ」のまま残る） */
export async function putTaskPrompt(projectId: number, kind: TaskPromptKind, text: string | null): Promise<void> {
  putTaskPrompts(projectId, await tasksApi("PUT /api/projects/:projectId/task-prompts/:kind", { params: { projectId, kind }, body: { text } }));
}

/**
 * ⚙ の「タスクの頼み方」の 1 つの書きかけと保存。書きかけはプロジェクトと種類ごとに残し（欄が外れても・開き直しても戻す。戻したときは unsaved）、
 * 保存した・既定に戻したら消す。空にして保存すると既定に戻る（コアが null と同じに扱う）
 */
export function useTaskPrompt(projectId: number, prompt: TaskPrompt) {
  const setting = storage.settings.promptDraft(`${projectId}:${prompt.kind}`);
  const { text: draft, setText: setDraft, unsaved, discard } = useSavedDraft(setting, prompt.text);
  const save = useAction<"save">();
  const put = async (text: string | null) => {
    await putTaskPrompt(projectId, prompt.kind, text);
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

/**
 * 頼むボタン・直すボタンのポップオーバーの、いまの Kickoff にない言葉（text は送る文。stalePromptWordsOf）と［既定に戻す］。戻すと ⚙ の頼み方も既定にし、
 * ポップオーバーで直した文を捨てて既定の文を出し直す（discardEdit。保存した文が古いままだと、次に開いたときもまた古い文になるため）
 */
export function useStalePrompt(projectId: number, kind: TaskPromptKind, text: string, discardEdit: () => void) {
  const action = useAction<"reset">();
  return {
    words: stalePromptWordsOf(text),
    resetting: action.busy !== null,
    error: action.error,
    reset: () =>
      void action.run("reset", async () => {
        await putTaskPrompt(projectId, kind, null);
        discardEdit();
      }),
  };
}

export type StalePromptState = ReturnType<typeof useStalePrompt>;
