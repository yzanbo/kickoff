// Kickoff のコア（別のプロセス）の様子（メインプロセスが見張り、画面の上のコアの状態の知らせに出す）

/** starting = 起動中 / ready = 動いている / restarting = 落ちたので作り直している / failed = 作り直すのを止めた / unresponsive = 30 秒応答しない */
const CORE_STATES = ["starting", "ready", "restarting", "failed", "unresponsive"] as const;
export type CoreState = (typeof CORE_STATES)[number];

/** 知らせの文（ready・starting は知らせを出さない） */
export const CORE_STATE_LABELS: Record<CoreState, string | null> = {
  starting: null,
  ready: null,
  restarting: "Kickoff のコアを起動し直しています…",
  failed: "コアが止まりました",
  unresponsive: "Kickoff のコアが応答しません",
};

/** 作り直している間・止まっている間に、頼みがコアへ届かなかったときの文（送る・並べ替えるなど、どの操作でも同じ。入力欄の文は残す） */
export const CORE_DOWN_MESSAGE = "コアを起動し直しています。戻ったら、もう一度試してください";

export interface CoreStatus {
  state: CoreState;
}
