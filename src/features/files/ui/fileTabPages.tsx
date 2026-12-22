// ファイルのタブの中身と見た目（種類の項目は fileTabKinds.ts）
import { type PanelTab, type TabFaceProps, type TabPageProps } from "@/features/panel/ui";
import { ProjectFileFrame } from "./ProjectFileFrame";
import { ProjectFileTab } from "./ProjectFileTab";
import { useFileTabDirty } from "./fileTabs";

export type ProjectFileTabData = Extract<PanelTab, { kind: "projectFile" }>;

/**
 * プロジェクトの「ファイル」「検索」「変更」の画面の右では、中身が使う作業場所・Git の状態を画面（EditorTab）が渡す。
 * 自分の作業場所を持つタブ（worktree）は、画面に頼らずタブごとに用意する
 */
export const ProjectFilePage = ({ tab: t, panel, visible }: TabPageProps<ProjectFileTabData>) => {
  const file = <ProjectFileTab tab={t} panelKey={panel.key} />;
  if (t.worktree === undefined) return file;
  return (
    <ProjectFileFrame projectId={t.projectId} worktree={t.worktree} visible={visible}>
      {file}
    </ProjectFileFrame>
  );
};

/** 保存していない変更があれば × の代わりに「●」（乗せると ×。VS Code と同じ） */
export function ProjectFileFace({ tab, panel, base, render }: TabFaceProps<ProjectFileTabData>) {
  const dirty = useFileTabDirty(panel.key, tab.key);
  return render({ dirty, closeLabel: dirty ? `${base.label} のタブを閉じる（保存していない変更があります）` : undefined });
}
