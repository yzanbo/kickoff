// メインから見た会議の録音の様子と、終わり方ごとの扱い（純粋な関数。録音のコマンドとつなぐのは recorderLink.ts、組み立ては index.ts）
import { MICROPHONE_DENIED_TEXT, type PrivacyPane } from "@shared/meetingRecording/alerts";
import { RECORDER_SILENCE_MS, type RecorderEvent, type RecorderNotice, type RecorderQuestion, type RecorderState } from "@shared/meetingRecording/recorderProtocol";
import type { QuitQuestion, QuitReason } from "@/foundation/desktop/app/quitConfirm";

/** 動いている録音 1 つ（録音のコマンドから届いた知らせで移す。止まった・始められなかったら null） */
export interface RecorderSession {
  id: string;
  pid: number;
  /** recording = 録っている / finishing = 止めて、最後の区切りとまとめを書いている（書き終えたら録音のコマンドが自分で終わる） */
  phase: "recording" | "finishing";
  /** 最後に届いた経過（ms）と、それを受けたメインの時刻（ms）。間は受けた時刻から足して描く（毎秒は届かないため） */
  elapsedMs: number;
  elapsedAt: number;
  /** 答えを待つ問い（止め忘れ・会議の終わり） */
  question: RecorderQuestion | null;
  /** 録音中に出た知らせ（出た順。Kickoff がいない間に出た分も、つないだときの状態で届く） */
  notices: RecorderNotice[];
}

const fromState = (state: RecorderState, now: number): RecorderSession | null =>
  state.state === "recording" || state.state === "finishing"
    ? { id: state.id, pid: state.pid, phase: state.state, elapsedMs: state.elapsed_ms, elapsedAt: now, question: state.question, notices: state.notices ?? [] }
    : null;

/** いまの経過（録っている間は、最後に受けた経過に受けてからの時間を足す） */
export const elapsedOf = (session: RecorderSession, now: number): number => (session.phase === "recording" ? session.elapsedMs + Math.max(0, now - session.elapsedAt) : session.elapsedMs);

/** 届いた知らせから次の様子を決める（状態が丸ごと届けば入れ替え、止まったら null） */
export function sessionAfter(session: RecorderSession | null, event: RecorderEvent, now: number): RecorderSession | null {
  if (event.type === "welcome" || event.type === "state") return fromState(event.state, now);
  if (event.type === "stopped") return null;
  if (!session) return null;
  switch (event.type) {
    case "alive":
      return { ...session, elapsedMs: event.elapsed_ms, elapsedAt: now };
    case "question":
      return { ...session, question: event.question };
    case "notice":
      return { ...session, notices: [...session.notices, event.notice] };
    case "question_cleared":
      return session.question?.id === event.id ? { ...session, question: null } : session;
    case "finishing":
      return session.phase === "finishing" ? session : { ...session, phase: "finishing", elapsedMs: elapsedOf(session, now), elapsedAt: now };
    default:
      return session;
  }
}

/** 録音のコマンドがつながっていると見なせるか（最後に何か届いてから RECORDER_SILENCE_MS 以内。固まった相手を、つながっていると見なさない） */
export const recorderAlive = (lastHeardAt: number | null, now: number): boolean => lastHeardAt !== null && now - lastHeardAt < RECORDER_SILENCE_MS;

/** 時計の文字（1:02:03・12:34。録音のコマンドのメニューバーの項目と同じ形） */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const mm = String(Math.floor(s / 60) % 60).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mm}:${ss}` : `${Math.floor(s / 60)}:${ss}`;
}

/**
 * 終わり方ごとの録音のコマンドの扱い。stop = 止めてまとめさせる / terminate = SIGTERM で、まとめずにそこまでを保存して止める /
 * detach = つながりを閉じるだけで録音は続ける（録音のコマンドが自分のメニューバーの項目を出し、3 分つながらなければ保存して止める）/ none = 何もしない
 * - ⌘Q など: 聞いたうえで止める（Kickoff を閉じたあとに裏で録り続けない）
 * - Mac の終了・再起動・ログアウト: 聞かずに止め、まとめは次に開いたときに続ける（Mac が待たないため）
 * - アプリの中の更新・シグナル（開発版の作り直し・端末の Ctrl+C）: 録音を続け、開き直した Kickoff がつなぎ直す
 * - 止めてまとめている最中は、どの終わり方でも切り離す（録音のコマンドが書き終えて自分で終わる）
 */
export function recorderQuitAction(reason: QuitReason, session: RecorderSession | null): "stop" | "terminate" | "detach" | "none" {
  if (!session) return "none";
  if (session.phase !== "recording") return "detach";
  if (reason === "user") return "stop";
  return reason === "system" ? "terminate" : "detach";
}

/** ⌘Q などで録音中のときに聞く文（作業中のチャットと重なれば、土台が 1 つのダイアログにまとめる） */
export const recordingQuitQuestion = (elapsedMs: number): QuitQuestion => ({
  message: `会議の録音中です（${clockText(elapsedMs)}）`,
  detail: "終了すると会議の録音を止めて保存します。文字起こしの残りは、次に起動したときに続けます。",
  quitLabel: "会議の録音を止めて終了",
});

/** 録音のコマンドが始められなかった理由（recorder.json の error）を、画面に出す文にする */
export function spawnErrorText(code: string): string {
  if (code === "microphone_denied") return `${MICROPHONE_DENIED_TEXT}。システム設定の「プライバシーとセキュリティ」→「マイク」で Kickoff をオンにしてください`;
  if (code === "already_running") return "会議の録音はもう動いています";
  return `会議の録音を始められませんでした（${code}）`;
}

/** システム設定の許可の項目の URL（microphone = マイク / system_audio = 画面と“システムオーディオ”の録音。Mac の音の許可はここに並ぶ） */
export const PRIVACY_URLS: Record<PrivacyPane, string> = {
  microphone: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
  system_audio: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
};
