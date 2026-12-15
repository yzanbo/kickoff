// 会話の中で文を選んだときに出すボタンの並び（SelectionAttach から純粋に切り出したもの。テストは selectionAttachModel.test.ts）
import { addTargetsOf, type ChatRole } from "@/features/chat/ui";

export type SelectionAttachButton =
  | { kind: "append"; chatId: number; label: string; title: string }
  | { kind: "askChild"; label: string; title: string }
  | { kind: "askNewChat"; label: string; title: string };

const APPEND_TITLE = "選択部分を引用して、チャットの入力欄に足します（送るのは自分で）";
const NEW_CHAT_TITLE = "選択部分の引用を入力欄に入れた新しいチャットを開きます（送るのは自分で）";

/**
 * メインのチャット・ノートのチャットで文を選んだときのボタンの並び:
 * - ツールパネルの中のノートのチャット（inToolPanel）: 「いま見ているチャットに追加」（いま見ているチャットがあるときだけ）・
 *   「ノートのチャットに追加」・「新しいチャットで聞く」（子チャットを作ると真ん中の画面が移るため「新しい子チャットで聞く」は出さない）
 * - ほか: 「チャットに追加」・「新しい子チャットで聞く」・（「新しいチャットで聞く」＝チャットのタブのパネルの中だけ）
 */
export function selectionAttachButtons({
  chatId,
  role,
  inToolPanel,
  viewingChatId,
  viewingChatName,
  canAskNewChat,
}: {
  chatId: number;
  role: ChatRole;
  inToolPanel: boolean;
  viewingChatId: number | null;
  viewingChatName: string;
  canAskNewChat: boolean;
}): SelectionAttachButton[] {
  const own = addTargetsOf({ chatId, mainChatId: null, role, mainName: "" });
  if (inToolPanel) {
    return [
      ...(viewingChatId !== null && viewingChatId !== chatId
        ? [{ kind: "append" as const, chatId: viewingChatId, label: "いま見ているチャットに追加", title: `選択部分を引用して、${viewingChatName}の入力欄に足します（送るのは自分で）` }]
        : []),
      ...own.map((t) => ({ kind: "append" as const, chatId: t.chatId, label: "ノートのチャットに追加", title: APPEND_TITLE })),
      ...(canAskNewChat ? [{ kind: "askNewChat" as const, label: "新しいチャットで聞く", title: NEW_CHAT_TITLE }] : []),
    ];
  }
  return [
    ...own.map((t) => ({ kind: "append" as const, chatId: t.chatId, label: `${t.name}に追加`, title: APPEND_TITLE })),
    { kind: "askChild", label: "新しい子チャットで聞く", title: "選択部分を引用した子チャットを作り、このチャットの作業を止めずに横で聞きます（送るのは自分で）" },
    ...(canAskNewChat ? [{ kind: "askNewChat" as const, label: "新しいチャットで聞く", title: NEW_CHAT_TITLE }] : []),
  ];
}
