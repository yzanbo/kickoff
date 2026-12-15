// 設定の節の中の項目の目印と並べ方、外から指して開いた項目を見せること、見せた節の知らせ（⌘K の「最近開いたもの」へ）
import "./SettingsItems.css";
import { useEffect, type ReactNode } from "react";
import type { SettingsScope } from "@shared/settings/settingsNames";
import { revealWhenShown } from "@/foundation/ui/kit/reveal";
import { isSettingsItem, settingsItemsOf, settingsWatchers, type SettingsItemDef, type SettingsPartProps, type SettingsPlace } from "./points";

/**
 * 設定の項目の目印（⌘K・AI のツールが項目を指して開いたとき、ここまでスクロールして光らせる）。
 * 囲むだけで並べ方は変えない（display: contents。光らせるのは中の最初の要素）
 */
export function SettingsMark({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div className="settings-mark" data-settings-item={id}>
      {children}
    </div>
  );
}

/** 節の中に、登録された欄（settingsItems の Component のあるもの）を order の順に目印を付けて並べる（ないものは節が自分で描く）。where で並べる欄を絞れる */
export function SettingsItems({
  scope,
  section,
  where,
  ...props
}: { scope: SettingsScope; section: string; where?: (item: SettingsItemDef) => boolean } & SettingsPartProps) {
  return (
    <>
      {settingsItemsOf(scope, section)
        .filter((item) => !where || where(item))
        .map(
          ({ id, Component }) =>
            Component && (
              <SettingsMark key={id} id={id}>
                <Component {...props} />
              </SettingsMark>
            ),
        )}
    </>
  );
}

/**
 * 設定のダイアログに外から指して渡した focus（初めに開く節 initial の中で見せるもの。ショートカットの行・項目の目印）を、節ごとに配る（ほかの節へ移ったら渡さない）。
 * 項目（SettingsMark の id）が描かれたらそこまでスクロールして少し光らせ（ダイアログが開いたあとに 1 回）、項目を指したときは初めの節を項目として知らせる（⌘K の最近開いたものに、節でなく項目を載せる）
 */
export function useSettingsFocus(focus: string | undefined, initial: string | undefined): (section: string) => { focus: string | undefined; item: string | null } {
  useEffect(() => (focus ? revealWhenShown(`[data-settings-item="${CSS.escape(focus)}"] > *`) : undefined), [focus]);
  const item = focus !== undefined && isSettingsItem(focus) ? focus : null;
  return (section) => (section === initial ? { focus, item } : { focus: undefined, item: null });
}

/** 見せている節を上の機能に知らせる（節を選び直すたびに 1 回。ダイアログの中身と一緒に描く） */
export function SettingsShown({ scope, section, item, projectId }: SettingsPlace) {
  useEffect(() => {
    for (const watcher of settingsWatchers.items()) watcher.shown({ scope, section, item, projectId });
  }, [scope, section, item, projectId]);
  return null;
}
