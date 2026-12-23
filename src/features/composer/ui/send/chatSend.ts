import type { Attachment } from "@shared/chat/types";
import { useCommandKeys } from "@/foundation/ui/commands";
import { turnsApi } from "@/features/chat/ui";
import { queueModeTexts, useQueueMode, type SendKeyLabels } from "@/features/composer/ui/QueueModeToggle";
import type { SendWhen } from "@/features/composer/ui/composerKeys";
import { composerKeys } from "@/features/composer/ui/keys";
import type { ChatOptionsState } from "@/features/ai/ui";
import type { OutgoingMessage } from "../composerModel";
import { createChatSend, type HandBackFrom } from "./createChatSend";

/**
 * このチャットの送る関数（入力欄・定型文の「すぐ送る」・中断）と、案内・送信ボタンの説明。
 * noteWait は、ノートの準備を待つ間の「〇〇が終わったら」までの文（待たなければ null。ほかの案内より先に出す）。
 * queueBlocked は、その準備が終わっても、足した指示が自動では送られないか（chat の noteQueueOf の blocked）。
 * holdTexts は、コアが「いま」を預かる間（圧縮前指示から圧縮のあとのやり取りが終わるまで）の案内（「いま」を選んでいる作業中だけ出す。
 * 案内の文は、チャット欄のいまのキーから作る）
 */
export function useChatSend({
  chatId,
  busy,
  queued,
  noteWait,
  queueBlocked,
  holdTexts,
  options,
  confirmStop,
  onStopping,
  beforeSend,
  afterSend,
  from,
}: {
  chatId: number;
  busy: boolean;
  queued: boolean;
  noteWait: string | null;
  queueBlocked: boolean;
  holdTexts: { placeholder: (keys: SendKeyLabels) => string; sendLabel?: string } | null;
  options: ChatOptionsState;
  confirmStop: () => Promise<boolean>;
  onStopping: (stopping: boolean) => void;
  beforeSend?: () => Promise<void>;
  afterSend?: () => void;
  from?: HandBackFrom;
}) {
  const [queueMode] = useQueueMode();
  const keys: SendKeyLabels = {
    send: useCommandKeys(composerKeys.send),
    now: useCommandKeys(composerKeys.sendNow),
    later: useCommandKeys(composerKeys.sendLater),
    newline: useCommandKeys(composerKeys.newline),
  };
  const texts =
    !noteWait && busy && queueMode === "now" && holdTexts ? { placeholder: holdTexts.placeholder(keys), sendLabel: holdTexts.sendLabel } : queueModeTexts(busy, queued, queueMode, keys, noteWait, queueBlocked);
  const chatSend = createChatSend({
    busy,
    queued,
    mode: queueMode,
    options: options.options,
    send: (body) => turnsApi.sendMessage(chatId, body),
    cancel: () => turnsApi.cancelChat(chatId),
    confirmStop,
    onStopping,
    beforeSend,
    afterSend,
    from,
  });
  return {
    placeholder: texts.placeholder,
    sendLabel: texts.sendLabel,
    /** 入力欄から送る（子チャットからの依頼の出どころを付ける） */
    submit: (message: OutgoingMessage, mode?: SendWhen) => chatSend.submit(message, mode, { viaComposer: true }),
    /** 入力欄の文ではないものを送る（定型文の列の「すぐ送る」・「もう一度送る」。出どころは付けない） */
    sendOther: (text: string, attachments: Attachment[]) => chatSend.submit({ text, attachments }),
    stop: () => void chatSend.stop(),
  };
}
