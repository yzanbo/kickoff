// 録音のノートの上の行に出すもの（純粋な関数）: 録音の様子ごとの文と押せる操作、書かせない理由、時刻のリンクで鳴らせない理由
import type { MeetingRecordingSummary } from "@shared/meetingRecording/types";
import { formatClock } from "@shared/meetingRecording/transcript";

/** 止まった理由ごとの文（利用者が止めたときは出さない） */
const STOP_REASON_TEXTS: Record<string, string> = {
  unanswered: "止め忘れの問いに答えがなかったので止まりました",
  disk: "ディスクの空きが少なくなったので止まりました",
  disconnected: "Kickoff と 3 分つながらなかったので止まりました",
  sleep: "会議の録音はスリープで止まりました",
  terminated: "Mac の終了で止まりました",
  error: "会議の録音が途中で止まりました",
};

/** 上の行の様子（tone は見た目の色。recording = 録っている・busy = 止めたあとの続き・done = 済んだ・warn = 話者を付けられなかったなど） */
export interface BannerModel {
  tone: "recording" | "busy" | "done" | "warn";
  text: string;
  /** 止まった理由（利用者が止めた・録っている間は null） */
  stopped: string | null;
  /** 「会議の録音を止める」を出す */
  canStop: boolean;
  /** 「話者の名前」を出す（話者を分けたあと） */
  canName: boolean;
  /** 「話者を分け直す」を出す（話者を付けられなかったとき） */
  canRediarize: boolean;
  /** 「AI でまとめる」を押せない理由（押せるなら null。出さないときは hidden） */
  summarize: { blocked: string | null } | "hidden";
}

/** 書かせない理由（録っている・止めたあとの続きの間。コアの addWriteHold と同じ間） */
export function lockOf(r: MeetingRecordingSummary | null | undefined): string | null {
  if (!r) return null;
  if (r.state === "recording") return "会議の録音中は見るだけです（止めるとすぐ直せます）";
  if (r.state === "processing" || r.state === "diarizing") return "話者を付け終えるまで見るだけです";
  return null;
}

/** 時刻のリンクで鳴らせない理由（録っている間は音声がまだない・止めたあとはまとめ終えるまで） */
export function playBlockOf(r: MeetingRecordingSummary | null | undefined): string | null {
  if (!r) return null;
  if (r.state === "recording") return "会議の録音を止めると再生できます";
  if (r.state === "processing") return "音声をまとめています。少し待ってから押してください";
  return null;
}

/** 経過（録り始めから now まで。ms） */
export const elapsedOf = (r: MeetingRecordingSummary, now: number) => Math.max(0, now - Date.parse(r.started_at));

/** 話者の数の文（「話者 3 人」） */
const speakersText = (r: MeetingRecordingSummary) => (r.speakers && r.speakers.labels.length > 0 ? `・話者 ${r.speakers.labels.length} 人` : "");

/** 上の行（hidden = AI に見せないノートの欄。「AI でまとめる」を出さない） */
export function bannerOf(r: MeetingRecordingSummary, now: number, hidden: boolean): BannerModel {
  const stopped = r.stop_reason ? (STOP_REASON_TEXTS[r.stop_reason] ?? STOP_REASON_TEXTS.error) : null;
  const base = { stopped, canStop: false, canName: false, canRediarize: false };
  const busy = "話者を付けています";
  switch (r.state) {
    case "recording":
      return { ...base, tone: "recording", text: `会議の録音中 ${formatClock(elapsedOf(r, now))}`, canStop: true, summarize: hidden ? "hidden" : { blocked: "会議の録音を止めてから押せます" } };
    case "processing":
      return { ...base, tone: "busy", text: "会議の録音を保存しています（残りを文字にしています）", summarize: hidden ? "hidden" : { blocked: busy } };
    case "diarizing":
      return { ...base, tone: "busy", text: "話者を付けています（初めてのときは話者分離のモデルをダウンロードします）", summarize: hidden ? "hidden" : { blocked: busy } };
    case "done":
      return { ...base, tone: "done", text: `会議の録音${speakersText(r)}`, canName: (r.speakers?.labels.length ?? 0) > 0, summarize: hidden ? "hidden" : { blocked: null } };
    case "no_speakers":
      return { ...base, tone: "warn", text: `話者を付けられませんでした${r.error ? `（${r.error}）` : ""}`, canRediarize: true, summarize: hidden ? "hidden" : { blocked: null } };
  }
}

/** 「AI でまとめる」でノートのチャットの入力欄に入れる頼み（送る前に直せる・定型文に替えられる） */
export const SUMMARY_REQUEST = "この会議の文字起こしを、要約・決まったこと・ToDo（担当つき）・保留に分けて、ノートの先頭の「まとめ」に書いてください。";
