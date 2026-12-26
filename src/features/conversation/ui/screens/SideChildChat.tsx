import "./SideChildChat.css";
import { ChatScreen } from "@/features/conversation/ui/screen/ChatScreen";
import { useMainChat } from "@/features/chat/ui";
import { useTabPage } from "@/features/panel/ui";
import { LineageRow } from "@/features/childChats/ui";

/**
 * チャットの画面の右の欄に開いた子チャット: 系譜の行（親を見る・親チャットに渡す）と、ふつうのチャットの画面（ChatScreen）。
 * 子チャットの画面の中には右の欄を置かない（右の欄の中に右の欄を重ねない。子のサブエージェントは流れの中、ファイルはファイルの画面で開く）
 */
export function SideChildChat({
  chatId,
  visible,
  slot,
}: {
  chatId: number;
  visible: boolean;
  /** パネルのタブの置き場所（chatPaneSlot。タブの右クリックから会話 / 動きを切り替える） */
  slot?: string;
}) {
  // 足す先は、この右の欄を持つチャット（外の MainChatContext）
  const mainChatId = useMainChat();
  const tabPage = useTabPage();
  return (
    <ChatScreen
      chatId={chatId}
      visible={visible}
      host={{ surface: "side", pausable: true, side: null, slot, bringToFront: tabPage?.show, mainChatId }}
      frame={(current, screen) => (
        <div className="side-child-chat">
          <LineageRow chat={current} />
          <div className="side-child-chat-body">
            {screen}
          </div>
        </div>
      )}
    />
  );
}
