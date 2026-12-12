// 設定の節と欄の拡張点: 持ち主の機能が節（左の一覧の 1 項目と右の中身）・節の中の欄を登録し、ダイアログが scope ごとに order の順で並べる
// （app = アプリの設定 SettingsDialog、project = プロジェクトの編集 ProjectEditDialog）
import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import type { KeyCombo } from "@/foundation/ui/commands";
import { definePoint } from "@/foundation/ui/points";

/**
 * 節・欄に渡すもの（projectId はプロジェクトの編集で開いたとき。プロジェクトそのものは projects の useEditedProject。onClose はアプリの設定のダイアログを閉じる。
 * focus は節を開いたときに見せる行（openSettings の focus。節だけに渡す）
 */
export interface SettingsPartProps {
  projectId?: number;
  onClose?: () => void;
  focus?: string;
}

export interface SettingsSectionDef {
  /** 節の名前（開くときに選ぶ項目。同じ scope で重ねない） */
  id: string;
  /** project はプロジェクトの編集のダイアログ、app はアプリの設定 */
  scope: "app" | "project";
  label: string;
  icon: LucideIcon;
  order: number;
  /** 削除など（一覧のいちばん下に置き、選ぶと赤くする） */
  danger?: boolean;
  /** 共通の設定にも出す（scope が project の節だけ。付けない節は共通では出さない: GitHub・削除） */
  common?: boolean;
  Component: ComponentType<SettingsPartProps>;
}

export interface SettingsItemDef {
  id: string;
  /** 入れる節の id（節が自分の欄の並びの中に描く） */
  section: string;
  order: number;
  Component: ComponentType<SettingsPartProps>;
}

/**
 * 節の中でない、決まった場所に置く欄の section（上の機能が settingsItems に入れる）:
 * dialogTop = アプリの設定のダイアログのいちばん上の知らせ（更新の知らせなど）/ buttonBadge = ステータスバーの ⚙ に重ねる印（何も描かなければ印なし）
 */
export const SETTINGS_SLOTS = { dialogTop: "@dialogTop", buttonBadge: "@buttonBadge" } as const;

export const settingsSections = definePoint<SettingsSectionDef>("settingsSections", { key: (s) => `${s.scope}:${s.id}`, order: (a, b) => a.order - b.order });
export const settingsItems = definePoint<SettingsItemDef>("settingsItems", { key: (i) => i.id, order: (a, b) => a.order - b.order });

/** その scope の節（order の順） */
export const settingsSectionsOf = (scope: SettingsSectionDef["scope"]): SettingsSectionDef[] => settingsSections.items().filter((s) => s.scope === scope);

/**
 * 共通の設定・画面にも出す項目か（共通では common の印を付けた項目だけ、ほかは全部）。プロジェクトの設定の節と、プロジェクトの画面の表（projects の projectViews）が同じ決まりで絞る
 */
export const shownInCommon = (item: { common?: boolean }, common: boolean): boolean => !common || item.common === true;

/** プロジェクトの設定の節（order の順。common: 共通の設定か。共通は common を付けた節だけ） */
export const projectSettingsSections = (common: boolean): SettingsSectionDef[] => settingsSectionsOf("project").filter((s) => shownInCommon(s, common));

/** その節の欄（order の順） */
export const settingsItemsOf = (section: string): SettingsItemDef[] => settingsItems.items().filter((i) => i.section === section);

/** エディタの専用のキーの 1 行（id は行の鍵。title は日本語の名前、keys はキーの書き方。2 つ続けるキーもある） */
export interface EditorKeyRow {
  id: string;
  title: string;
  keys: readonly KeyCombo[];
}

/**
 * ショートカットの一覧のいちばん下に、畳んで載せるエディタの専用のキー（変えられない。上の機能がエディタごとに入れる）。
 * places はそのエディタの中で効く、その場所だけのキーの場所（Kickoff のキーが先に動くかを見る）。load は節を開いたときに裏で 1 回呼ぶ
 */
export interface EditorKeyList {
  id: string;
  label: string;
  places: readonly string[];
  order: number;
  load(): Promise<readonly EditorKeyRow[]>;
}

export const editorKeyLists = definePoint<EditorKeyList>("editorKeyLists", { key: (l) => l.id, order: (a, b) => a.order - b.order });
