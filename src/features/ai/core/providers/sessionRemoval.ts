// AI の会話を、その AI の正式な方法で消す取り決めと、消す回数・時間の上限。どのチャットが使っているかは知らない（呼ぶ側が guards で答える）
import type { SessionKeptReason } from "@shared/trash/types";

/** 1 回の命令を待つ長さ（ふだんは 1 秒以内。CLI が固まっても先へ進む） */
export const SESSION_COMMAND_TIMEOUT_MS = 30_000;
/** 裏の片付け 1 回で、1 つの AI に使う時間（残りは次の片付けに回す） */
const PROVIDER_BUDGET_MS = 2 * 60_000;
/** CLI 全体の失敗（CLI がない・時間切れ）が続けてこれだけ起きたら、その回は打ち切る */
const MAX_CLI_FAILURES = 3;

/**
 * 消した結果（gone = 消えた・もともとない / in_use = 命令を出す直前の確かめで使われていたので、何もしていない / kept = CLI が断った・消えたか分からない）。
 * CLI の知らない答えは、どれも kept にする（消したことにすると、残った会話を見失う）
 */
export type SessionRemoveResult = { kind: "gone" } | { kind: "in_use" } | { kind: "kept"; reason: SessionKeptReason };

/** 消してよいかの確かめ（どちらも、消す命令を出す直前に待ちをはさまずに呼ぶ） */
export interface SessionRemovalGuards {
  /** だれも使っていないか（false なら何もしない） */
  stillUnused(): boolean;
  /** 写し元の覚えでつながる会話（写した元・写した先）が使われているか。サブエージェントの会話は写した会話どうしで同じものを指すので、使われていれば残す */
  relativesInUse(): boolean;
}

export interface SessionRemoval {
  /** saveLeftovers: 会話を消すと ID を読めなくなる、下の会話（サブエージェント）を先に控える（あとで removeLeftover に渡す） */
  remove(sessionId: string, opts: SessionRemovalGuards & { saveLeftovers(sessionIds: string[]): void }): Promise<SessionRemoveResult>;
  /** 会話を消したあとに残る、下の会話の残り物を消す（parentId は消した会話。どちらかの会話がまだあれば何もしない） */
  removeLeftover?(sessionId: string, parentId: string): Promise<SessionRemoveResult>;
  /**
   * 会話が AI の側にまだあるか（分からなければ null）。AgentProvider.sessionExists を持たない AI だけが持つ
   * （あちらは会話の続きの判定にも使うので、足すと続きの動きが変わる）
   */
  exists?(sessionId: string): Promise<boolean | null>;
  /** ゴミ箱の行に出す名前の元（読めなければ入れない） */
  labels?(sessionIds: readonly string[]): Promise<Map<string, string>>;
}

/** Kickoff が裏で開いた一時の会話（ログインの確かめ・1 回だけの問い合わせなど）の控え。途中で落ちても見失わないよう、開いたらすぐ begin を呼ぶ */
export interface TemporarySessions {
  begin(sessionId: string): void;
  /** 用事が終わった。CLI のプロセスが終わってから呼ぶ（動いている間は、消しても書き戻されうる）。待たせずに裏で消し、投げない */
  finish(sessionId: string): void;
}

export const kept = (reason: SessionKeptReason): SessionRemoveResult => ({ kind: "kept", reason });

/** 同じ AI への消す命令を 1 つずつ流す（片付けと、利用者の「完全に消す」が重なっても、CLI を同時に動かさない） */
export function oneAtATime(removal: SessionRemoval): SessionRemoval {
  let tail: Promise<unknown> = Promise.resolve();
  const queued = <T>(run: () => Promise<T>): Promise<T> => {
    const result = tail.then(run);
    tail = result.catch(() => {});
    return result;
  };
  const { removeLeftover } = removal;
  return {
    ...removal,
    remove: (sessionId, opts) => queued(() => removal.remove(sessionId, opts)),
    ...(removeLeftover ? { removeLeftover: (sessionId: string, parentId: string) => queued(() => removeLeftover(sessionId, parentId)) } : {}),
  };
}

/** 裏の片付け 1 回で、1 つの AI に使ってよい時間と失敗の数 */
export interface RemovalBudget {
  /** まだ試してよいか */
  open(): boolean;
  note(result: SessionRemoveResult): void;
}

/** 数えるのは CLI 全体の失敗だけ（unknown_answer は、開いたままの会話など、その会話だけの事情でも起きるので、後ろの会話を止めない） */
export function removalBudget(now: () => number): RemovalBudget {
  const until = now() + PROVIDER_BUDGET_MS;
  let failures = 0;
  return {
    open: () => failures < MAX_CLI_FAILURES && now() < until,
    note: (result) => {
      failures = result.kind === "kept" && (result.reason === "timeout" || result.reason === "cli_missing") ? failures + 1 : 0;
    },
  };
}
