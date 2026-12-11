import { Settings } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { DEFAULT_SETTINGS_SECTION, openSettings } from "./openSettings";
import { SETTINGS_SLOTS, settingsItemsOf } from "./points";

/** ステータスバーの設定の歯車（ダイアログで開く。サイドバーを閉じていても開ける）。上の機能の印（新しい版があるなど）を重ねる */
export function SettingsStatusBarButton() {
  const badges = settingsItemsOf(SETTINGS_SLOTS.buttonBadge).map(({ id, Component }) => <Component key={id} />);
  return <IconButton icon={Settings} label="設定" command="settings.open" className="status-bar-settings" badge={badges} onClick={() => openSettings(DEFAULT_SETTINGS_SECTION)} />;
}
