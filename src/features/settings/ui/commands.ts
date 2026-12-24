// settings の ⌘K に出す操作: ⌘, 設定・ショートカットの一覧（⌘/。設定の「ショートカット」の節を開く。⌘K で「ショートカット」と打っても出る）
import { Keyboard, Settings } from "lucide-react";
import { commands } from "@/foundation/ui/commands";
import { shortcutsSection } from "./appSettings";
import { DEFAULT_SETTINGS_SECTION, openSettings } from "./openSettings";

/** 別ウィンドウで押したら、本体のウィンドウを前に出して開く（ショートカットの一覧の ⌘/ も） */
export const openSettingsCommand = commands.item({
  id: "settings.open",
  title: "設定",
  group: "操作",
  icon: Settings,
  keywords: "せってい settei 環境設定 おぷしょん opushon オプション preferences settings options config",
  keys: "mod+,",
  fromPopout: "main",
  overDialog: true,
  run: () => openSettings(DEFAULT_SETTINGS_SECTION),
});

export const shortcutsCommand = commands.item({
  id: "settings.shortcuts",
  title: "ショートカットの一覧",
  group: "操作",
  icon: Keyboard,
  keywords: "しょーとかっとのいちらん shootokattonoichiran しょーとかっと shootokatto いちらん ichiran きー kii キーボード わりあて wariate 割り当て かえる kaeru shortcut keyboard keybinding",
  keys: "mod+/",
  fromPopout: "main",
  overDialog: true,
  run: () => openSettings(shortcutsSection.id),
});
