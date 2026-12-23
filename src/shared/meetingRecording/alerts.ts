// 会議の録音の知らせの文（録音のノートの上の行・メニューバー・Mac の通知の 3 か所で同じ文にする）
import type { RecorderStopReason } from "./recorderProtocol";

/** 相手の声が残らない見込みの知らせの文（通知とメニューバーは、直し方を添える） */
export const NO_SYSTEM_AUDIO_TEXT = "Mac の音を録れていません";

/** 問い（RECORDER_QUESTION_KINDS）と知らせ（RECORDER_NOTICE_KINDS）の文。detail は知らせに添えた値（残りの分・マイクの名前） */
export function recorderAlertText(kind: string, detail: string | null): string {
  switch (kind) {
    case "idle":
      return "話し声がありません。会議の録音を続けますか？";
    case "meeting_ended":
      return "会議が終わったようです。止めますか？";
    case "disk_low":
      return `ディスクの空きが少なくなっています（残り ${detail ?? "?"} 分ほど）`;
    case "no_system_audio":
      return `${NO_SYSTEM_AUDIO_TEXT}（許可を確かめてください）`;
    case "mic_switched":
      return `マイクを「${detail ?? "?"}」に切り替えました`;
    default:
      return kind;
  }
}

/**
 * 録音のコマンドと話せない古い形だったので、Kickoff が止めた（コアだけが付ける止まった理由。録音のコマンドの RECORDER_STOP_REASONS にはない）
 */
export const INCOMPATIBLE_STOP_REASON = "incompatible";

/** 止まった理由の出し方 */
interface StopReason {
  /** 1 文（Mac の通知と、上の行に添える小さな文） */
  text: string;
  /** 「録音は 0:32:05 で止まりました」のあとに置く理由（「止まりました」をくり返さない） */
  because: string;
  /** 上の行で、目立つ行にして知らせる（録れていない所があるかもしれない）。false は会議が終わったあとのふつうの止まり方なので、小さな文だけ */
  loud: boolean;
}

/** 止まった理由ごとの出し方（利用者が止めたときは出さない。知らない理由は error） */
const STOP_REASONS: Record<Exclude<RecorderStopReason, "user"> | typeof INCOMPATIBLE_STOP_REASON, StopReason> = {
  unanswered: { text: "止め忘れの問いに答えがなかったので止まりました", because: "止め忘れの問いに答えがなかったためです", loud: false },
  disk: { text: "ディスクの空きが少なくなったので止まりました", because: "ディスクの空きが少なくなったためです", loud: true },
  disconnected: { text: "Kickoff が閉じたので止まりました", because: "Kickoff が閉じたためです", loud: true },
  sleep: { text: "会議の録音はスリープで止まりました", because: "Mac がスリープしたためです", loud: true },
  terminated: { text: "Mac の終了で止まりました", because: "Mac が終了したためです", loud: true },
  error: { text: "会議の録音が途中で止まりました", because: "録音を続けられなくなったためです", loud: true },
  [INCOMPATIBLE_STOP_REASON]: { text: "Kickoff の作り直しで止まりました", because: "Kickoff を作り直したためです", loud: true },
};

export const stopReasonOf = (reason: string): StopReason => (Object.hasOwn(STOP_REASONS, reason) ? STOP_REASONS[reason as keyof typeof STOP_REASONS] : STOP_REASONS.error);

export const stopReasonText = (reason: string) => stopReasonOf(reason).text;

/** 止まった知らせに、続きの録り方を添える（Mac の通知は押すと Kickoff を開くだけなので、ボタンの場所を書く） */
export const withContinueHint = (text: string) => `${text}。録音のノートの上の行の「続きを録る」で、同じノートの続きに録れます`;

/** マイクの許可がないときの文の頭（メインが録り始められなかった理由に使い、画面はこの頭で「システム設定を開く」を出す） */
export const MICROPHONE_DENIED_TEXT = "マイクの許可がありません";

/** 開けるシステム設定の許可の項目（microphone = マイク / system_audio = 画面と“システムオーディオ”の録音） */
export const PRIVACY_PANES = ["microphone", "system_audio"] as const;
export type PrivacyPane = (typeof PRIVACY_PANES)[number];
