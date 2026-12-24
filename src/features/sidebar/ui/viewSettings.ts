// サイドバーの見え方（ビューの 11 項目）を読む・当てる入口。サイドバーは 11 項目の設定を、ここの VIEW_SETTINGS から読む。
// 項目のボタン・メニュー・説明と、保存したビューの読み方・比べ方は viewFields.ts（項目を足す手順も、その頭のコメント）
import { useSyncExternalStore } from "react";
import type { NamedView } from "@/foundation/ui/lib/namedViews";
import { readSetting, subscribeSetting, writeSetting, type Setting, type SettingValue } from "@/foundation/ui/storage";
import { chatListSettings } from "@/features/chatList/ui";
import { projectsSettings } from "@/features/projects/ui";
import { storage } from "./storage";

/**
 * 項目の設定（ビューはこの組を覚えるだけで、当てるときにそれぞれの設定へ書く）。
 * キーは保存したビュー（savedViews）の state のキーなので変えない（変えると、前に保存したビューの値を読めず、設定の初めの値になるため。parseSidebarViewState）
 */
export const VIEW_SETTINGS = {
  layout: storage.settings.layout,
  projectOrder: projectsSettings.listOrder,
  projectCompact: storage.settings.projectCompact,
  showArchivedProjects: storage.settings.showArchivedProjects,
  grouping: chatListSettings.sections,
  chatOrder: chatListSettings.order,
  chatCompact: storage.settings.chatCompact,
  showArchivedChats: storage.settings.showArchivedChats,
  waitingOn: storage.settings.waitingOnly,
  waitingScope: storage.settings.waitingScope,
  waitingOrder: storage.settings.waitingOrder,
} as const;

/** ビューに入れる見え方（⚙ のポップオーバーの 3 行のボタンの値。それぞれの設定と 1 対 1） */
export type SidebarViewState = { -readonly [K in keyof typeof VIEW_SETTINGS]: SettingValue<(typeof VIEW_SETTINGS)[K]> };
export type ViewKey = keyof SidebarViewState;
export type SidebarView = NamedView<SidebarViewState>;

/** 項目のキー（VIEW_SETTINGS の順。⚙ のポップオーバーの行の中・ビューの説明もこの順） */
export const VIEW_KEYS = Object.keys(VIEW_SETTINGS) as ViewKey[];

type Value = string | boolean;
const settingOf = (key: ViewKey) => VIEW_SETTINGS[key] as Setting<Value>;

/** いまの見え方を読む */
export const readSidebarView = () => Object.fromEntries(VIEW_KEYS.map((k) => [k, readSetting(settingOf(k))])) as SidebarViewState;

/** 見え方を当てる（渡した項目をそれぞれの設定に書く） */
export function applySidebarView(state: Partial<SidebarViewState>): void {
  for (const k of VIEW_KEYS) if (k in state) writeSetting(settingOf(k), state[k] as Value);
}

let lastView: SidebarViewState | undefined;
const snapshotView = () => {
  const next = readSidebarView();
  if (lastView && VIEW_KEYS.every((k) => lastView?.[k] === next[k])) return lastView;
  return (lastView = next);
};
const subscribeView = (listener: () => void) => {
  const offs = VIEW_KEYS.map((k) => subscribeSetting(settingOf(k), listener));
  return () => offs.forEach((off) => off());
};

/** いまの見え方（どれかの設定が変わったら描き直す） */
export const useSidebarViewState = () => useSyncExternalStore(subscribeView, snapshotView);
