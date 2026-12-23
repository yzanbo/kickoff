// 録音のノートの上の行に出すもの（純粋な関数）: 録音の様子ごとの文と押せる操作、書かせない理由、時刻のリンクで鳴らせない理由
import { recorderAlertText, stopReasonText } from "@shared/meetingRecording/alerts";
import type { MeetingRecordingSummary } from "@shared/meetingRecording/types";
import { formatClock } from "@shared/meetingRecording/transcript";
import { elapsedOf } from "../statusModel";

/** 上の行の様子（tone は見た目の色。recording = 録っている・busy = 止めたあとの続き・done = 済んだ・warn = 話者を付けられなかったなど） */
export interface BannerModel {
  tone: "recording" | "busy" | "done" | "warn";
  text: string;
  /** 止まった理由（利用者が止めた・録っている間は null） */
  stopped: string | null;
  /** 「会議の録音を止める」を出す */
  canStop: boolean;
  /** 答えを待つ問いの文（止め忘れ・会議の終わり。「会議の録音を続ける」を出す。なければ null） */
  question: string | null;
  /** 録音中の知らせ（新しいほうから。privacy は「Mac の音の許可を開く」を添える） */
  notices: { id: string; text: string; privacy: boolean }[];
  /** 「話者の名前」を出す（話者を分けたあと） */
  canName: boolean;
  /** 「話者を分け直す」を出す（話者を付けられなかったとき） */
  canRediarize: boolean;
  /** 「続きを録る」を出す（録音中・止めた理由のないとき・ほかに録っているときは出さない） */
  canContinue: boolean;
  /** 「起こし直す」を出す、起こせていない区切りの数（0 なら出さない） */
  retry: number;
  /** 「AI でまとめる」を押せない理由（押せるなら null。出さないときは hidden） */
  summarize: { blocked: string | null } | "hidden";
  /** 「ライセンス」を出す（話者を付けている間。初めてならモデルを落とすので、その前の案内） */
  licenses: boolean;
}

/** 上の行に出す知らせの数（新しいほうから。マイクの切り替えが続いても行を長くしない） */
const SHOWN_NOTICES = 2;

/** 書かせない理由（録っている・止めたあとの続きの間。コアの addWriteHold と同じ間） */
export function lockOf(r: MeetingRecordingSummary | null | undefined): string | null {
  if (!r) return null;
  if (r.state === "recording") return "会議の録音中は見るだけです（止めるとすぐ直せます）";
  if (r.state === "processing" || r.state === "diarizing") return "話者を付け・文字を起こし終えるまで見るだけです";
  return null;
}

/** 時刻のリンクで鳴らせない理由（録っている間は音声がまだない・止めたあとはまとめ終えるまで） */
export function playBlockOf(r: MeetingRecordingSummary | null | undefined): string | null {
  if (!r) return null;
  if (r.state === "recording") return "会議の録音を止めると再生できます";
  if (r.state === "processing") return "音声をまとめています。少し待ってから押してください";
  return null;
}

/** 話者の数の文（「話者 3 人」） */
const speakersText = (r: MeetingRecordingSummary) => (r.speakers && r.speakers.labels.length > 0 ? `・話者 ${r.speakers.labels.length} 人` : "");

/** 上の行（hidden = AI に見せないノートの欄。「AI でまとめる」を出さない。current = いまの録音で、ほかの録音なら続きを録れない） */
export function bannerOf(r: MeetingRecordingSummary, now: number, hidden: boolean, current: MeetingRecordingSummary | null): BannerModel {
  const stopped = r.stop_reason ? stopReasonText(r.stop_reason) : null;
  const settled = r.state === "done" || r.state === "no_speakers";
  const recordingElsewhere = current !== null && current.id !== r.id;
  const base = {
    stopped,
    canStop: false,
    question: null,
    notices: [],
    canName: false,
    canRediarize: false,
    canContinue: settled && stopped !== null && !recordingElsewhere,
    retry: settled ? r.untranscribed : 0,
    licenses: r.state === "diarizing",
  };
  const busy = "話者を付けています";
  const summarize = (blocked: string | null) => (hidden ? ("hidden" as const) : { blocked });
  switch (r.state) {
    case "recording":
      return {
        ...base,
        tone: "recording",
        text: `会議の録音中 ${formatClock(elapsedOf(r, now))}`,
        canStop: true,
        question: r.question ? recorderAlertText(r.question.kind, null) : null,
        notices: r.notices
          .slice(-SHOWN_NOTICES)
          .reverse()
          .map((n) => ({ id: n.id, text: recorderAlertText(n.kind, n.detail), privacy: n.kind === "no_system_audio" })),
        summarize: summarize("会議の録音を止めてから押せます"),
      };
    case "processing":
      return { ...base, tone: "busy", text: "会議の録音を保存しています（残りを文字にしています）", summarize: summarize(busy) };
    case "diarizing":
      return { ...base, tone: "busy", text: "話者を付けています（初めてのときは話者分離のモデルをダウンロードします）", summarize: summarize(busy) };
    case "done":
      return { ...base, tone: "done", text: `会議の録音${speakersText(r)}`, canName: (r.speakers?.labels.length ?? 0) > 0, summarize: summarize(null) };
    case "no_speakers":
      return { ...base, tone: "warn", text: `話者を付けられませんでした${r.error ? `（${r.error}）` : ""}`, canRediarize: true, summarize: summarize(null) };
    case "failed":
      return { ...base, tone: "warn", text: r.error ?? "この録音の続きを扱えませんでした（音声は残しました）", summarize: summarize(null) };
  }
}

/**
 * 「AI でまとめる」でノートのチャットの入力欄に入れる頼み（送る前に直せる・定型文に替えられる）。ノートのチャットはふだんそのノートに書くので、
 * 別のファイルに書くことを言い切る。時刻をリンクにしないのは、ノートの名前を変えると音声の名前も変わり、まとめの中のリンクだけが切れるため
 */
export const SUMMARY_REQUEST =
  "この会議の文字起こしを、要約・決まったこと・ToDo（担当つき）・保留に分けて、このノートと同じフォルダの別ファイル「（このノートの名前）-まとめ.md」に書いてください。時刻を書くときは、リンクにせず文字で書いてください。";
