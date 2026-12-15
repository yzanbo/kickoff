// 設定の節と欄の拡張点: 持ち主の機能が節（左の一覧の 1 項目と右の中身）・節の中の欄を登録し、ダイアログが scope ごとに order の順で並べる
// （app = アプリの設定 SettingsDialog、project = プロジェクトの編集 ProjectEditDialog）。節と欄の名前・探す言葉は持ち主の @shared/<機能>/settingsNames.ts に置き、
// 宣言はその値を広げて書く（⌘K・AI の探すツールも同じ名前を読む）
import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import type { AppSettings } from "@shared/foundation/contract/settings";
import { shownInCommon, type SettingsItemName, type SettingsScope, type SettingsSectionName } from "@shared/settings/settingsNames";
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

/** 設定の節（id・scope・名前・探す言葉・共通にも出すか common は settingsNames.ts の値。id は開くときに選ぶ項目で、同じ scope で重ねない） */
export interface SettingsSectionDef extends SettingsSectionName {
  icon: LucideIcon;
  order: number;
  /** 削除など（一覧のいちばん下に置き、選ぶと赤くする） */
  danger?: boolean;
  Component: ComponentType<SettingsPartProps>;
}

/**
 * 節の中の欄（id・入る節・名前・探す言葉・共通にも出すか common は settingsNames.ts の値。⌘K・AI の探すツールで探して開ける）。
 * Component のある欄は節が SettingsItems で目印を付けて並べ、ない欄は節が自分で描いて SettingsMark で包む（`drawnSettingsItems` で登録する）
 */
export interface SettingsItemDef extends SettingsItemName {
  order: number;
  /** 同じ節の中に差し込む場所が複数あるとき、どの欄の直後に入れるか。省けば節の既定の `SettingsItems` に入る */
  after?: string;
  Component?: ComponentType<SettingsPartProps>;
}

/** 節が自分で描く欄の登録（Component を持たない。渡すのは持ち主の settingsNames.ts の画面の上から順の配列 …_DRAWN_ITEMS で、並びは ⌘K の行の並びにだけ使う） */
export const drawnSettingsItems = (names: readonly SettingsItemName[]): SettingsItemDef[] => names.map((n, i) => ({ ...n, order: i }));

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

/** プロジェクトの設定の節（order の順。common: 共通の設定か。共通は common を付けた節だけ = @shared/settings/settingsNames の shownInCommon） */
export const projectSettingsSections = (common: boolean): SettingsSectionDef[] => settingsSectionsOf("project").filter((s) => shownInCommon(s, common));

/** その節の欄（order の順。after を渡せばその欄の直後に置く項目だけ、省けば既定の SettingsItems に入る項目だけ） */
export const settingsItemsOf = (scope: SettingsScope, section: string, after?: string): SettingsItemDef[] =>
  settingsItems.items().filter((i) => i.scope === scope && i.section === section && i.after === after);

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

/**
 * ショートカットの一覧に載せる、ほかのアプリの上でも効くキー（メインが OS に登録するのでキーの登録の一覧の外。値は持ち主の機能のアプリの設定にあり、
 * 一覧の行は同じ値を読み書きするだけ。上の機能が入れる）。keyLabels はいまのキーの表示（キーで探すとき・AI の list_shortcuts。設定が届く前は呼ばない）、
 * defaultKeyLabels は既定のキーの表示、Keys は行の右のキーの欄（いまのキー・変える・既定に戻す）
 */
export interface GlobalKeyRowDef {
  id: string;
  title: string;
  order: number;
  keyLabels(settings: AppSettings): readonly string[];
  defaultKeyLabels(): readonly string[];
  Keys: ComponentType;
}

export const globalKeyRows = definePoint<GlobalKeyRowDef>("globalKeyRows", { key: (r) => r.id, order: (a, b) => a.order - b.order });
