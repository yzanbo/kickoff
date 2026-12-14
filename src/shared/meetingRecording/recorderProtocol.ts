// 会議の録音のコマンド（native/kickoff-recorder）と話す形。メインとコアが UNIX ソケットで 1 行 1 JSON を送り・受ける。
// Swift の側（State.swift の protocolVersion・stateFormat と、送る・受ける type の名前）と同じにする（変えるときは両方を同じコミットで直す。
// 形を変えたらバージョンを上げ、新しい Kickoff は 1 つ前の形まで話す）
import type { MeetingRecordingSource } from "./types";

/** やり取りの形のバージョン（録音のコマンドが welcome で名乗る） */
export const RECORDER_PROTOCOL_VERSION = 1;
/** 状態のファイル（<id のフォルダ>/recorder.json）の形のバージョン */
export const RECORDER_STATE_FORMAT = 1;

/** 会議の録音のフォルダ（MEETING_RECORDING_DATA_FOLDER）の中のソケットの名前。録音は同時に 1 つなので 1 つだけ */
export const RECORDER_SOCKET_NAME = "recorder.sock";
/**
 * 合言葉のファイル（会議の録音のフォルダの中。0600）。メインが起こすたびに新しく作って fd 3 でも渡し、メインとコアはつなぐときにここから読む
 * （メイン・コアが作り直されても、動いている録音のコマンドにつなぎ直すため）
 */
export const RECORDER_SECRET_FILE = "recorder.secret";
/** 相手が送る間（ms）と、黙ったまま切る・つながっていないと見なす長さ（ms）。Swift の Timings の heartbeat・clientSilence と同じ */
export const RECORDER_PING_MS = 10_000;
export const RECORDER_SILENCE_MS = 30_000;
/** id のフォルダの中の、状態・まとめた音声の名前（区切りは seg-0001.caf から） */
export const RECORDER_STATE_FILE = "recorder.json";
export const RECORDER_AUDIO_FILE = "audio.m4a";

/** 止まった理由（user = 利用者が止めた / unanswered = 止め忘れ・会議の終わりの問いに答えなかった / disk = ディスクの空きが尽きる前 /
 * disconnected = Kickoff のメインがいなくなった（閉じた・落ちた・固まった） / sleep = Mac が眠る前 / terminated = Mac の終了・ログアウト・シグナル（まとめていない）/ error = 録れなくなった） */
export const RECORDER_STOP_REASONS = ["user", "unanswered", "disk", "disconnected", "sleep", "terminated", "error"] as const;
export type RecorderStopReason = (typeof RECORDER_STOP_REASONS)[number];

/** 答えを待つ問い（idle = 話し声がないまま続いた / meeting_ended = 会議のアプリがマイクを放したまま続いた）。答えなければ stop_ms で止まる */
export const RECORDER_QUESTION_KINDS = ["idle", "meeting_ended"] as const;
/** 答えを待たない知らせ（disk_low = 残り 30 分を切った。detail は残りの分 / no_system_audio = Mac の音の許可がない見込み / mic_switched = 既定のマイクに付いていった。detail は装置の名前） */
export const RECORDER_NOTICE_KINDS = ["disk_low", "no_system_audio", "mic_switched"] as const;

/** 区切り 1 つ。時刻は録音の頭からのミリ秒、話し声の範囲は区切りのファイルの頭からのミリ秒（[頭, 終わり]） */
export interface RecorderSegment {
  index: number;
  /** id のフォルダの中のファイルの名前（左 = マイク・右 = アプリの音の 16bit PCM の CAF。アプリが「なし」なら 1 チャンネル） */
  file: string;
  start_ms: number;
  end_ms: number;
  /** app はアプリが「なし」のとき null */
  speech: { mic: [number, number][]; app: [number, number][] | null };
}

export interface RecorderQuestion {
  id: string;
  kind: string;
  /** 聞いた所・答えがなければ止める所（録音の頭からのミリ秒） */
  asked_ms: number;
  stop_ms: number;
}

export interface RecorderNotice {
  id: string;
  kind: string;
  at_ms: number;
  detail: string | null;
}

/** 録音の状態（welcome・state・stopped で返り、recorder.json に残る。どのノート宛てかはコアが DB に持つ） */
export interface RecorderState {
  format: number;
  protocol: number;
  id: string;
  pid: number;
  /** id のフォルダの絶対パス */
  dir: string;
  /** finishing = 止めて、最後の区切りとまとめを書いている / failed = 始められなかった（recorder.json だけ。format・protocol・pid・state・error のほかは書かれない） */
  state: "recording" | "finishing" | "stopped" | "failed";
  started_at: string;
  source: { kind: "none" } | { kind: "all" } | { kind: "app"; bundle_id: string };
  channels: 1 | 2;
  sample_rate: number;
  elapsed_ms: number;
  segments: RecorderSegment[];
  /** 0 で埋めた途切れ（マイクの切り替え・装置の作り直しなど。録音の時刻は Mac の時計に合ったまま） */
  gaps: { at_ms: number; length_ms: number; cause: string }[];
  notices: RecorderNotice[];
  question: RecorderQuestion | null;
  /** 選んだアプリが動いているか（アプリを選んでいなければ null。false のときは「音を待っています」と出す） */
  app_running: boolean | null;
  mic: string | null;
  stop_reason: RecorderStopReason | null;
  /** まとめた音声の名前（まとめていなければ null。terminated・sleep はまとめずに止まるので、次に開いたときに merge を流す） */
  audio: string | null;
  error: string | null;
  /** つながっている相手（main・core） */
  clients: string[];
}

/** Kickoff から録音のコマンドへ（hello は初めの 1 行だけ。どの相手も 10 秒ごとに何かを送る。黙ったまま 30 秒で切られる） */
export type RecorderRequest =
  | { type: "hello"; version: number; role: "main" | "core"; secret: string }
  | { type: "ping" }
  | { type: "status" }
  /** どの形のバージョンでも変えない最小の指示（話せない古い録音のコマンドにも送る） */
  | { type: "stop" }
  /** 止め忘れ・会議の終わりの問いに「続ける」と答える */
  | { type: "continue" };

/** 録音のコマンドから Kickoff へ */
export type RecorderEvent =
  | { type: "welcome"; version: number; state: RecorderState }
  | { type: "denied" }
  | { type: "state"; state: RecorderState }
  | { type: "alive"; elapsed_ms: number; app_running: boolean | null; segments: number }
  | { type: "segment"; segment: RecorderSegment }
  | { type: "question"; question: RecorderQuestion }
  /** answer は continue（答えた）か null（話し声が戻った・アプリがマイクを使い直したので取り下げた） */
  | { type: "question_cleared"; id: string; answer: "continue" | null }
  | { type: "notice"; notice: RecorderNotice }
  | { type: "app"; running: boolean }
  | { type: "finishing"; reason: RecorderStopReason }
  | { type: "stopped"; state: RecorderState }
  | { type: "error"; code: string };

const EVENT_TYPES: ReadonlySet<string> = new Set<RecorderEvent["type"]>(["welcome", "denied", "state", "alive", "segment", "question", "question_cleared", "notice", "app", "finishing", "stopped", "error"]);

/** 名乗られた形のバージョンと話せるか（いまの形と 1 つ前まで） */
export const canTalkToRecorder = (version: number) => Number.isInteger(version) && version >= Math.max(1, RECORDER_PROTOCOL_VERSION - 1) && version <= RECORDER_PROTOCOL_VERSION;

/** 録音のコマンドの引数（dir は会議の録音のフォルダ、watch はディスクの空きを見るほかの場所 = ノートの置き場、dev は開発版の印） */
export function recorderArgs(opts: { dir: string; id: string; source: MeetingRecordingSource; watch: string[]; dev: boolean }): string[] {
  const source = opts.source.kind === "app" ? `app:${opts.source.bundle_id}` : opts.source.kind;
  return ["record", "--dir", opts.dir, "--id", opts.id, "--source", source, ...opts.watch.flatMap((p) => ["--watch", p]), ...(opts.dev ? ["--dev"] : [])];
}

/** 送る 1 行 */
export const encodeRecorderRequest = (request: RecorderRequest) => `${JSON.stringify(request)}\n`;

/** 届いた文字の切れ端から、行ごとの知らせを取り出す関数を作る（行の途中で切れた分は次の切れ端とつなぐ。読めない行・知らない type は捨てる） */
export function recorderLineReader(): (chunk: string) => RecorderEvent[] {
  let rest = "";
  return (chunk) => {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop() ?? "";
    const events: RecorderEvent[] = [];
    for (const line of lines) {
      try {
        const value: unknown = JSON.parse(line);
        if (value && typeof value === "object" && EVENT_TYPES.has(String((value as { type?: unknown }).type))) events.push(value as RecorderEvent);
      } catch {
        // 壊れた行は捨てる（次の行から読み続ける）
      }
    }
    return events;
  };
}
