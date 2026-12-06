// settings の ⌘K に出す操作: ショートカットの一覧（⌘/。設定の「ショートカット」の節を開く。⌘K で「ショートカット」と打っても出る）
import { Keyboard } from "lucide-react";
import { commands } from "@/foundation/ui/commands";
import { shortcutsSection } from "./appSettings";
import { openSettings } from "./openSettings";

export const shortcutsCommand = commands.item({
  id: "settings.shortcuts",
  title: "ショートカットの一覧",
  group: "操作",
  icon: Keyboard,
  keywords: "キー キーボード 割り当て 変える shortcut keyboard keybinding",
  keys: "mod+/",
  fromPopout: "main",
  run: () => openSettings(shortcutsSection.id),
});
