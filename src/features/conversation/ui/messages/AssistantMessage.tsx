import type { ChatEventOf } from "@shared/chat/chatEvent";
import { PROVIDER_LABELS } from "@shared/settings/types";
import { cx } from "@/foundation/ui/lib/cx";
import { Markdown } from "@/foundation/ui/markdown/Markdown";
import { MarkdownOpenStateContext, type MarkdownOpenState } from "@/foundation/ui/markdown/markdownOpenState";
import { useMessageMenu } from "./useMessageMenu";
import { useOptionalChatScreen, CreatedChatMarks, openKey, setOpen, timelineView } from "@/features/chat/ui";
import { useProviderAtEvent } from "@/features/providerSwitch/ui";

/** AI の返答 1 つ（右クリックで、この返答だけをコピーできる） */
export function AssistantMessage({ event }: { event: ChatEventOf<"text"> }) {
  const data = event.data;
  const text = data.text;
  const menu = useMessageMenu(text, undefined, { rich: true, eventId: event.id });
  const screen = useOptionalChatScreen();
  const provider = useProviderAtEvent(event.chat_id, event.id);
  return (
    <>
      <div className={cx("assistant", Boolean(data.parent) && "sub")} id={`ev-${event.id}`} onContextMenu={menu.open}>
        {!data.parent && provider && <div className="assistant-provider muted small">{PROVIDER_LABELS[provider]}</div>}
        <MarkdownOpenStateContext.Provider value={detailsStateOf(event.chat_id, event.id)}>
          <Markdown>{text}</Markdown>
        </MarkdownOpenStateContext.Provider>
      </div>
      {/* この返答から聞いた子チャットの札 */}
      {screen && <CreatedChatMarks chatId={screen.chatId} eventId={event.id} />}
      {menu.element}
    </>
  );
}

/** たたむ部分の開閉を、チャットの見え方の店に覚える（会話の欄を作り直しても・休ませたタブに戻っても残る）。店は開け閉めするときに引く */
function detailsStateOf(chatId: number, eventId: number): MarkdownOpenState {
  return {
    toggled: (key) => timelineView(chatId).open.get().has(openKey.markdownDetails(eventId, key)),
    setToggled: (key, on) => setOpen(timelineView(chatId), openKey.markdownDetails(eventId, key), on),
  };
}
