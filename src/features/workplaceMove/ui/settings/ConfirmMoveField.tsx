// workplaceMove がアプリの設定の「チャット」に出す欄
import { CONFIRM_WORKPLACE_MOVE_ITEM_NAME } from "@shared/workplaceMove/settingsNames";
import { SettingCheckField } from "@/foundation/ui/kit/Field";
import { storage } from "@/features/workplaceMove/ui/storage";

/** 作業場所を移す前に確かめる */
export function ConfirmMoveField() {
  return (
    <SettingCheckField
      setting={storage.settings.confirmMove}
      label={CONFIRM_WORKPLACE_MOVE_ITEM_NAME.label}
      help="切ると、作業場所を移すときに確かめずすぐ移します（新しいワークツリーへ移すときにコミットしていない変更がある場合は、変更を持っていくか選ぶため確かめを出します）。確かめのダイアログの「次回以降表示しない」でも切れます。"
    />
  );
}
