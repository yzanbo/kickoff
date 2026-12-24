// ⌘K の「設定」のピル（名前の仲間）の行: アプリの設定の節と項目・このウィンドウのプロジェクト（本体はツールバーのプロジェクト）の設定の節と項目（行の計算は settingsRowsModel.ts）。
// ↵ で設定（プロジェクトの設定なら、そのプロジェクトの設定）をその節で開き、項目の行はその項目までスクロールして少し光らせる。別ウィンドウには開かない
import { isCommonProject } from "@shared/projects/kinds";
import { EMPTY_ROWS, type PaletteItem, type PaletteRows } from "@/features/palette/ui";
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { ProjectMark } from "./ProjectMark";
import { openSettingsAt } from "./settings/openProjectSettings";
import { settingsRows, type SettingsRow } from "./settingsRowsModel";
import { useProjects } from "./stores/projects";
import { useWindowProjectId } from "./toolPanel/toolBarViews";

/** 行を選んだときに開く（項目の行はその項目を見せる） */
const openRow = ({ projectId, section, item }: SettingsRow): void => openSettingsAt(projectId, section, item);

export function useSettingsItems(enabled: boolean): PaletteRows {
  // hook の値は受けてから並べる（hook を関数の引数の中で呼ぶと React Compiler が行を覚えず、描くたびに新しい行を返して ⌘K が描き直しを繰り返す）
  const { projects, projectsById } = useProjects();
  const projectId = useWindowProjectId();
  if (!enabled) return EMPTY_ROWS;
  const sections = settingsSections.items();
  const named = projects.map((p) => ({ id: p.id, name: p.name, common: isCommonProject(p) }));
  const rows = settingsRows({ sections, items: settingsItems.items(), projects: named, projectId });
  const itemOf = (row: SettingsRow): PaletteItem => {
    // 印は入っている節のアイコン（項目の行も節と同じ）
    const Icon = sections.find((s) => s.scope === (row.projectId === null ? "app" : "project") && s.id === row.section)?.icon;
    const project = row.projectId === null ? undefined : projectsById.get(row.projectId);
    return {
      key: row.key,
      label: row.label,
      text: row.label,
      aliases: row.words,
      hint: row.hint,
      ...(project ? { hintMark: <ProjectMark project={project} /> } : {}),
      icon: Icon ? <Icon size={15} /> : null,
      recent: row.recent,
      keys: null,
      overDialog: true,
      run: () => openRow(row),
    };
  };
  return { items: rows.items.map(itemOf), recentRows: rows.recentRows.map(itemOf) };
}
