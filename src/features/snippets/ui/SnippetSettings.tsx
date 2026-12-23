import { SnippetRowField } from "./SnippetRowField";
import { SnippetManager } from "./SnippetManager";
import { useIsCommonProject } from "@/features/projects/ui";
import { SettingsMark } from "@/features/settings/ui";
import { SNIPPET_LIST_ITEM_NAMES } from "@shared/snippets/settingsNames";

/**
 * 設定の「定型文」（projectId なし: すべての定型文）と、プロジェクト・共通の設定の「定型文」（そこで使うもの）。
 * アプリの設定では、いちばん上に定型文の列を表示するかの切り替え（SnippetRowField）。
 * 定型文の列の「定型文を管理」と同じ一覧（1 つの一覧で、範囲は すべてのプロジェクトか、選んだプロジェクト・グループ）。圧縮前指示・圧縮後指示は別の項目（CompactPromptSettings）
 */
export function SnippetSettings({ projectId = null }: { projectId?: number | null }) {
  const common = useIsCommonProject(projectId ?? 0);
  const scope = projectId === null ? "app" : "project";
  return (
    <section className="section">
      <h2>定型文</h2>
      <p className="muted small">
        {projectId === null
          ? "チャット欄の中の定型文の列に並べる、よく送る指示です。範囲を「すべてのプロジェクト」にしたものはどのプロジェクトと共通のチャットで、「選んだプロジェクト」にしたものはチェックしたプロジェクト（「共通」は共通のチャット）と、チェックしたグループに入っているプロジェクトのチャットで使えます。"
          : `${common ? "共通のチャット" : "このプロジェクトのチャット"}欄の中の定型文の列に並べる定型文です。「すべてのプロジェクト」のものと、ほかのプロジェクトも選んだものは${common ? "プロジェクトのチャット" : "ほかのプロジェクトや共通のチャット"}でも使えます（ここで直すと、どこでも変わります）。すべての定型文はアプリの設定の「定型文」で見られます。`}
      </p>
      {projectId === null && (
        <div className="form">
          <SnippetRowField />
        </div>
      )}
      {/* 目印はここ（設定の中）で付ける（一覧の部品は定型文の列の「定型文を管理」のダイアログと同じ） */}
      <SettingsMark id={SNIPPET_LIST_ITEM_NAMES[scope].id}>
        <SnippetManager projectId={projectId} />
      </SettingsMark>
    </section>
  );
}
