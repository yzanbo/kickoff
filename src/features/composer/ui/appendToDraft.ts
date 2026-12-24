// チャットの入力欄に外から文を入れる関数: 後ろに文（と添付）を足す（右の欄・別ウィンドウの「チャットに追加」・右クリックの「メインのチャット」・ノートの添付・「AI に渡す」・子チャットの答えで共通）・
// ⌘K を開いたときのキャレットの位置に入れる（⌘K の定型文）
import type { Attachment } from "@shared/chat/types";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { postToMainWindow } from "@/foundation/ui/navigation/mainWindow";
import { windowBus, type WindowBus } from "@/foundation/ui/navigation/windowBus";
import { showToast } from "@/foundation/ui/kit/toast";
import { chatTargetName, knownChat, openChat, screenOfChat } from "@/features/chat/ui";
import { appendDraft, chatComposerDraft } from "./composerDraft";
import { composerFieldOf, focusComposer, focusFieldAt } from "./composerFields";
import { spliceText } from "@shared/composer/spliceText";

/**
 * そのチャットの下書きの後ろに足す（送るのは自分で）。このウィンドウにそのチャットの画面があれば、その入力欄にピントを移す（focus: false なら移さない）。
 * flash: true なら、入力欄の枠を一瞬光らせる（入れたことに気づけるように）。
 * 画面がなければ、別ウィンドウの中からはメインのウィンドウに頼み、メインのウィンドウでは足したことを「〇〇に追加しました［開く］」と知らせる（画面は移さない。notify: false なら知らせない）
 */
export function appendToDraft(chatId: number, text: string, attachments: readonly Attachment[] = [], opts: { focus?: boolean; notify?: boolean; flash?: boolean } = {}) {
  const screen = screenOfChat(chatId);
  if (!screen && isPopoutWindow()) return postToMainWindow("appendToDraft", { chatId, text, attachments: [...attachments] });
  appendDraft(chatComposerDraft(chatId), text, attachments);
  if (screen) {
    if (opts.focus !== false) focusComposer(chatId, { end: true, flash: opts.flash });
    return;
  }
  if (opts.notify === false) return;
  const chat = knownChat(chatId);
  showToast(`${chatTargetName(chat)}に追加しました`, chat ? { label: "開く", run: () => openChat(chat) } : undefined);
}

/** このウィンドウの、そのチャットの画面の入力欄（なければ null） */
function chatFieldOf(chatId: number): HTMLTextAreaElement | null {
  const screen = screenOfChat(chatId);
  return screen ? composerFieldOf(chatComposerDraft(chatId), screen.root.current) : null;
}

/**
 * そのチャットの入力欄の、いまのキャレット（選んだ範囲）に、あとで文を入れる関数（⌘K の定型文。⌘K を開いたときに作る）。
 * 入れ方は定型文の列のピルと同じ（選んだ範囲は置き換え、入れた後ろにキャレットを置き、枠を光らせる）。
 * 位置を先に覚えるのは、⌘K を閉じてピントが欄に戻るときにキャレットが動くため。入れるときに欄がない・欄の文が変わっていたら、下書きの後ろに足す（appendToDraft）
 */
export function caretInserter(chatId: number): (text: string) => void {
  const opened = chatFieldOf(chatId);
  const saved = opened && { value: opened.value, start: opened.selectionStart, end: opened.selectionEnd };
  return (text) => {
    const el = chatFieldOf(chatId);
    if (!el || !saved || el.value !== saved.value) return appendToDraft(chatId, text, [], { flash: true });
    const next = spliceText(saved.value, saved, text);
    chatComposerDraft(chatId).write({ text: next.text });
    focusFieldAt(el, next.caret);
  };
}

/**
 * 別ウィンドウから頼まれた足し込みを受け始める（起動したときに 1 回）。受けるのはメインのウィンドウだけ:
 * 頼みはどのウィンドウにも届くので、別ウィンドウも受けると、そのチャットの画面を持たない別ウィンドウがまたメインに頼み、別ウィンドウどうしで頼み合って止まらなくなる
 */
export function startComposerDrafts(bus: WindowBus = windowBus): void {
  if (isPopoutWindow()) return;
  bus.on("appendToDraft", ({ chatId, text, attachments }) => appendToDraft(chatId, text, attachments));
}
