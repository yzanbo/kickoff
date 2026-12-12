// ステータスバーの出し方の欄（設定の「表示」。殻の欄なので registry が直に足す）
import { STATUS_BAR_ITEM_NAME } from "@shared/settings/settingsNames";
import { useCommandKeys } from "@/foundation/ui/commands";
import { ChoiceField } from "@/foundation/ui/kit/ChoiceField";
import { STATUS_BAR_MODE_LABELS, STATUS_BAR_MODES, useStatusBarMode, type StatusBarMode } from "@/foundation/ui/shell/statusBarMode";

/** ステータスバーの出し方 */
export function StatusBarModeField() {
  const [statusBarMode, setStatusBarMode] = useStatusBarMode();
  const settingsKey = useCommandKeys("settings.open");
  return (
    <ChoiceField<StatusBarMode>
      label={STATUS_BAR_ITEM_NAME.label}
      groupLabel="ステータスバーの出し方"
      help={`画面のいちばん下の、設定・接続・ブランチ・使用状況が並ぶ行です。「寄せたときだけ表示」は、マウスを画面の下端に寄せると画面の上に重ねて出し、ふだんは縦の幅を取りません。${settingsKey ? `非表示にしても、設定は ${settingsKey} で開けます。` : ""}ステータスバーの右クリックでも切り替えられます。`}
      value={statusBarMode}
      onChange={setStatusBarMode}
      options={STATUS_BAR_MODES.map((m) => ({ value: m, label: STATUS_BAR_MODE_LABELS[m] }))}
    />
  );
}
