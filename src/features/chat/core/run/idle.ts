// 「作業中でないと確かめる → 段階を準備にする → 用意 → 確かめ直す → 確定 → 失敗なら戻す」を 1 つの形にする
// （巻き戻し・AI の切り替え・引き継ぎのやり直し・作業場所の移動。段階を準備にするのはここだけ。新しいチャットと親の会話を写すのは preparations.ts）。
// いくつものチャットを順に変える間は、withIdleChats で全員をまとめて作業中に数える
import { Conflict } from "@/foundation/core/errors";
import { Undo } from "@/foundation/core/undo";
import type { PrepareReason } from "@shared/chat/chatLive";
import { queuePaused } from "@/features/chat/core/run/machine/state";
import type { ChatRun } from "./chatRun";
import { recheckNoteHold } from "./rechecks";
import type { RunShell } from "./shell";

/** 用意する関数に渡すもの */
export interface IdleChat {
  /** 自分の番のままか確かめる（段階が変わった・チャットを消した・watchQueue なら送信待ちの形が変わったら Conflict） */
  still(): void;
  /** 失敗したときに戻す手順（足した順の逆に流す） */
  undo: Undo;
  /** 準備を済ませて作業していないに戻す（続けてその場で送るとき。済ませたら終わりに何もしない） */
  release(): void;
}

export interface IdleChatOptions {
  /** 作業中なら 409 で断る（省けば断る。false = 呼ぶ側が確かめた、または作業の終わりにすることの中から呼ぶ） */
  check?: boolean;
  /** 用意している間に送信待ちの形が変わったら確定しない（AI の切り替え。失敗して形が変わっていれば、増えた指示を送らないよう送信待ちを止める） */
  watchQueue?: boolean;
  /** 用意の前に、止まったあとの再開の段取りをやめる（作業場所の移動。再開の指示を移した先で送らない） */
  forgetRecovery?: boolean;
  /** 確かめ直しで断るときの文（省けば「チャットの状態が変わったため、続けられません」） */
  conflict?: string;
  /** 済んだあとにすること（ok = 用意が成功した）。send_next = 送信待ちの次を送る / deliver = 預かり（なければ送信待ちの次）を送る */
  next?(ok: boolean): "send_next" | "deliver" | undefined;
}

/** いくつかのチャットをまとめて数えるときに選べるもの */
export type IdleChatsOptions = Pick<IdleChatOptions, "check" | "forgetRecovery">;

/** 確かめ直しで比べる送信待ちの形 */
const queueSignature = (run: ChatRun) => JSON.stringify({ messages: run.outbox.later, paused: queuePaused(run.run), stops: run.outbox.stops });

/**
 * 作業中でないと確かめてから段階を準備（why）にして作業中に数え、fn で用意して確定する。fn が投げたら undo を流して投げ直す。
 * 終わったら（成功でも失敗でも）作業していないに戻し、next の答えで次を送る（準備の間に止めるよう頼まれていたら送らない）。
 * もう作業中に数えてあるチャット（withIdleChats の中・作業の終わりにすることの中。check: false で呼ぶ）なら、段階を戻して次を送るのは数え始めた側に任せる
 * （ここで戻すと、数え始めた側がまだほかのチャットを変えている間に、次の作業が始まる）
 */
export async function withIdleChat<T>(shell: RunShell, chatId: number, why: PrepareReason, action: string, fn: (h: IdleChat) => Promise<T>, opts: IdleChatOptions = {}): Promise<T> {
  if (opts.check !== false) shell.requireIdle(chatId, action);
  const run = shell.runs.get(chatId);
  const counted = run.busy;
  const signature = opts.watchQueue ? queueSignature(run) : null;
  const undo = new Undo(shell.deps.log ?? console);
  let released = false;
  let ok = false;
  let stopped = false;
  shell.dispatch(chatId, { type: "begin", why });
  if (opts.forgetRecovery) shell.dispatch(chatId, { type: "forget_recovery" });
  const h: IdleChat = {
    still() {
      const { phase } = run.run;
      const mine = !released && shell.runs.peek(chatId) === run && phase.kind === "preparing" && phase.why === why;
      if (!mine || (signature !== null && queueSignature(run) !== signature)) {
        throw new Conflict(opts.conflict ?? "チャットの状態が変わったため、続けられません");
      }
    },
    undo,
    release() {
      if (released) return;
      released = true;
      if (!counted) shell.dispatch(chatId, { type: "prepared" });
    },
  };
  try {
    const result = await fn(h);
    ok = true;
    return result;
  } catch (e) {
    await undo.run();
    throw e;
  } finally {
    if (!released && !counted) {
      const { phase } = run.run;
      stopped = phase.kind === "preparing" && phase.stopRequested;
      const next = opts.next?.(ok);
      shell.dispatch(chatId, { type: "prepared", ...(next ? { next } : {}) });
      // 失敗したとき、準備の間に増えた指示を意図せず元のまま送らない
      if (!ok && signature !== null && queueSignature(run) !== signature && run.outbox.later.length > 0) shell.dispatch(chatId, { type: "set_paused", paused: true });
    }
    // 準備の間にノートの準備が済んでいても、ここまで見直せない（失敗すると、ほかに次を送る所がない）
    if (run.run.gates.note && shell.runs.peek(chatId) === run) recheckNoteHold(shell, run, !stopped);
  }
}

/**
 * いくつかのチャットを、まとめて作業中に数えている間に fn を行う（子孫ごとほかのプロジェクトへ移すとき。1 件ずつ数えると、順に変えている間に、
 * まだ順の来ていないチャットが作業を始められる）。数える前に全員を見て、1 件でも作業中・作業場所の片付け中なら、どれも数えずに 409
 * （check: false = 呼ぶ側が、待ちを挟まずに確かめた）。fn の中で、同じチャットを withIdleChat・withIdleChats でもう一度数えてよい。
 * 終わったら（失敗でも）全員を作業していないに戻す。数えている間に出す箱が変わった（指示が届いた・止めた送信待ちを送るに戻した）チャットだけ、
 * 預かり（なければ送信待ちの次）を送る（ほかのチャットの、前から留めてある送信待ちは動かさない）
 */
export async function withIdleChats<T>(
  shell: RunShell,
  chatIds: readonly number[],
  why: PrepareReason,
  action: string,
  fn: () => Promise<T>,
  { check = true, forgetRecovery = false }: IdleChatsOptions = {},
): Promise<T> {
  if (check) for (const id of chatIds) shell.requireIdle(id, action);
  let finish = () => {};
  const finished = new Promise<void>((resolve) => void (finish = resolve));
  // 数え始めるのは、待ちを挟まずに全員続けて済む（withIdleChat は渡した関数を呼ぶまで待たない）。入れ子にせずに並べるのは、
  // プロジェクトのフォルダを変えるときは全部のチャットを数えるので、数千件あると呼び出しの深さの上限を超えるため
  const counting = chatIds.map((id) => {
    const run = shell.runs.get(id);
    const before = run.outbox;
    return withIdleChat(shell, id, why, action, () => finished, { check: false, forgetRecovery, next: () => (run.outbox === before ? undefined : "deliver") });
  });
  try {
    return await fn();
  } finally {
    finish();
    await Promise.all(counting);
  }
}
