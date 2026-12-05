import { useCommandKeys } from "@/foundation/ui/commands";
import { composerKeys } from "./keys";
import { keyHints } from "./messageFieldModel";

/**
 * チャット欄と同じ送るキー・改行のキーの案内（「Enter で送信、⇧Enter で改行」）。新しいチャット・新しい子チャット・ノートのチャットの入力欄の薄い文に添える。
 * いまのキーから作り、キーのないものは省く（どちらもなければ空の文字）。sendAction は送るの言い方（欄ごとの文に合わせる）
 */
export function useSendKeyHints(sendAction = "送信"): string {
  const sendKey = useCommandKeys(composerKeys.send);
  const newlineKey = useCommandKeys(composerKeys.newline);
  return keyHints([[sendKey, sendAction], [newlineKey, "改行"]], "、");
}
