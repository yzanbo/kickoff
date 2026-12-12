// ⌘K の「最近開いたもの」で projects が持つものを指す形（種類は持ち主が決める。鍵は種類と id だけなので、画面の id にはプロジェクトを入れる）
import type { RecentRef } from "@/features/palette/ui";
import type { AllViewId } from "@/foundation/ui/navigation/router";

/** プロジェクトのボード（⌘K のプロジェクトの行・プロジェクトの画面のボード） */
export const projectRecentRef = (projectId: number): RecentRef => ({ kind: "project", id: String(projectId), projectId });

/** ツールパネルの画面（プロジェクトごと。ツールパネル・ツールパネルの別ウィンドウ・画面だけの別ウィンドウで見せたもの） */
export const viewRecentRef = (projectId: number, view: string): RecentRef => ({ kind: "view", id: `${projectId}:${view}`, projectId });

/** 「全〇〇」の画面（プロジェクトの外） */
export const allViewRecentRef = (id: AllViewId): RecentRef => ({ kind: "allView", id, projectId: null });

/** 設定の節（鍵の id にアプリの設定かプロジェクトの設定か・プロジェクトを入れる。同じ名前の節もアプリとプロジェクトで別の行） */
export const settingsSectionRecentRef = (section: string, projectId: number | null): RecentRef => ({ kind: "settings", id: projectId === null ? `app:${section}` : `project:${projectId}:${section}`, projectId });

/** 設定の項目（⌘K・AI のツールで項目を指して開いたもの。鍵は節と同じ決め方） */
export const settingsItemRecentRef = (item: string, projectId: number | null): RecentRef => ({ kind: "settingsItem", id: projectId === null ? `app:${item}` : `project:${projectId}:${item}`, projectId });
