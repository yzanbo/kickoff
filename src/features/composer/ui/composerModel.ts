// 入力欄の束（送る関数と作業中の様子）と、送れるかの決まり（純粋。React に依存しない）
import type { LucideIcon } from "lucide-react";
import type { Attachment } from "@shared/chat/types";
import type { SendWhen } from "./composerKeys";

/** 送るもの（入力欄の文と添付） */
export interface OutgoingMessage {
  text: string;
  attachments: Attachment[];
}

/** 送信ボタンの右のボタン・右クリックで選ぶ、ほかの送り先（子チャットに送るなど）。作業中でも送れる */
export interface SendTarget {
  label: string;
  icon?: LucideIcon;
  /** 組の見出し（同じ見出しの項目を続けて並べる） */
  group?: string;
  title?: string;
  submit: (message: OutgoingMessage) => Promise<void>;
}

/** 送信ボタンの右に置く、ほかの送り先を選ぶボタンとそのメニュー（送信ボタンの右クリックでも同じメニューを開く） */
export interface SendMenu {
  /** ボタンの名前（読み上げ） */
  label: string;
  icon: LucideIcon;
  /** ボタンの説明 */
  title: string;
  targets: readonly SendTarget[];
}

/** 入力欄の送る関数と作業中の様子（置く側が渡す） */
export interface ComposerSend {
  /** 作業中（送ると、いま / あとでの送り方で送る。送り方の切り替えを出す） */
  busy?: boolean;
  /** 停止を頼んで、止まるのを待っている */
  stopping?: boolean;
  /** 会話の圧縮中（中断のボタンを出さず、右下をふだんの見た目にする） */
  compacting?: boolean;
  /** 止めている送信待ちがある（作業していなくても、すぐ送る / ためておくを選ぶ） */
  holdsQueue?: boolean;
  /** 入力欄から送る。mode はキーで決めたとき（composer.sendNow = now・composer.sendLater = later。省けば切り替えのとおり）。SendCancelled ならやめただけ */
  submit: (message: OutgoingMessage, mode?: SendWhen) => Promise<void>;
  /** 入力欄の文でないもの（定型文の「すぐ送る」）を送る。省けば定型文は入れるだけ */
  sendOther?: (text: string) => Promise<void>;
  /** 中断（省けば中断のボタンを出さない） */
  stop?: () => void;
  /** 送信ボタンの右のボタンで選ぶ、ほかの送り先（省けば・空ならボタンを出さない） */
  sendMenu?: SendMenu;
  /** 送信ボタンの説明（省けば既定の文） */
  label?: string;
  /** 送れない理由（あれば送信ボタン・送るキー・ほかの送り先で送らず、送信ボタンの説明をこの文にする。書くことはできる） */
  blocked?: string;
}

/**
 * 送れるか: 作業中・止めている送信待ちがあるときは送り方を選んで送る（queueing）。アップロードの途中・送っている途中は送らない。
 * 送信ボタン・送るキーは、書いているか録音中のとき（録音中は起こした文を入れてから送る）。ほかの送り先は書いていれば作業中でも。
 * 送れない理由（blocked）があれば、どれでも送らない
 */
export function composerModel(i: { text: string; attachments: number; uploading: boolean; sending: boolean; busy: boolean; holdsQueue: boolean; recording: boolean; blocked: boolean }) {
  const queueing = i.busy || i.holdsQueue;
  const hasContent = i.text.trim() !== "" || i.attachments > 0;
  const ready = !i.uploading && !i.sending && !i.blocked;
  return { queueing, hasContent, ready, canSend: (hasContent || i.recording) && ready, viaReady: ready && hasContent && !i.recording };
}
