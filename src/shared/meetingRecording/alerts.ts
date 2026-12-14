// 会議の録音の知らせの文（録音のノートの上の行・メニューバー・Mac の通知の 3 か所で同じ文にする）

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
      return "Mac の音を録れていません（許可を確かめてください）";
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

/** 止まった理由ごとの文（利用者が止めたときは出さない。知らない理由は error の文） */
const STOP_REASON_TEXTS: Record<string, string> = {
  unanswered: "止め忘れの問いに答えがなかったので止まりました",
  disk: "ディスクの空きが少なくなったので止まりました",
  disconnected: "Kickoff が閉じたので止まりました",
  sleep: "会議の録音はスリープで止まりました",
  terminated: "Mac の終了で止まりました",
  error: "会議の録音が途中で止まりました",
  [INCOMPATIBLE_STOP_REASON]: "Kickoff の作り直しで止まりました",
};

export const stopReasonText = (reason: string) => STOP_REASON_TEXTS[reason] ?? STOP_REASON_TEXTS.error;

/** 止まった知らせに、続きの録り方を添える（Mac の通知は押すと Kickoff を開くだけなので、ボタンの場所を書く） */
export const withContinueHint = (text: string) => `${text}。録音のノートの上の行の「続きを録る」で、同じノートの続きに録れます`;

/** マイクの許可がないときの文の頭（メインが録り始められなかった理由に使い、画面はこの頭で「システム設定を開く」を出す） */
export const MICROPHONE_DENIED_TEXT = "マイクの許可がありません";

/** 開けるシステム設定の許可の項目（microphone = マイク / system_audio = 画面と“システムオーディオ”の録音） */
export const PRIVACY_PANES = ["microphone", "system_audio"] as const;
export type PrivacyPane = (typeof PRIVACY_PANES)[number];
