// ⌘K の「設定」のピルの行の計算: アプリの設定の節と項目・プロジェクトの設定の節と項目（ツールバーのプロジェクトのものは打てば出し、
// ほかのプロジェクトのものは最近開いたものにだけ出す。共通は共通に出す節と項目だけ）。行の印と開き方は settingsPaletteSource.tsx。
// 使える節と項目の絞り方と項目の行に添える文は AI の探すツールと同じ（@shared/settings/settingsNames。置き場の呼び名だけが違う）
import { sectionOfItem, settingsItemHint, usableSettings, type SettingsItemName, type SettingsSectionName } from "@shared/settings/settingsNames";
import type { RecentRef } from "@/features/palette/ui";
import { settingsItemRecentRef, settingsSectionRecentRef } from "./recentRefs";

/** 行の材料（節と項目は order の順。プロジェクトは名前と共通かだけ） */
export interface SettingsRowsInput {
  sections: readonly SettingsSectionName[];
  items: readonly SettingsItemName[];
  projects: readonly { id: number; name: string; common: boolean }[];
  /** 打てば出すプロジェクト（ツールバーのプロジェクト。なければ undefined） */
  projectId: number | undefined;
}

/** ⌘K の「設定」の 1 行（section は入る節で、行の印もこの節のもの。item は項目の行の項目の id で、節の行は null） */
export interface SettingsRow {
  key: string;
  label: string;
  words: readonly string[];
  hint: string;
  section: string;
  item: string | null;
  /** プロジェクトの設定ならそのプロジェクト（アプリの設定は null） */
  projectId: number | null;
  recent: RecentRef;
}

/** ⌘K の「設定」の行: 打てば出す行と、最近開いたものにだけ出す行 */
export interface SettingsRows {
  items: SettingsRow[];
  recentRows: SettingsRow[];
}

/** 行の右の薄い文の頭（アプリの設定は「設定」、プロジェクトの設定はダイアログの名前と同じく「〇〇 の設定」・共通は「共通の設定」） */
const placeOf = (project: { name: string; common: boolean } | null): string => (project === null ? "設定" : project.common ? "共通の設定" : `${project.name} の設定`);

/**
 * 1 つの設定（アプリ・1 つのプロジェクト）で使える節と項目の行（項目の右には入っている節の名前を添える）。
 * names は 1 つの scope の節と項目で、使えるものは usableSettings が絞る（common はそのプロジェクトが共通か。アプリの設定は false）
 */
function rowsOf(names: { sections: readonly SettingsSectionName[]; items: readonly SettingsItemName[] }, project: { id: number; name: string; common: boolean } | null): SettingsRow[] {
  const place = placeOf(project);
  const projectId = project?.id ?? null;
  const scopeKey = projectId === null ? "app" : `project-${projectId}`;
  const { sections, items } = usableSettings(names, project?.common ?? false);
  const rows: SettingsRow[] = [];
  for (const s of sections) {
    rows.push({ key: `settings-${scopeKey}-${s.id}`, label: s.label, words: s.words, hint: place, section: s.id, item: null, projectId, recent: settingsSectionRecentRef(s.id, projectId) });
  }
  for (const i of items) {
    const section = sectionOfItem(sections, i);
    if (!section) continue;
    rows.push({ key: `settings-${scopeKey}-item-${i.id}`, label: i.label, words: i.words, hint: settingsItemHint(place, section.label), section: section.id, item: i.id, projectId, recent: settingsItemRecentRef(i.id, projectId) });
  }
  return rows;
}

/**
 * ⌘K の「設定」の行（並べ直すのは ⌘K）: 打てば出すのはアプリの設定 → ツールバーのプロジェクトの設定、
 * 最近開いたものにだけ出すのはほかのプロジェクトの設定（プロジェクトの順）
 */
export function settingsRows({ sections, items, projects, projectId }: SettingsRowsInput): SettingsRows {
  const ofScope = (scope: string) => ({ sections: sections.filter((s) => s.scope === scope), items: items.filter((i) => i.scope === scope) });
  const project = ofScope("project");
  const projectRows = (p: SettingsRowsInput["projects"][number]) => rowsOf(project, p);
  return {
    items: [...rowsOf(ofScope("app"), null), ...projects.filter((p) => p.id === projectId).flatMap(projectRows)],
    recentRows: projects.filter((p) => p.id !== projectId).flatMap(projectRows),
  };
}
