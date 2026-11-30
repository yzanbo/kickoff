import { COMPACT_PROMPT_FIELDS, compactPromptFor, type CompactPromptKind } from "@shared/chat/prompts";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useSavedDraft } from "@/foundation/ui/hooks/useSavedDraft";
import { storage } from "./storage";
import { addProject, useProjects, projectsApi } from "@/features/projects/ui";
import { saveSettings, useAppSettings } from "@/foundation/ui/settings/appSettings";
import { savedCompactPrompt } from "./compactPromptKinds";

/**
 * 圧縮前指示・圧縮後指示の書きかけと保存（projectId なしならアプリの設定のすべてのプロジェクトの指示、番号ならそのプロジェクトの指示）。
 * 設定の「圧縮前・圧縮後指示」の欄（CompactPromptForm）とチャット欄のメーターの詳細（CompactPromptEditor）で同じもの。
 * 書きかけは種類と範囲ごとに残し（欄が外れても・開き直しても戻す。戻したときは unsaved）、保存した・保存した文に戻したら消す。
 * 空にすると null で保存する（送らない）。submit は save.run に渡す保存の中身。
 * オン / オフ（enabled）は文と別に、切り替えたらすぐ保存する（setEnabled。オフでも文は残し、送らないだけ）
 */
export function useCompactPrompt(kind: CompactPromptKind, projectId: number | null) {
  const settings = useAppSettings().data;
  const { projectsById } = useProjects();
  const { text: saved, enabled } = savedCompactPrompt(kind, settings, projectId === null ? undefined : projectsById.get(projectId), projectId);
  const setting = storage.settings.promptDraft(compactDraftKey(kind, projectId));
  const { text: draft, setText: setDraft, unsaved, discard } = useSavedDraft(setting, saved ?? "");
  const save = useAction<"save">();
  const next = draft.trim() || null;
  const fields = COMPACT_PROMPT_FIELDS[kind];

  const update = async (patch: Record<string, string | boolean | null>) => {
    // 保存の応答は知らせを待たずに店へ入れる（入れないと、知らせが届くまで保存した文が「書きかけ」のまま残る）
    if (projectId !== null) addProject(await projectsApi.updateProject(projectId, patch));
    else await saveSettings(patch);
  };
  // 保存したら書きかけを消す（前後の空白を除いて保存するので、保存した値と同じにならないことがある）
  const submit = async () => {
    await update({ [fields.text]: next });
    discard();
  };
  const setEnabled = (value: boolean) => void save.run("save", () => update({ [fields.enabled]: value }), { done: "保存しました" });

  return { saved, enabled, setEnabled, draft, setDraft, dirty: next !== saved, save, submit, unsaved, discard, memoryKey: setting.key };
}

/** 書きかけのキー（範囲と種類。すべてのプロジェクトは all。プロジェクトを頭に置き、消したときに片付ける） */
const compactDraftKey = (kind: CompactPromptKind, projectId: number | null): string => `${projectId ?? "all"}:${kind}`;

/** そのプロジェクトのチャットに送る指示（オンの分を、設定のすべてのプロジェクトの指示 → プロジェクトの指示の順につないだもの。コアの送る文と同じ。なければ null） */
export function useSentCompactPrompt(kind: CompactPromptKind, projectId: number): string | null {
  const settings = useAppSettings().data;
  const { projectsById } = useProjects();
  return compactPromptFor(kind, settings, projectsById.get(projectId));
}
