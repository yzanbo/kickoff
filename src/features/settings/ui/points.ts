// 設定の節と欄の拡張点: 持ち主の機能が節（左の一覧の 1 項目と右の中身）・節の中の欄を登録し、ダイアログが scope ごとに order の順で並べる
// （app = アプリの設定 SettingsDialog、project = プロジェクトの編集 ProjectEditDialog）。節と欄の名前・探す言葉は持ち主の @shared/<機能>/settingsNames.ts に置き、
// 宣言はその値を広げて書く（⌘K・AI の探すツールも同じ名前を読む）
import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import type { SettingsItemName, SettingsScope, SettingsSectionName } from "@shared/settings/settingsNames";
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

/** 設定の節（id・scope・名前・探す言葉は settingsNames.ts の値。id は開くときに選ぶ項目で、同じ scope で重ねない） */
export interface SettingsSectionDef extends SettingsSectionName {
  icon: LucideIcon;
  order: number;
  /** 削除など（一覧のいちばん下に置き、選ぶと赤くする） */
  danger?: boolean;
  /** 共通の設定にも出す（scope が project の節だけ。付けない節は共通では出さない: GitHub・削除） */
  common?: boolean;
  Component: ComponentType<SettingsPartProps>;
}

/**
 * 節の中の欄（id・入る節・名前・探す言葉は settingsNames.ts の値。⌘K で探して開ける）。
 * Component のある欄は節が SettingsItems で目印を付けて並べ、ない欄は節が自分で描いて SettingsMark で包む（`drawnSettingsItems` で登録する）
 */
export interface SettingsItemDef extends SettingsItemName {
  order: number;
  /** 共通の設定にも出す（scope が project の欄だけ。付けない欄は共通では出さない） */
  common?: boolean;
  Component?: ComponentType<SettingsPartProps>;
}

/** 節が自分で描く欄の登録（Component を持たない。並びは渡した順で、⌘K の行の並びにだけ使う） */
export const drawnSettingsItems = (names: readonly (SettingsItemName & { common?: boolean })[]): SettingsItemDef[] => names.map((n, i) => ({ ...n, order: i }));

/**
 * 節の外の決まった場所（上の機能が settingsSlots に入れる。設定の項目ではないので名前を持たず、⌘K にも出さない）:
 * dialogTop = アプリの設定のダイアログのいちばん上の知らせ（更新の知らせなど）/ buttonBadge = ステータスバーの ⚙ に重ねる印（何も描かなければ印なし）
 */
export const SETTINGS_SLOTS = { dialogTop: "@dialogTop", buttonBadge: "@buttonBadge" } as const;
type SettingsSlot = (typeof SETTINGS_SLOTS)[keyof typeof SETTINGS_SLOTS];

export interface SettingsSlotDef {
  id: string;
  slot: SettingsSlot;
  order: number;
  Component: ComponentType<SettingsPartProps>;
}

export const settingsSections = definePoint<SettingsSectionDef>("settingsSections", { key: (s) => `${s.scope}:${s.id}`, order: (a, b) => a.order - b.order });
export const settingsItems = definePoint<SettingsItemDef>("settingsItems", { key: (i) => i.id, order: (a, b) => a.order - b.order });
export const settingsSlots = definePoint<SettingsSlotDef>("settingsSlots", { key: (i) => i.id, order: (a, b) => a.order - b.order });

/** 設定で見せた所（節。⌘K・AI のツールが欄を指して開いたときは、その欄 item。プロジェクトの設定なら projectId、アプリの設定は null） */
export interface SettingsPlace {
  scope: SettingsScope;
  section: string;
  item: string | null;
  projectId: number | null;
}

/** 設定の節を見せたことを受ける上の機能（⌘K の「最近開いたもの」に載せる projects）。節を選び直すたびに呼ぶ */
export interface SettingsWatcher {
  id: string;
  shown(place: SettingsPlace): void;
}

export const settingsWatchers = definePoint<SettingsWatcher>("settingsWatchers", { key: (w) => w.id });

/** その scope の節（order の順） */
export const settingsSectionsOf = (scope: SettingsSectionDef["scope"]): SettingsSectionDef[] => settingsSections.items().filter((s) => s.scope === scope);

/**
 * 共通の設定・画面にも出す項目か（共通では common の印を付けた項目だけ、ほかは全部）。プロジェクトの設定の節と、プロジェクトの画面の表（projects の projectViews）が同じ決まりで絞る
 */
export const shownInCommon = (item: { common?: boolean }, common: boolean): boolean => !common || item.common === true;

/** プロジェクトの設定の節（order の順。common: 共通の設定か。共通は common を付けた節だけ） */
export const projectSettingsSections = (common: boolean): SettingsSectionDef[] => settingsSectionsOf("project").filter((s) => shownInCommon(s, common));

/** その節の欄（order の順） */
export const settingsItemsOf = (scope: SettingsScope, section: string): SettingsItemDef[] => settingsItems.items().filter((i) => i.scope === scope && i.section === section);

/** 決まった場所に置くもの（order の順） */
export const settingsSlotsOf = (slot: SettingsSlot): SettingsSlotDef[] => settingsSlots.items().filter((i) => i.slot === slot);

/** 登録した欄の id か（外から指して開いたのが欄か、節そのものか） */
export const isSettingsItem = (id: string): boolean => settingsItems.items().some((i) => i.id === id);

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
