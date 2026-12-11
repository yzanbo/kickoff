import "./HeldEditComposer.css";
import { useEffect, type KeyboardEvent } from "react";
import { Pencil } from "lucide-react";
import type { Attachment, Chat } from "@shared/chat/types";
import { ApiError } from "@/foundation/ui/api/http";
import { alert } from "@/foundation/ui/kit/ask";
import { keyHints, matchKeyOf, useCommandKeys, withKey } from "@/foundation/ui/commands";
import { appendToDraft, Composer, composerKeys, focusDraft, useEditHold } from "@/features/composer/ui";
import { chatQueueApi } from "@/features/chat/ui";
import { endHeldEdit, heldEditDraft, takeFreshHeldEdit, type HeldEdit } from "./heldEdit";

/** 書き直す欄のキー（書き直しを保存する。チャット欄の「いま」「あとで」の送り方はない） */
const HELD_EDIT_KEYS = { submit: composerKeys.saveEdit };

/**
 * 預かった指示（「このやり取りが終わったら送ります」の吹き出し）を書き直すチャット欄。吹き出しの鉛筆で、ふつうのチャット欄と入れ替わって出る
 * （ふつうの欄は隠して残し、書きかけの文・添付はそのまま。終えたら戻る）。チャット欄と同じ部品なので、画像の添付・定型文・ほかのチャットの参照・
 * 音声入力がそのまま使える。保存（書き直しを保存するキー composer.saveEdit・送信ボタン）すると、その吹き出しの中身だけを差し替え、送る順は変えない（送信待ちの API の edit の命令）。
 * 書き直している間は、送る順が来てもその指示から後ろを送らずに待つ（預かりの書き直しを useEditHold で知らせ直す。送信待ちの書き直しと同じ）。
 * やめる（帯のボタン・書き直しをやめるキー composer.cancelEdit）と何も変えずに戻る。保存する前に送られてしまった（持ち時間で外れた・消した）ときは、書いた文と添付をふつうのチャット欄に移す。
 * 書き直しは画面を替える・開き直すでも残し（heldEdit.ts）、保存した・やめたら消す
 */
export function HeldEditComposer({ chat, edit, gone }: { chat: Chat; edit: HeldEdit; gone: boolean }) {
  // 書き直す文と添付（始めたときに指示の中身を入れてある。チャットごとに残す）
  const draft = heldEditDraft(chat.id);
  // 始めたばかりなら文の終わりにピントを置く（戻ったときに出ていた欄は、離れる前にピントがあったときだけ入力欄が戻す）
  useEffect(() => {
    if (takeFreshHeldEdit(chat.id)) focusDraft(draft, { end: true });
  }, [chat.id, draft]);
  // 書き直している間は送らずに待つよう知らせ続け、終えたら外す
  useEditHold(chat.id, [edit.id], tellHeldEditing);

  const cancel = () => endHeldEdit(chat.id);
  /** もう送られていた: 書いたものをふつうのチャット欄に移す（新しい指示として送り直せる） */
  const moveToComposer = async (text: string, attachments: Attachment[]) => {
    endHeldEdit(chat.id);
    appendToDraft(chat.id, text, attachments);
    await alert("この指示はもう送られていました", "書き直した文と添付は、チャット欄に移しました。");
  };
  const save = async (text: string, attachments: Attachment[]) => {
    if (gone) return moveToComposer(text, attachments);
    try {
      await chatQueueApi("POST /api/chats/:chatId/queue", { params: { chatId: chat.id }, body: { commands: [{ op: "edit", id: edit.id, text, attachments }] } });
      endHeldEdit(chat.id);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return moveToComposer(text, attachments);
      throw e;
    }
  };
  // 書き直しをやめるキーでやめる（候補の一覧・録音など、チャット欄が先に使ったキーは見ない）
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || !matchKeyOf(e, composerKeys.cancelEdit)) return;
    e.preventDefault();
    cancel();
  };
  const saveKey = useCommandKeys(composerKeys.saveEdit);
  const cancelKey = useCommandKeys(composerKeys.cancelEdit);
  const hints = keyHints([[saveKey, "保存"], [cancelKey, "やめる"]]);
  return (
    <div className="held-edit" onKeyDown={onKeyDown}>
      <Composer
        // 定型文は書き直す欄に入れる（すぐ送るは、書き直しでは入れるだけ = sendOther なし）。右クリックの定型文の列の切り替え・メーターは出さない
        place={{ projectId: chat.project_id, worktree: chat.worktree_path, chatId: chat.id, slots: { menu: false, meter: false } }}
        placeholder={withKey("書き直す文", hints)}
        send={{ submit: ({ text, attachments }) => save(text, attachments), label: "保存（送る順はそのまま）" }}
        fieldKeys={HELD_EDIT_KEYS}
        draft={draft}
        header={
          <div className={gone ? "held-edit-banner gone" : "held-edit-banner"}>
            <Pencil size={13} aria-hidden />
            <span className="held-edit-title">
              {gone ? "この指示はもう送られました。保存すると、書いた文をチャット欄に移します" : `預かった指示（${edit.position} 件目）を書き直しています。保存しても送る順はそのままです`}
            </span>
            <button type="button" className="btn" data-size="sm" onClick={cancel}>
              やめる
            </button>
          </div>
        }
      />
    </div>
  );
}

/** 書き直している預かった指示を知らせる（lane: now） */
const tellHeldEditing = (chatId: number, ids: string[]) => chatQueueApi("PUT /api/chats/:chatId/queue/editing", { params: { chatId }, body: { lane: "now", ids } });
