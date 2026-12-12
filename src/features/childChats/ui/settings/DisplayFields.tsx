// 子チャットが設定の「表示」に出す欄: 子チャットを開く場所
import { CHILD_OPEN_ITEM_NAME } from "@shared/childChats/settingsNames";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { ChoiceField } from "@/foundation/ui/kit/ChoiceField";
import { chatSettings } from "@/features/chat/ui";

/** 子チャットを開く場所 */
export function ChildOpenField() {
  const [childChatOpenIn, setChildChatOpenIn] = useSetting(chatSettings.childOpenIn);
  return (
    <ChoiceField<"inline" | "side" | "window">
      label={CHILD_OPEN_ITEM_NAME.label}
      help="会話の流れの中の子チャットのカード・入力欄の上の子チャットの一覧・サイドバーの子チャットの行・答えの通知を押したときの開き方です。流れの中は、親の流れの中のカードを広げて、その中で会話を読みます（読むだけ。答える・送るのは右の欄か別ウィンドウで）。右の欄は、いちばん上の親のチャットの画面の右にタブで開きます（孫・ひ孫も同じ右の欄に並びます）。別ウィンドウは、子チャットごとに新しいウィンドウで開きます。カードの左の ＞ は、いつも流れの中で開きます。"
      value={childChatOpenIn}
      onChange={setChildChatOpenIn}
      options={[
        { value: "inline", label: "流れの中" },
        { value: "side", label: "右の欄" },
        { value: "window", label: "別ウィンドウ" },
      ]}
    />
  );
}
