import { CompactPromptForm } from "./CompactPromptForm";
import { SettingsMark } from "@/features/settings/ui";
import { POST_COMPACT_PROMPT_ITEM_NAMES, PRE_COMPACT_PROMPT_ITEM_NAMES } from "@shared/compact/settingsNames";

/**
 * 設定の「圧縮前・圧縮後指示」（projectId なし: すべてのプロジェクトで送る指示）と、プロジェクトの設定の「圧縮前・圧縮後指示」（そのプロジェクトの指示）。
 * 定型文（チャット欄の定型文の列に並べる、自分で送る指示）とは項目を分ける（こちらは圧縮の前後に自動で送る指示）
 */
export function CompactPromptSettings({ projectId = null }: { projectId?: number | null }) {
  const scope = projectId === null ? "app" : "project";
  return (
    <>
      <SettingsMark id={PRE_COMPACT_PROMPT_ITEM_NAMES[scope].id}>
        <CompactPromptForm kind="pre" projectId={projectId} />
      </SettingsMark>
      <SettingsMark id={POST_COMPACT_PROMPT_ITEM_NAMES[scope].id}>
        <CompactPromptForm kind="post" projectId={projectId} />
      </SettingsMark>
    </>
  );
}
