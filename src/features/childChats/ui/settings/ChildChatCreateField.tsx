import { CHILD_CREATE_ITEM_NAME } from "@shared/childChats/settingsNames";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { chatSettings } from "@/features/chat/ui";
import { ChoiceField } from "@/foundation/ui/kit/ChoiceField";

/** 設定の「表示」の「子チャットを作ったとき」（右の欄で開く / 別ウィンドウで開く / 開かない） */
export function ChildChatCreateField() {
  const [value, setValue] = useSetting(chatSettings.childOpenOnCreate);
  return (
    <ChoiceField<"side" | "window" | "none">
      label={CHILD_CREATE_ITEM_NAME.label}
      help="チャット欄の送信ボタンの右にある子チャットのボタン、会話の右クリックの「新しい子チャットで聞く」、送信待ちの「子チャットで開く / 移す」で子チャットを作ったときの開き方です。開かないにすると、画面はそのままで、入力欄の上の「子チャット n 件」のチップが光って知らせます。"
      value={value}
      onChange={setValue}
      options={[
        { value: "side", label: "右の欄で開く" },
        { value: "window", label: "別ウィンドウで開く" },
        { value: "none", label: "開かない" },
      ]}
    />
  );
}
