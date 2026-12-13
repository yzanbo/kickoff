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

/** 右の欄か別ウィンドウかを選ぶ欄（子チャット・ノートを開く場所） */
export function OpenPlaceField({ label, help, value, onChange }: { label: string; help: string; value: "side" | "window"; onChange: (v: "side" | "window") => void }) {
  return (
    <ChoiceField<"side" | "window">
      label={label}
      help={help}
      value={value}
      onChange={onChange}
      options={[
        { value: "side", label: "右の欄" },
        { value: "window", label: "別ウィンドウ" },
      ]}
    />
  );
}
