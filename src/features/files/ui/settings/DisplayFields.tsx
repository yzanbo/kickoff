// files が設定の「表示」に出す欄: ファイルを開く場所
import { FILE_OPEN_ITEM_NAME } from "@shared/files/settingsNames";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { chatSettings } from "@/features/chat/ui";
import { OpenPlaceField } from "@/features/settings/ui";

const FILE_OPEN_OPTIONS = [
  { value: "toolPanel", label: "ツールパネル" },
  { value: "window", label: "別ウィンドウ" },
] as const;

/** ファイルを開く場所 */
export function FileOpenField() {
  const [fileOpenIn, setFileOpenIn] = useSetting(chatSettings.fileOpenIn);
  return (
    <OpenPlaceField
      label={FILE_OPEN_ITEM_NAME.label}
      help="チャットの中のファイルのチップ・ターンの変更カード・ツールの行を押したときの開き方です。ツールパネルは、ツールパネルの「ファイル」「変更」で開きます。別ウィンドウは、ファイルや変更ごとに新しいウィンドウで開きます。⌘クリックは設定によらずツールパネルのファイルで開き、右クリックでほかの開き方も選べます。"
      value={fileOpenIn}
      onChange={setFileOpenIn}
      options={FILE_OPEN_OPTIONS}
    />
  );
}
