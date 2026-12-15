// サブエージェントが設定の「表示」に出す欄
import { SUBAGENT_CONFIRM_ARCHIVE_ITEM_NAME, SUBAGENT_OPEN_ITEM_NAME } from "@shared/subagents/settingsNames";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { ChoiceField } from "@/foundation/ui/kit/ChoiceField";
import { SettingCheckField } from "@/foundation/ui/kit/Field";
import { chatSettings } from "@/features/chat/ui";
import { storage } from "@/features/subagents/ui/storage";

/** サブエージェントを開く場所 */
export function SubagentOpenField() {
  const [subagentOpenIn, setSubagentOpenIn] = useSetting(chatSettings.subagentOpenIn);
  return (
    <ChoiceField<"inline" | "side" | "window">
      label={SUBAGENT_OPEN_ITEM_NAME.label}
      help="サブエージェントのカードの見出し・動きの行・「サブエージェント N 件」の一覧・裏の作業の一覧を押したときの開き方です。流れの中は、チャットの流れの中でカードを開きます。右の欄は、チャットの画面の右に、チャットと同じような画面で開きます（右の欄の中で上下・左右に分けて並べられ、幅はつまみのドラッグで変えられます）。別ウィンドウは、サブエージェントごとに新しいウィンドウで開きます。ほかの開き方は、一覧の行のボタンやカードのボタンでいつでも選べます。「サブエージェント N 件」の一覧の上でも変えられます。"
      value={subagentOpenIn}
      onChange={setSubagentOpenIn}
      options={[
        { value: "inline", label: "流れの中" },
        { value: "side", label: "右の欄" },
        { value: "window", label: "別ウィンドウ" },
      ]}
    />
  );
}

export function SubagentConfirmArchiveField() {
  return (
    <SettingCheckField
      setting={storage.settings.confirmArchive}
      label={SUBAGENT_CONFIRM_ARCHIVE_ITEM_NAME.label}
      help="切ると、一覧から 1 件ずつでもまとめてでも、すぐにアーカイブします。"
    />
  );
}
