// ファイルのタブの種類: プロジェクトの「ファイル」「検索」「変更」の画面の右のファイル（projectFile）。ui/contributes.ts が panelTabs に入れる
import { FileText } from "lucide-react";
import { baseName } from "@/foundation/ui/lib/format";
import { defineTabKind } from "@/features/panel/ui";
import { FileTabLead } from "./FileTabLead";
import { ProjectFileFace, ProjectFilePage, type ProjectFileTabData } from "./fileTabPages";
import { confirmCloseFileTab, inTab } from "./fileTabs";

export const projectFileTabKind = defineTabKind<ProjectFileTabData>({
  id: "projectFile",
  icon: FileText,
  Lead: FileTabLead,
  // 差分のタブは、同じファイルの中身のタブと見分ける（VS Code の「(Working Tree)」「(Index)」と同じ）
  label: (t) => `${baseName(t.path)}${t.staged === undefined || t.line !== undefined ? "" : t.staged ? "（ステージ済み）" : "（変更）"}`,
  hint: (t) => (t.line ? `${t.path}（${t.line} 行目）` : t.path),
  projectOf: (t) => t.projectId,
  // 見ていないタブのファイルまで読み込まない
  createWhen: "shown",
  // 保存していない書きかけがあれば保存するかを聞く
  confirmClose: (t, panel) => confirmCloseFileTab(panel, t.key),
  unsavedIn: (t, panel) => inTab(panel, t.key),
  Face: ProjectFileFace,
  Page: ProjectFilePage,
});
