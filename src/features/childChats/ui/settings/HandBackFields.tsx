import { CHAT_EXPIRY_DAYS } from "@shared/chat/expiry";
import { HANDOFF_AFTER_ITEM_NAME, HANDOFF_VIA_ITEM_NAME } from "@shared/childChats/settingsNames";
import { HANDOFF_VIA_SHORT, HANDOFF_VIAS, type HandoffVia } from "@shared/chat/chatEvent";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/childChats/ui/storage";
import { HANDOFF_AFTER_LABELS, HANDOFF_AFTERS, type HandoffAfter } from "@shared/chat/handoff";
import { ChoiceField } from "@/foundation/ui/kit/ChoiceField";

/** 設定の「表示」の「親チャットに渡すとき」（子チャットの「親チャットに渡す」を押したときの渡し方。入力欄 / 今すぐ送る / 送信待ち） */
export function HandoffViaField() {
  const [value, setValue] = useSetting(storage.settings.handBackVia);
  return (
    <ChoiceField<HandoffVia>
      label={HANDOFF_VIA_ITEM_NAME.label}
      help="子チャットの「親チャットに渡す」（子チャットのカード・作業の終わりの行・子チャットの系譜の行）を押したときの渡し方です。最後の返答を、そのまま直接の親チャットに渡します。入力欄は親の入力欄の後ろに足して親を見せ（送るのは自分で）、今すぐ送るは親が作業していなければすぐ送り、作業中ならいまの作業に伝えます。送信待ちは親の送信待ちの最後に足します。ボタンの ▾ で、今回だけ別の渡し方を選べます。"
      value={value}
      onChange={setValue}
      options={HANDOFF_VIAS.map((via) => ({ value: via, label: HANDOFF_VIA_SHORT[via] }))}
    />
  );
}

/** 設定の「表示」の「親チャットに渡したあと」（渡したあとの子チャット。そのまま / アーカイブ / 削除） */
export function HandoffAfterField() {
  const [value, setValue] = useSetting(storage.settings.handBackAfter);
  return (
    <ChoiceField<HandoffAfter>
      label={HANDOFF_AFTER_ITEM_NAME.label}
      help={`「親チャットに渡す」で渡せたあとの子チャットの扱いです。アーカイブ・削除は、確かめてから行います（子チャットが作業中ならしません）。アーカイブしても、${CHAT_EXPIRY_DAYS} 日たつとゴミ箱に入ります。削除は今すぐ送る・送信待ちで渡したときだけで、入力欄に入れたときはアーカイブにします（送る前に依頼文が消えないように）。削除すると、その子チャットの孫チャットも一緒に消えます。ボタンの ▾ で、今回だけ別の扱いを選べます。`}
      value={value}
      onChange={setValue}
      options={HANDOFF_AFTERS.map((after) => ({ value: after, label: HANDOFF_AFTER_LABELS[after] }))}
    />
  );
}
