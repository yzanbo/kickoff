// 設定の「表示」の節（中身は持ち主が settingsItems に section: "display" で入れる欄を order の順に並べる）と、テーマの欄・開く場所を選ぶ欄の形
import { THEME_ITEM_NAME } from "@shared/settings/settingsNames";
import { ChoiceField } from "@/foundation/ui/kit/ChoiceField";
import { useTheme, type Theme } from "@/foundation/ui/theme/theme";
import { SettingsItems } from "./SettingsItems";

/** 表示の節 */
export function DisplaySettings() {
  return (
    <section className="section">
      <h2>表示</h2>
      <div className="form">
        <SettingsItems scope="app" section="display" />
      </div>
    </section>
  );
}

/** テーマ */
export function ThemeField() {
  const [theme, setTheme] = useTheme();
  return (
    <ChoiceField<Theme>
      label={THEME_ITEM_NAME.label}
      value={theme}
      onChange={setTheme}
      options={[
        { value: "dark", label: "ダーク" },
        { value: "light", label: "ライト" },
        { value: "system", label: "システムに合わせる" },
      ]}
    />
  );
}

const DEFAULT_OPEN_PLACE_OPTIONS = [
  { value: "side", label: "右の欄" },
  { value: "window", label: "別ウィンドウ" },
] as const;

/** 画面の中の欄か別ウィンドウかを選ぶ欄（ノート・ファイルを開く場所） */
export function OpenPlaceField<T extends string = "side" | "window">({
  label,
  help,
  value,
  onChange,
  options = DEFAULT_OPEN_PLACE_OPTIONS as unknown as readonly { value: T; label: string }[],
}: {
  label: string;
  help: string;
  value: T;
  onChange: (v: T) => void;
  options?: readonly { value: T; label: string }[];
}) {
  return <ChoiceField<T> label={label} help={help} value={value} onChange={onChange} options={[...options]} />;
}
