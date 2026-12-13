import { TabbedDialog } from "@/foundation/ui/kit/TabbedDialog";
import { SETTINGS_SLOTS, settingsSectionsOf, settingsSlotsOf } from "./points";
import { SettingsShown, useSettingsFocus } from "./SettingsItems";

/**
 * アプリの設定（左下の歯車・⌘, から開く。プロジェクトの編集と同じ形のダイアログ）。節は持ち主の機能が settingsSections に scope: "app" で入れたものを order の順に並べる。
 * focus は初めに開く節の中で見せるもの（ショートカットの行・項目の目印。ほかの節へ移ったら渡さない）
 */
export function SettingsDialog({ initial, focus, onClose }: { initial?: string; focus?: string; onClose: () => void }) {
  const sections = settingsSectionsOf("app");
  // ダイアログの上の知らせ（いちばん上。上の機能が slot: SETTINGS_SLOTS.dialogTop で入れる。出すものがなければ何も描かない）
  const notices = settingsSlotsOf(SETTINGS_SLOTS.dialogTop).map(({ id, Component }) => <Component key={id} onClose={onClose} />);
  const focusOf = useSettingsFocus(focus, initial);
  return (
    <TabbedDialog title="設定" label="設定の項目" sections={sections.map(({ id, label, icon }) => ({ key: id, label, icon }))} initial={initial} onClose={onClose} notices={notices}>
      {(section) => {
        const Component = sections.find((s) => s.id === section)?.Component;
        const shown = focusOf(section);
        return (
          <>
            <SettingsShown scope="app" section={section} item={shown.item} projectId={null} />
            {Component && <Component onClose={onClose} focus={shown.focus} />}
          </>
        );
      }}
    </TabbedDialog>
  );
}
