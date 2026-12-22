// 書きかけの確かめで、画面のウィンドウへ頼みを送って返事を待つ（Electron に依らない）。
// 返事が来ない・進まないウィンドウがあっても、アプリを終えられるように、待つ・飛ばす・やめるを利用者に選んでもらう
import type { LeaveReply, LeaveRequest, LeaveResult } from "@shared/foundation/ipc";
import type { Timers } from "@shared/foundation/time";

/** 頼みを送り直す・時間を見る間隔（作ったばかりの画面は受け手がまだなく、知らせを落とすため送り直す。受け手は同じ番号を 1 回だけ行う） */
export const RESEND_MS = 500;
/** 「受け取った」が来るまでの上限 */
export const RECEIVE_LIMIT_MS = 3000;
/** 受け取ったあと、利用者を待っていないのに進まない上限（保存の API には時間切れがない） */
export const STALL_LIMIT_MS = 15_000;

/** 進まない理由（silent = 受け取った返事がない / stuck = 受け取ったのに終わらない / failed = 画面の中で失敗した） */
export type LeaveStall = "silent" | "stuck" | "failed";
/** 進まないときの選び方（wait = もう少し待つ・失敗ならもう一度 / skip = そのウィンドウの分は保存せずに進む / cancel = やめる） */
export type StallChoice = "wait" | "skip" | "cancel";

/** 頼みの結末（lost = ウィンドウが閉じた・落ちた・読み込み直した） */
export type LeaveOutcome = { kind: "done"; result: LeaveResult } | { kind: "lost" } | { kind: "skip" } | { kind: "cancel" };

export type AskStalled = (window: number, why: LeaveStall, signal: AbortSignal) => Promise<StallChoice>;

export interface LeaveCallsDeps {
  send(window: number, id: number, request: LeaveRequest): void;
  /** 画面を読み込み終えているか（読み込み中は受け手がないので、送らずに待つ） */
  ready(window: number): boolean;
  /** 進まないことを利用者に知らせて選んでもらう（signal は、待っている間に返事が来た・ウィンドウが閉じたら中断される） */
  stalled: AskStalled;
  timers: Timers;
}

interface OpenCall {
  window: number;
  finish(outcome: LeaveOutcome): void;
  onReply(reply: LeaveReply): void;
}

export function createLeaveCalls({ send, ready, stalled, timers }: LeaveCallsDeps) {
  const open = new Map<number, OpenCall>();
  let nextId = 1;

  const callOnce = (window: number, request: LeaveRequest, ask: AskStalled): Promise<LeaveOutcome> =>
    new Promise((resolve) => {
      const id = nextId++;
      const ended = new AbortController();
      let state: "sent" | "working" | "waiting" = "sent";
      let since = timers.now();
      let loading = false;
      let asking = false;
      let cancelTick = () => {};
      const finish = (outcome: LeaveOutcome) => {
        if (!open.delete(id)) return;
        cancelTick();
        ended.abort();
        resolve(outcome);
      };
      const askUser = async (why: LeaveStall) => {
        asking = true;
        const choice = await ask(window, why, ended.signal);
        asking = false;
        since = timers.now();
        if (choice !== "wait") finish({ kind: choice });
      };
      const retryOrStop = async () => {
        const choice = await ask(window, "failed", ended.signal);
        if (!open.has(id)) return;
        if (choice !== "wait") return finish({ kind: choice });
        // 受け手は同じ番号を 2 回行わないので、新しい番号で頼み直す
        void callOnce(window, request, ask).then(finish);
      };
      const tick = () => {
        if (!open.has(id)) return;
        cancelTick = timers.timer(tick, RESEND_MS);
        const now = timers.now();
        if (state === "sent") {
          const reading = !ready(window);
          // 読み込みにかかった時間は、返事を待つ時間に数えない
          if (loading && !reading) since = now;
          loading = reading;
          if (!reading) send(window, id, request);
        }
        if (asking || state === "waiting") return;
        const limit = state === "sent" && !loading ? RECEIVE_LIMIT_MS : STALL_LIMIT_MS;
        if (now - since >= limit) void askUser(state === "sent" ? "silent" : "stuck");
      };
      open.set(id, {
        window,
        finish,
        onReply: (reply) => {
          if (reply.state === "done") {
            if (reply.result.kind !== "failed") return finish({ kind: "done", result: reply.result });
            // 「書きかけなし」と取り違えて進まないよう、どうするかを選んでもらう
            state = "waiting";
            return void retryOrStop();
          }
          if (reply.state !== state) since = timers.now();
          state = reply.state;
        },
      });
      tick();
    });

  return {
    /** 頼みを送り、済む・ウィンドウがなくなる・利用者が飛ばすかやめるまで待つ（ask は進まないときの聞き方。省けばダイアログ） */
    call: (window: number, request: LeaveRequest, ask: AskStalled = stalled) => callOnce(window, request, ask),
    /** 返事を待たずに頼む（読み込み中のウィンドウには送らない） */
    tell(window: number, request: LeaveRequest): void {
      if (ready(window)) send(window, nextId++, request);
    },
    /** 画面からの返事（終わった頼みの番号・ほかのウィンドウからの返事は捨てる） */
    reply(window: number, id: number, reply: LeaveReply): void {
      const target = open.get(id);
      if (target?.window === window) target.onReply(reply);
    },
    /** ウィンドウが閉じた・落ちた・読み込み直した: そのウィンドウへの頼みを終える */
    lost(window: number): void {
      for (const c of [...open.values()]) if (c.window === window) c.finish({ kind: "lost" });
    },
    /** 待っている頼みを全部やめる（Mac の終了など、確かめをやめて先へ進むとき） */
    cancelAll(): void {
      for (const c of [...open.values()]) c.finish({ kind: "cancel" });
    },
  };
}
