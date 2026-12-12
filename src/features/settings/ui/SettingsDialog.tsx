import { TabbedDialog } from "@/foundation/ui/kit/TabbedDialog";
import { isSettingsItem, SETTINGS_SLOTS, settingsSectionsOf, settingsSlotsOf } from "./points";
import { SettingsShown, useRevealSettingsItem } from "./SettingsItems";

/**
 * アプリの設定（左下の歯車・⌘, から開く。プロジェクトの編集と同じ形のダイアログ）。節は持ち主の機能が settingsSections に scope: "app" で入れたものを order の順に並べる。
 * focus は初めに開く節の中で見せるもの（ショートカットの行・項目の目印。ほかの節へ移ったら渡さない）
 */
export function SettingsDialog({ initial, focus, onClose }: { initial?: string; focus?: string; onClose: () => void }) {
  const sections = settingsSectionsOf("app");
  // ダイアログの上の知らせ（いちばん上。上の機能が slot: SETTINGS_SLOTS.dialogTop で入れる。出すものがなければ何も描かない）
  const notices = settingsSlotsOf(SETTINGS_SLOTS.dialogTop).map(({ id, Component }) => <Component key={id} onClose={onClose} />);
  useRevealSettingsItem(focus);
  // 欄を指して開いたときは、初めの節を欄として知らせる（⌘K の最近開いたものに、節でなく欄を載せる）
  const item = focus !== undefined && isSettingsItem(focus) ? focus : null;
  return (
    <TabbedDialog title="設定" label="設定の項目" sections={sections.map(({ id, label, icon }) => ({ key: id, label, icon }))} initial={initial} onClose={onClose} notices={notices}>
      {(section) => {
        const Component = sections.find((s) => s.id === section)?.Component;
        return (
          <>
            <SettingsShown scope="app" section={section} item={section === initial ? item : null} projectId={null} />
            {Component && <Component onClose={onClose} focus={section === initial ? focus : undefined} />}
          </>
        );
      }}
    </TabbedDialog>
  );
}
