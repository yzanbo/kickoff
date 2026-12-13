// ⌘K の「最近開いたもの」で projects が持つものを指す形（種類は持ち主が決める。プロジェクトは id に入れず、自分の欄に持つ）
import type { RecentRef } from "@/features/palette/ui";
import type { AllViewId } from "@/foundation/ui/navigation/router";

/** プロジェクトのボード（⌘K のプロジェクトの行・プロジェクトの画面のボード） */
export const projectRecentRef = (projectId: number): RecentRef => ({ kind: "project", id: String(projectId), projectId });

/** ツールパネルの画面（プロジェクトごと。ツールパネル・ツールパネルの別ウィンドウ・画面だけの別ウィンドウで見せたもの） */
export const viewRecentRef = (projectId: number, view: string): RecentRef => ({ kind: "view", id: view, projectId });

/** 「全〇〇」の画面（プロジェクトの外） */
export const allViewRecentRef = (id: AllViewId): RecentRef => ({ kind: "allView", id, projectId: null });

/** 設定の節（プロジェクトはアプリの設定なら null。同じ名前の節もアプリとプロジェクトで別の行） */
export const settingsSectionRecentRef = (section: string, projectId: number | null): RecentRef => ({ kind: "settings", id: section, projectId });

/** 設定の項目（⌘K・AI のツールで項目を指して開いたもの。プロジェクトは節と同じ） */
export const settingsItemRecentRef = (item: string, projectId: number | null): RecentRef => ({ kind: "settingsItem", id: item, projectId });
