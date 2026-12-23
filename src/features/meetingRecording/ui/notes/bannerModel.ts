// 録音のノートの上の行に出すもの（純粋な関数）: いまの様子の行（main）と、気づいてほしい状態の黄色の行（alerts）、それぞれに置くボタン。
// 書かせない理由と、時刻のリンクで鳴らせない理由も
import { NO_SYSTEM_AUDIO_TEXT, recorderAlertText, stopReasonOf } from "@shared/meetingRecording/alerts";
import { afterStopWork } from "@shared/meetingRecording/noteRecordings";
import type { RECORDER_NOTICE_KINDS } from "@shared/meetingRecording/recorderProtocol";
import { formatClock } from "@shared/meetingRecording/transcript";
import type { MeetingRecordingSummary } from "@shared/meetingRecording/types";
import type { NoteQueue } from "@/features/chat/ui";
import { elapsedOf } from "@/features/meetingRecording/ui/statusModel";

/** 上の行のボタンの種類（stop = 会議の録音を止める / keep = 問いに「続ける」 / resume = 続きを録る / dismiss = 閉じる） */
export type BannerActionKind = "stop" | "keep" | "privacy" | "name" | "retranscribe" | "resume" | "rediarize" | "summarize" | "dismiss";

export interface BannerAction {
  kind: BannerActionKind;
  label: string;
  /** いちばん押してほしいもの（色を付ける。1 つの行に 1 つまで） */
  strong: boolean;
}

/** 止めたあとの続きの、いまいる所（保存 → 分析 → 終わり） */
export type AnalyzingStage = "saving" | "analyzing";

/** いまの様子の行（kind ごとに色と形が変わる。stopped は、黄色の行にしない止まった理由） */
type MainContent =
  | { kind: "recording"; clock: string; lines: { id: string; text: string }[] }
  /** clock は分析を始めてからの経過（保存中・まだ始めていなければ null）。last は最後の段階の名前。licenses は初めてのダウンロードの案内 */
  | { kind: "analyzing"; stage: AnalyzingStage; clock: string | null; last: string; sub: string | null; licenses: boolean }
  | { kind: "retranscribing"; sub: string | null }
  | { kind: "ready"; title: string; sub: string; stopped: string | null }
  | { kind: "no_speakers"; title: string; sub: string; reason: string | null; stopped: string | null }
  | { kind: "failed"; title: string; stopped: string | null }
  /** 見終えたあとの小さな表示 */
  | { kind: "settled"; title: string; stopped: string | null };

export type BannerMainModel = MainContent & { actions: BannerAction[] };

/** 黄色の行 1 つ */
export interface BannerAlert {
  id: string;
  title: string;
  sub: string | null;
  actions: BannerAction[];
}

export interface BannerModel {
  main: BannerMainModel;
  alerts: BannerAlert[];
}

export interface BannerInput {
  now: number;
  /** ノートのチャットに頼めるか（AI に見せないノート・隠しファイルでは false = 「AI でまとめる」とその案内を出さない） */
  canAsk: boolean;
  /** いまの録音（ほかの録音なら、続きを録れない） */
  current: MeetingRecordingSummary | null;
  /** ノートのチャットが預かっている指示（分からなければ undefined = ふだんの文） */
  queue?: Pick<NoteQueue, "count" | "start">;
}

/** 録音中の知らせの出し方（row = 録音が欠けるので黄色の行 / line = 赤い行の中の小さな文） */
const NOTICE_LOOKS: Record<(typeof RECORDER_NOTICE_KINDS)[number], "row" | "line"> = { disk_low: "row", no_system_audio: "row", mic_switched: "line" };
const noticeLook = (kind: string) => (Object.hasOwn(NOTICE_LOOKS, kind) ? NOTICE_LOOKS[kind as keyof typeof NOTICE_LOOKS] : "line");

/** 小さな文で出す知らせの数（新しいほうから。マイクの切り替えが続いても行を長くしない） */
const SHOWN_LINES = 2;

const STOP_LABEL = "会議の録音を止める";
const action = (kind: BannerActionKind, label: string, strong = false): BannerAction => ({ kind, label, strong });

/** 音声をノートの隣に置けたか（置けたときだけ長さが入る） */
const audioKept = (r: MeetingRecordingSummary) => r.audio_files[0]?.duration_ms != null;
const speakerCount = (r: MeetingRecordingSummary) => r.speakers?.labels.length ?? 0;

/** 書かせない理由（録っている・止めたあとの続きの間。コアの addWriteHold と同じ間） */
export function lockOf(r: MeetingRecordingSummary | null | undefined): string | null {
  if (!r) return null;
  if (r.state === "recording") return "会議の録音中は見るだけです（止めて、話者の分析が終わると直せます）";
  const work = afterStopWork(r);
  if (work === null) return null;
  return work === "retranscribing" ? "文字の起こし直しが終わるまで見るだけです" : "話者の分析が終わるまで見るだけです";
}

/** 時刻のリンクで鳴らせない理由（録っている間は音声がまだない・止めたあとはまとめ終えるまで） */
export function playBlockOf(r: MeetingRecordingSummary | null | undefined): string | null {
  if (!r) return null;
  if (r.state === "recording") return "会議の録音を止めると再生できます";
  if (r.state === "processing") return "音声をまとめています。少し待ってから押してください";
  return null;
}

/** 録音中の黄色の行: 問い・Mac の音・ディスク。同じ種類の知らせは 1 つだけ（Mac の音は、あきらめたほう（no_callbacks）を先に。ほかは新しいほう） */
function liveAlerts(r: MeetingRecordingSummary): BannerAlert[] {
  const alerts: BannerAlert[] = [];
  if (r.question) {
    const actions = [action("keep", "会議の録音を続ける", true), action("stop", STOP_LABEL)];
    alerts.push({ id: r.question.id, title: recorderAlertText(r.question.kind, null), sub: "答えがないと、自動で止まります", actions });
  }
  const rows = r.notices.filter((n) => noticeLook(n.kind) === "row");
  for (const kind of new Set(rows.map((n) => n.kind))) {
    const same = rows.filter((n) => n.kind === kind);
    const gaveUp = same.find((n) => n.detail === "no_callbacks");
    const { id, detail } = gaveUp ?? same[same.length - 1];
    if (kind !== "no_system_audio") {
      alerts.push({ id, title: recorderAlertText(kind, detail), sub: null, actions: [] });
      continue;
    }
    const sub = `いまはマイクの声だけを録っています。${gaveUp ? "" : "このままだと"}相手の声は残りません`;
    alerts.push({ id, title: NO_SYSTEM_AUDIO_TEXT, sub, actions: [action("privacy", "Mac の音の許可を開く", true)] });
  }
  return alerts;
}

/** 続きの間の案内（end = 「分析が終わる」など）。預かっている指示があればその数を、なければ先に頼めることを書く */
function waitingText(end: string, { canAsk, queue }: BannerInput): string | null {
  if (!canAsk) return null;
  if (!queue || queue.count === 0) return `「AI でまとめる」は先に頼めます。${end}と始まります`;
  const held = `依頼を ${queue.count} 件預かっています`;
  if (queue.start === "stopped") return `${held}。送信待ちを止めています`;
  return queue.start === "auto" ? `${held}。${end}と自動で始まります` : held;
}

function recordingContent(r: MeetingRecordingSummary, now: number): MainContent {
  const lines = r.notices.filter((n) => noticeLook(n.kind) === "line");
  const shown = lines.slice(-SHOWN_LINES).reverse();
  return { kind: "recording", clock: formatClock(elapsedOf(r, now)), lines: shown.map((n) => ({ id: n.id, text: recorderAlertText(n.kind, n.detail) })) };
}

function analyzingContent(r: MeetingRecordingSummary, stage: AnalyzingStage, input: BannerInput): MainContent {
  const since = stage === "analyzing" && r.diarizing_since ? Math.max(0, input.now - Date.parse(r.diarizing_since)) : null;
  const sends = input.canAsk && input.queue?.start === "auto" && input.queue.count > 0;
  return {
    kind: "analyzing",
    stage,
    clock: since === null ? null : formatClock(since),
    last: sends ? "AI に送る" : "完了",
    sub: waitingText("分析が終わる", input),
    licenses: stage === "analyzing",
  };
}

/** 話者を分けられなかったとき（音声を置けなかったなら「残っています」と書かず、その理由を出す。分け直しの失敗なら、前の話者と名前は消えていない） */
function noSpeakersContent(r: MeetingRecordingSummary, canAsk: boolean, stopped: string | null): MainContent {
  const title = "話者を分けられませんでした";
  if (!audioKept(r)) return { kind: "no_speakers", title, sub: r.error ?? "音声を残せませんでした", reason: null, stopped };
  const again = speakerCount(r) > 0;
  const kept = again ? "前に分けた話者と名前は残っています" : "文字起こしと音声は残っています";
  return { kind: "no_speakers", title: again ? "話者を分け直せませんでした" : title, sub: `${kept}${canAsk ? "。まとめも作れます" : ""}`, reason: r.error, stopped };
}

function contentOf(r: MeetingRecordingSummary, input: BannerInput, stopped: string | null): MainContent {
  const speakers = speakerCount(r);
  const settled = (title: string): MainContent => ({ kind: "settled", title, stopped });
  switch (r.state) {
    case "recording":
      return recordingContent(r, input.now);
    case "processing":
      return afterStopWork(r) === "retranscribing" ? { kind: "retranscribing", sub: waitingText("起こし直しが終わる", input) } : analyzingContent(r, "saving", input);
    case "diarizing":
      return analyzingContent(r, "analyzing", input);
    case "failed":
      return { kind: "failed", title: r.error ?? "この録音の続きを扱えませんでした（音声は残しました）", stopped };
    case "no_speakers":
      return r.result_seen ? settled(speakers > 0 ? `会議の録音・話者 ${speakers} 人` : "会議の録音・話者なし") : noSpeakersContent(r, input.canAsk, stopped);
    case "done":
      if (speakers === 0) return settled("会議の録音");
      if (r.result_seen) return settled(`会議の録音・話者 ${speakers} 人`);
      return { kind: "ready", title: `話者 ${speakers} 人に分けました`, sub: "名前を付けると、「話者 1」が実際の名前に変わります", stopped };
  }
}

/** 上の行（r は leadRecording で選んだ、そのノートの様子を表す録音）。「AI でまとめる」「閉じる」「続きを録る」は、行が重なってもどれか 1 つの行だけに置く */
export function bannerOf(r: MeetingRecordingSummary, input: BannerInput): BannerModel {
  const { canAsk, current } = input;
  const reason = r.stop_reason ? stopReasonOf(r.stop_reason) : null;
  const finished = r.state === "done" || r.state === "no_speakers";
  const kept = audioKept(r);
  // 「途中で止まった」行。分けられなかった・続けられなかったときはその行だけを出し、止まった理由は小さな文で添える
  const showStopped = reason !== null && reason.loud && !r.result_seen && r.state !== "recording" && r.state !== "failed" && r.state !== "no_speakers";
  const content = contentOf(r, input, reason && !showStopped ? reason.text : null);
  const settled = content.kind === "settled";

  const summarize = canAsk && content.kind !== "recording" ? [action("summarize", "AI でまとめる")] : [];
  const dismiss = action("dismiss", "閉じる");
  const canResume = finished && reason !== null && kept && (current === null || current.id === r.id);
  const resume = canResume ? [action("resume", "続きを録る", showStopped)] : [];

  const alerts = r.state === "recording" ? liveAlerts(r) : [];
  if (showStopped) {
    const title = kept ? `録音は ${formatClock(r.audio_files[0].duration_ms ?? 0)} で止まりました` : "録音は途中で止まりました";
    const sub = `${reason.because}${kept ? "。ここまでの音声と文字は残っています" : ""}`;
    alerts.push({ id: "stopped", title, sub, actions: [...resume, ...(settled ? [...summarize, dismiss] : [])] });
  }

  const actions = [
    ...(content.kind === "recording" ? [action("stop", STOP_LABEL, true)] : []),
    ...(finished && speakerCount(r) > 0 ? [action("name", "話者の名前", content.kind === "ready")] : []),
    ...(r.state === "no_speakers" && kept ? [action("rediarize", "話者を分け直す", content.kind === "no_speakers")] : []),
    // 起こし直しは、まとめた音声から切り出して行う
    ...(finished && kept && r.untranscribed > 0 ? [action("retranscribe", `起こし直す（${r.untranscribed} か所）`)] : []),
    ...(showStopped ? [] : resume),
    ...(settled && showStopped ? [] : summarize),
    ...(content.kind === "ready" || content.kind === "no_speakers" ? [dismiss] : []),
  ];
  return { main: { ...content, actions }, alerts };
}

/**
 * 「AI でまとめる」でノートのチャットの入力欄に入れる頼み（送る前に直せる・定型文に替えられる）。ノートのチャットはふだんそのノートに書くので、
 * 別のファイルに書くことを言い切る。時刻をリンクにしないのは、ノートの名前を変えると音声の名前も変わり、まとめの中のリンクだけが切れるため
 */
export const SUMMARY_REQUEST =
  "この会議の文字起こしを、要約・決まったこと・ToDo（担当つき）・保留に分けて、このノートと同じフォルダの別ファイル「（このノートの名前）-まとめ.md」に書いてください。時刻を書くときは、リンクにせず文字で書いてください。";
