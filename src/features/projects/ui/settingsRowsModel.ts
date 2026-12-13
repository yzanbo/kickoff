// ⌘K の「設定」のピルの行の計算: アプリの設定の節と項目・プロジェクトの設定の節と項目（ツールバーのプロジェクトのものは打てば出し、
// ほかのプロジェクトのものは最近開いたものにだけ出す。共通は共通に出す節と項目だけ）。行の印と開き方は settingsPaletteSource.tsx
import type { SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";
import type { RecentRef } from "@/features/palette/ui";
import { shownInCommon } from "@/features/settings/ui";
import { settingsItemRecentRef, settingsSectionRecentRef } from "./recentRefs";

type Section = SettingsSectionName & { common?: boolean };
type Item = SettingsItemName & { common?: boolean };

/** 行の材料（節と項目は order の順。プロジェクトは名前と共通かだけ） */
export interface SettingsRowsInput {
  sections: readonly Section[];
  items: readonly Item[];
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

/** 1 つの設定（アプリ・1 つのプロジェクト）の節と、その節に入る項目の行（項目の右には入っている節の名前を添える） */
function rowsOf(sections: readonly Section[], items: readonly Item[], project: { id: number; name: string; common: boolean } | null): SettingsRow[] {
  const place = placeOf(project);
  const projectId = project?.id ?? null;
  const scopeKey = projectId === null ? "app" : `project-${projectId}`;
  const rows: SettingsRow[] = [];
  for (const s of sections) {
    rows.push({ key: `settings-${scopeKey}-${s.id}`, label: s.label, words: s.words, hint: place, section: s.id, item: null, projectId, recent: settingsSectionRecentRef(s.id, projectId) });
  }
  for (const i of items) {
    const section = sections.find((s) => s.id === i.section);
    if (!section) continue;
    rows.push({ key: `settings-${scopeKey}-item-${i.id}`, label: i.label, words: i.words, hint: `${place}の「${section.label}」`, section: section.id, item: i.id, projectId, recent: settingsItemRecentRef(i.id, projectId) });
  }
  return rows;
}

/**
 * ⌘K の「設定」の行（並べ直すのは ⌘K）: 打てば出すのはアプリの設定 → ツールバーのプロジェクトの設定、
 * 最近開いたものにだけ出すのはほかのプロジェクトの設定（プロジェクトの順）
 */
export function settingsRows({ sections, items, projects, projectId }: SettingsRowsInput): SettingsRows {
  const ofScope = <T extends { scope: string }>(list: readonly T[], scope: string) => list.filter((x) => x.scope === scope);
  const projectSections = ofScope(sections, "project");
  const projectItems = ofScope(items, "project");
  const projectRows = (p: SettingsRowsInput["projects"][number]) => {
    const shown = (x: { common?: boolean }) => shownInCommon(x, p.common);
    return rowsOf(projectSections.filter(shown), projectItems.filter(shown), p);
  };
  return {
    items: [...rowsOf(ofScope(sections, "app"), ofScope(items, "app"), null), ...projects.filter((p) => p.id === projectId).flatMap(projectRows)],
    recentRows: projects.filter((p) => p.id !== projectId).flatMap(projectRows),
  };
}
