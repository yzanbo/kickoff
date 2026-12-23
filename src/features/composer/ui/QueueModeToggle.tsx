import "./QueueModeToggle.css";
import { ListPlus, MessageSquarePlus } from "lucide-react";
import { keyHints, useCommandKeys, withKey } from "@/foundation/ui/commands";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "./storage";
import { Segmented, type SegmentOption } from "@/foundation/ui/kit/Segmented";
import type { SendWhen } from "./composerKeys";
import { composerKeys } from "./keys";

/** チャット欄の案内に添えるキーの表示（キーの登録の一覧のいまのキー。キーのないものは null で、案内からその分を省く） */
export interface SendKeyLabels {
  /** 送る（composer.send） */
  send: string | null;
  /** 作業中なら「いま」で送る（composer.sendNow） */
  now: string | null;
  /** 「あとで」で送る（composer.sendLater） */
  later: string | null;
  /** 改行（composer.newline） */
  newline: string | null;
}

/**
 * 作業中に送ったときの扱いの選択肢。いつ送るかの対で「あとで ｜ いま」と短く見せる（送信待ちに足す・いまのやり取りに追加の指示として送る、は長いので説明へ）。
 * 押すと送るボタンに見えないよう、アイコン（あとで = リスト・いま = 吹き出し。送るの矢印は使わない）に文字を添えた切り替えにし、
 * マウスを乗せたときの説明に、どちらを選んでいても使えるショートカットのキーを添える（キーがなければ添えない）。
 * 作業していないが送信待ちが残っている（止めている）ときは、値・文字は作業中と同じで説明だけ変える（同じ保存の値で覚える。
 * 「いま」は送信待ちより先にいま送り、「あとで」は送信待ちの最後に足す）
 */
function queueModeOptions(busy: boolean, laterKey: string | undefined, nowKey: string | undefined): SegmentOption<SendWhen>[] {
  return [
    {
      value: "later",
      label: "あとで",
      icon: ListPlus,
      tip: busy ? "あとで送る（送信待ちに足し、いまの作業が終わったら順に送ります）" : "あとで送る（送信待ちの最後に足します）",
      keys: laterKey,
    },
    {
      value: "now",
      label: "いま",
      icon: MessageSquarePlus,
      tip: busy ? "いま送る（作業を止めずに、いまのやり取りへ追加の指示として送ります。AI は手順の切れ目で読みます）" : "いま送る（送信待ちより先に、いま送ります）",
      keys: nowKey,
    },
  ];
}

/** 作業中・送信待ちがあるときに送ったときの扱い（いま / あとで。どのチャットでも同じで、分割したペインのチャット欄どうしでもそろう。初めは「いま」） */
export const useQueueMode = () => useSetting(storage.settings.queueMode);

/** チャット欄の送り方の切り替え（あとで / いま。作業中と、送信待ちを止めているときで説明だけ変える） */
export function QueueModeToggle({ busy, value, onChange }: { busy: boolean; value: SendWhen; onChange: (mode: SendWhen) => void }) {
  const sendKey = useCommandKeys(composerKeys.send);
  const laterKey = useCommandKeys(composerKeys.sendLater) ?? undefined;
  const nowKey = useCommandKeys(composerKeys.sendNow) ?? undefined;
  return (
    <Segmented<SendWhen>
      value={value}
      options={queueModeOptions(busy, laterKey, nowKey)}
      onChange={onChange}
      label={`${busy ? "作業中に" : "送信待ちがあるときに"}${sendKey ? ` ${sendKey} で` : ""}送ったときの扱い`}
      look="toggle" className="queue-mode"
    />
  );
}

/** 「キー で〜」（キーがなければ「〜」だけにして、文がそのまま続くようにする） */
const byKey = (key: string | null, action: string) => (key ? `${key} で${action}` : action);

const LATER_LAST_LABEL = "あとで送る（送信待ちの最後に）";

/**
 * ノートの準備を待つ間の案内と送信ボタンの名前（wait = 「〇〇が終わったら」までの文。送り方に関係なく送信待ちに入るので、キーごとの違いは書かない）。
 * blocked = 準備が終わっても自動では送られない（送信待ちを止めているなど）ので、送るとは書かない
 */
export const noteWaitTexts = (wait: string, blocked = false) =>
  blocked ? { placeholder: "すぐには送らず、送信待ちの最後に足します", sendLabel: LATER_LAST_LABEL } : { placeholder: `${wait}、順に送ります`, sendLabel: "あとで送る" };

/** チャット欄の案内と送信ボタンの名前（ノートの準備を待つか・作業中か・送信待ちがあるか・送り方で変える。キーの部分は、いまのキーから作る） */
export function queueModeTexts(busy: boolean, queued: boolean, mode: SendWhen, keys: SendKeyLabels, noteWait: string | null = null, queueBlocked = false): { placeholder: string; sendLabel?: string } {
  if (noteWait) return noteWaitTexts(noteWait, queueBlocked);
  const sendNow = byKey(keys.send, "いま送ります");
  const sendLater = byKey(keys.send, "あとで送ります");
  // もう一方の送り方のキー（括弧の中の補いの後ろに足す）
  const orLater = keys.later ? `。${keys.later} であとで送る` : "";
  const orNow = keys.now ? `。${keys.now} でいま送る` : "";
  if (busy)
    return mode === "now"
      ? { placeholder: `作業中です。${sendNow}（止めずに、いまのやり取りに足す${orLater}）`, sendLabel: "いま送る（止めずに）" }
      : { placeholder: `作業中です。${sendLater}（終わったら順に送る${orNow}）`, sendLabel: "あとで送る" };
  if (queued)
    return mode === "now"
      ? { placeholder: `送信待ちがあります。${sendNow}（送信待ちより先に${orLater}）`, sendLabel: "いま送る（送信待ちより先に）" }
      : { placeholder: `送信待ちがあります。${sendLater}（送信待ちの最後に足す${orNow}）`, sendLabel: LATER_LAST_LABEL };
  const hints = keyHints([[keys.send, "送信"], [keys.newline, "改行"]], "、");
  return { placeholder: withKey("続けて指示する", hints) };
}
